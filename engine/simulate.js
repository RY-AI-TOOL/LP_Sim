// 資産の推移の計算（単位：万円、今の物価）。LP Sim の取り崩しシートと同じ順番で1年ずつ計算する。
import { pensionNet, retirementLumpNet, retirementDeductionAfter, overlapYears, wageNet, workIncome, AOIRO, KOKUHO_RATE, kokuhoFlat, combinedExtraTax } from './tax.js?v=202612261354';
import { pensionGross, pensionGrossParts, zaishokuKosei, estimatePension65, KISO_FULL_2026 } from './pension.js?v=202612261354';
import { makeRng, normal } from './rng.js?v=202612261354';

export const SALE_TAX = 0.20315; // 売るときの税金（全部の利益に課税＝厳しめ）
export const SIGMA_STOCK = 0.18; // 株100%の年の振れ幅（仮定）
// 商品ごとの年の振れ幅と、株との連動（相関）。どれも仮定の値（出典に数字がないため）。
// 債券は今までどおり値動きなし（個人向け国債などを想定）。
// ゴールド：World Gold Council は株との相関を「低い」とし、振れ幅は長期平均並みとする（数字は書いていない）→ 振れ幅15%・相関0と仮定
//   https://www.gold.org/goldhub/gold-focus/2025/12/you-asked-we-answered-golds-appeal-fading-rising-vol
// 暗号資産：CME Group はビットコインの日々の振れ幅を株の3～5倍、S&P500との相関を2014年～2025年4月で約0.2とする
//   （2020年以降は高め）→ 振れ幅60%・相関0.3と仮定
//   https://www.cmegroup.com/insights/economic-research/2025/why-is-bitcoin-moving-in-tandem-with-equities.html
export const SIGMA = { stock: SIGMA_STOCK, bond: 0, gold: 0.15, crypto: 0.6 };
export const CORR_STOCK = { gold: 0, crypto: 0.3 };
const ASSETS = ['stock', 'bond', 'gold', 'crypto'];

export function defaultInputs() {
  return {
    startYear: 2026,
    currentAge: 40,
    assets: 1000,
    basis: 1000,
    livingByDecade: { 40: 0, 50: 0, 60: 0, 70: 0, 80: 0, 90: 0 },
    stages: [{ type: '会社員', until: 59, gross: 500 }],
    invest: [],
    bondStartAge: 60,
    pension: { avgIncome: 500, years: 38, direct65: null, startAge: 65, slide: '厳しめ' },
    dc: { balance: 0, monthly: 0, years: 0, startAge: 65, payUntil: null, yield: 0.07, self: 0 },
    severance: { amount: 0, years: 0 },
    market: { stock: 0.07, bondShare: 0.2, bond: 0.025, inflation: 0.02, gold: 0.02, crypto: 0.02 },
    holdings: { cash: 0, bond: 0, gold: 0, crypto: 0 }, // 株以外の資産（万円）。株は assets
    insurance: [], // 保険の受け取り [{ age, amount }]（契約の金額＝その年の円。今の物価に割り引いて現金に入れる）
  };
}

// 65歳から受け取る場合の基礎年金・厚生年金
export function pensionParts(inputs) {
  const p = inputs.pension;
  if (p.kiso65 != null && p.kosei65 != null) return { kiso65: p.kiso65, kosei65: p.kosei65 };
  if (p.direct65 != null) {
    const kiso65 = Math.min(p.direct65, KISO_FULL_2026);
    return { kiso65, kosei65: p.direct65 - kiso65 };
  }
  const e = estimatePension65({ avgIncome: p.avgIncome, years: p.years });
  return { kiso65: e.kiso * (1 - exemptionLoss(inputs)), kosei65: e.kosei };
}

// 国民年金の納付の割合（1＝全額納付、0.5＝半額免除、0＝全額免除）と、基礎年金に反映される割合
// 出典：日本年金機構「国民年金保険料の免除制度・納付猶予制度」（全額免除は8分の4、半額免除は8分の6）
export const PAY_FACTOR = { 1: 1, 0.5: 6 / 8, 0: 4 / 8 };
// 国民年金・国保を自分で払う働き方
export const isNonEmployee = (s) => ['無職', 'アルバイト・副業', '自営業'].includes(s?.type);

// 今の年齢から60歳までの免除で、基礎年金（40年加入で満額）が減る割合。今より前の期間は全額納付とみなす
export function exemptionLoss(inputs) {
  let loss = 0;
  for (let age = Math.max(inputs.currentAge, 20); age <= 59; age++) {
    const s = stageAt(inputs, age);
    if (isNonEmployee(s) && s.pay != null && PAY_FACTOR[s.pay] != null) loss += (1 - PAY_FACTOR[s.pay]) / 40;
  }
  return loss;
}

export function livingAt(inputs, age) {
  // 時期ごとの計画（画面）では、その時期の「使う額」を使う
  const s = stageAt(inputs, age);
  if (s && s.living != null) return s.living;
  // 40歳より前に辞めた場合も「～40代」の額を使う
  const d = Math.max(40, Math.min(90, Math.floor(age / 10) * 10));
  return inputs.livingByDecade[d];
}

// 画面の初期の時期（1行＝働き方・使う額・投資。最後の時期は100歳まで）
export function defaultPeriods() {
  return [
    { type: '会社員', until: 59, gross: 500, method: 'amount', living: 0, rate: 0.04, invest: 0 },
    { type: '無職', until: 100, method: 'amount', living: 0, rate: 0.04, invest: 0 },
  ];
}

// その年齢の働き方の段階（どの段階にも入らなければ null）。「～X歳まで」はX歳を含む
export function stageAt(inputs, age) {
  let from = inputs.currentAge;
  for (const s of inputs.stages) {
    if (age >= from && age <= s.until) return s;
    from = s.until + 1;
  }
  return null;
}

// 会社員を終える年齢：最後の会社員の段階の次の年齢。なければ今の年齢
export function employeeEndAge(inputs) {
  let end = inputs.currentAge;
  for (const s of inputs.stages) if (s.type === '会社員') end = s.until + 1;
  return end;
}

// グラフの点線を引く年齢：2つ目以降の段階の始まりと、最後の段階の次の年齢
export function stageBreaks(inputs) {
  return inputs.stages.map((s) => s.until + 1).filter((a) => a > inputs.currentAge && a <= 100);
}

// その年齢の西暦（年分ごとの基礎控除を使う設定のときだけ。使わないなら null）
const taxYear = (inputs, age) => (inputs.taxByYear ? inputs.startYear + age - inputs.currentAge : null);

// その年の段階の手取り（万円/年）と、翌年に払う住民税
// net（万円/月）があればそのまま使う（テストでExcelと比べるため）
// wageIncome：給与所得・自営業の所得（翌年の国保の目安に使う）
// year：西暦を渡すと、その年分の基礎控除を使う
export function stageCash(stage, age, ideco = 0, year = null) {
  if (!stage || stage.type === '無職') return { cash: 0, resident: 0, wageIncome: 0 };
  if (stage.net != null) return { cash: stage.net * 12, resident: 0, wageIncome: 0 };
  const w = wageNet(stage.gross, age, stage.type, ideco, year, stage.aoiro ?? 0);
  return { cash: w.takeHome, resident: w.residentTax, wageIncome: workIncome(stage.gross, stage.type, stage.aoiro ?? 0, year) };
}

// 国民年金保険料（令和8年度 月17,920円）を年額（万円）に
const KOKUMIN_NENKIN = 1.792 * 12;

const grow = (mu, sigma, z) => Math.exp(Math.log(1 + mu) + sigma * z) - 1;

// その年齢で投資する額（万円/月）。行が重なる年は合計する
export function investAt(inputs, age) {
  const rows = (inputs.invest ?? []).reduce((sum, r) => (age >= r.from && age <= r.until ? sum + r.monthly : sum), 0);
  return rows + (stageAt(inputs, age)?.invest ?? 0);
}

// 含み益の割合
const gainRatio = (pool, basis) => (pool > 0 ? Math.max(0, 1 - basis / pool) : 0);

const holdingsOf = (inputs) => ({ cash: 0, bond: 0, gold: 0, crypto: 0, ...(inputs.holdings ?? {}) });

// その年齢の、株・債券・ゴールド・暗号資産の割合（現金は別）と、合わせた利回り（物価を引いた後）・振れ幅。
// 割合は今の金額から決め、毎年この割合に戻す（リバランス）。守りの債券の年齢からは、全体を(1-債券比率)倍して債券を足す
export function portfolioAt(inputs, age) {
  const m = inputs.market, h = holdingsOf(inputs);
  const amt = { stock: Math.max(0, inputs.assets), bond: h.bond, gold: h.gold, crypto: h.crypto };
  const sum = ASSETS.reduce((t, k) => t + amt[k], 0);
  const w = Object.fromEntries(ASSETS.map((k) => [k, sum > 0 ? amt[k] / sum : k === 'stock' ? 1 : 0]));
  if (age >= inputs.bondStartAge) { for (const k of ASSETS) w[k] *= 1 - m.bondShare; w.bond += m.bondShare; }
  const yld = { stock: m.stock, bond: m.bond, gold: m.gold ?? 0, crypto: m.crypto ?? 0 };
  const mu = ASSETS.reduce((t, k) => t + w[k] * yld[k], 0) - m.inflation;
  // 振れ幅：株と各商品の連動だけを考える（ゴールドと暗号資産どうしは、株を通した分だけ連動）
  const s = Object.fromEntries(ASSETS.map((k) => [k, w[k] * SIGMA[k]]));
  const rho = { stock: 1, bond: 0, gold: CORR_STOCK.gold, crypto: CORR_STOCK.crypto };
  let v = 0;
  for (const a of ASSETS) for (const b of ASSETS) v += s[a] * s[b] * (a === b ? 1 : rho[a] * rho[b]);
  return { w, mu, sigma: Math.sqrt(v), s, rho };
}

// その年の合わせた値動き：株の乱数 z と、ゴールド・暗号資産だけの乱数 e から作る
function portfolioZ(p, z, e) {
  if (!(p.sigma > 0)) return 0;
  let t = 0;
  for (const k of ASSETS) {
    if (!p.s[k]) continue;
    const zk = k === 'stock' ? z : p.rho[k] * z + Math.sqrt(1 - p.rho[k] ** 2) * (e?.[k] ?? 0);
    t += p.s[k] * zk;
  }
  return t / p.sigma;
}

// z：今の年齢～100歳の各年の標準正規乱数。null なら値動きなし
// e：ゴールド・暗号資産だけの乱数（各年 { gold, crypto }）。なければ0
export function simulatePath(inputs, z, e = null) {
  const m = inputs.market;
  const muDc = (inputs.dc.yield ?? m.stock) - m.inflation; // DCの想定利回り（未指定なら株と同じ）
  const hold = holdingsOf(inputs);
  const parts = pensionParts(inputs);
  const pen = { ...parts, startAge: inputs.pension.startAge, birthYear: inputs.startYear - inputs.currentAge, slide: inputs.pension.slide };

  // own：株・債券・ゴールド・暗号資産（毎年割合を戻す1つの袋）、cash：現金（取り崩しはここから先に使う・税金なし）
  let own = inputs.assets + hold.bond + hold.gold + hold.crypto, basis = inputs.basis + hold.bond + hold.gold + hold.crypto;
  let cash = hold.cash, lump = 0, lumpBasis = 0, dc = inputs.dc.balance;
  // depletedAge：手元のお金が最初に尽きた年齢。その後もDCの中の運用は続き、DC・退職金を受け取れば、また取り崩せる
  let depletedAge = null, retireTotal = 0, retireLiquid = 0;
  const lumpHist = []; // 受け取った退職金・DC一時金（控除の重なりの調整に使う）
  const ages = [], total = [], liquid = [], spend = [];
  // DCの受け取り方：lump＝全額一時金（既定）、annuity＝全額年金、mix＝退職所得控除の残り枠まで一時金、あとは年金
  const dcMode = inputs.dc.mode ?? 'lump', dcOverlap = inputs.dc.overlap ?? null;
  let annLeft = 0; // DCを年金で受け取る残りの年数
  const detail = []; // 年ごとの受け取り（額面）と、税金・保険料（万円/年）
  const KEYS = ['income', 'pension', 'ins', 'invest', 'draw', 'surplus', 'drawGross', 'drawCash', 'drawLump', 'drawOwn'];
  // drawCash・drawLump・drawOwn：取り崩し額（税引き後）のうち、現金・一時金の運用分・自分の資産から出した分
  const breakdown = Object.fromEntries(KEYS.map((k) => [k, []]));
  // 住民税は前の年の給料にかかる。今の年齢の年は「去年も同じ働き方」とみなす
  // iDeCoを自分の給料から払う額（万円/年）。掛金を払う年だけ
  const idecoAt = (age, stg) => {
    const paying = inputs.dc.payUntil == null ? stg?.type === '会社員' : age <= inputs.dc.payUntil;
    return paying && age < inputs.dc.startAge ? (inputs.dc.self ?? 0) * 12 : 0;
  };
  const cash0 = stageCash(stageAt(inputs, inputs.currentAge), inputs.currentAge, idecoAt(inputs.currentAge, stageAt(inputs, inputs.currentAge)), taxYear(inputs, inputs.currentAge));
  let prevResident = cash0.resident;
  let prevWageIncome = cash0.wageIncome; // 前の年の給与所得（国保の目安に使う）

  for (let age = inputs.currentAge, i = 0; age <= 100; age++, i++) {
    const zi = z ? z[i] : 0;
    let pt = null; // 毎月使えるお金の内訳（万円/月）：手取り・年金・保険料・投資に回す分・取り崩し額
    let spendNow = NaN; // 毎月使えるお金（万円/月・税金を引いた後）
    const stage = stageAt(inputs, age);
    const employee = stage?.type === '会社員';
    const endAge = employeeEndAge(inputs);
    // 4分類の基準の年齢：会社員を終える年齢。100歳まで会社員なら今の年齢
    const baseAge = endAge <= 100 ? endAge : inputs.currentAge;

    // 保険の受け取り：契約の金額を今の物価に割り引いて、現金に入れる（尽きた後は、その年の使えるお金に足す）
    const insGot = (inputs.insurance ?? []).reduce((t, r) => (r.age === age ? t + r.amount / (1 + m.inflation) ** (age - inputs.currentAge) : t), 0);
    let broke = depletedAge != null && cash + own + lump <= 0; // 今、手元のお金がない
    if (!broke) cash += insGot;
    if (age === baseAge) { retireLiquid = cash + own + lump; retireTotal = cash + own + lump + dc; }
    // 一時金（DC・退職金）は「一時金の運用分」に入れる
    // 同じ年に両方受けるときは合計して控除を1回だけ使う（勤続年数は長い方）。
    // 前に受けた分があるときは、勤続期間の重なる分の控除を引く（退職金のあとのDC一時金は19年以内、DCのあとの退職金は9年以内）
    const items = [];
    const sevNow = age === endAge && inputs.severance.amount > 0 ? inputs.severance.amount : 0;
    // 同じ年に両方受けるときの年数：重なる年数が分かれば、重ならない期間を足す。分からなければ長い方
    const bothYears = dcOverlap == null ? Math.max(inputs.dc.years, inputs.severance.years) : inputs.dc.years + inputs.severance.years - dcOverlap;
    // 前に受けた分と重なる年数（退職金のあとのDC一時金は19年以内、DCのあとの退職金は9年以内）
    const overlapFor = (kind, years) => lumpHist.reduce((o, h) => (h.kind !== kind && age - h.age <= (kind === 'dc' ? 19 : 9) ? Math.max(o, overlapYears(h, years, dcOverlap)) : o), 0);
    const row = { age, dcLump: 0, dcAnn: 0, sev: sevNow, pension: 0, burden: 0 };
    if (age === inputs.dc.startAge && dc > 0) {
      const room = sevNow > 0 ? retirementDeductionAfter(bothYears) - sevNow : retirementDeductionAfter(inputs.dc.years, overlapFor('dc', inputs.dc.years));
      const lp = dcMode === 'lump' ? dc : dcMode === 'mix' ? Math.min(dc, Math.max(0, room)) : 0;
      if (lp > 0) items.push({ kind: 'dc', amount: lp, years: inputs.dc.years });
      dc -= lp; row.dcLump = lp;
      if (dc > 0) annLeft = inputs.dc.annYears;
    }
    if (sevNow > 0) items.push({ kind: 'sev', amount: sevNow, years: inputs.severance.years });
    if (items.length) {
      const one = items.length === 1 ? items[0] : { kind: 'both', amount: items[0].amount + items[1].amount, years: bothYears };
      const net = retirementLumpNet(one.amount, one.years, overlapFor(one.kind, one.years)).net;
      row.burden += one.amount - net;
      lump += net; lumpBasis += net;
      for (const it of items) lumpHist.push({ ...it, age });
      if (broke) { broke = false; cash += insGot; } // 尽きた後に受け取った分で、また取り崩せる
    }

    // 年金：会社員で働いていると在職老齢年金で厚生年金が減り（総報酬月額相当額は年収÷12）、
    // 給料など（会社員・アルバイト・自営業）と同じ年にもらうと税は合計して計算する
    const pp = pensionGrossParts(age, pen);
    if (employee && stage.gross > 0 && pp.kosei > 0) pp.kosei = zaishokuKosei(pp.kosei / 12, stage.gross / 12) * 12;
    // DCの年金：残高を残りの年数で割って受け取る（公的年金と合わせて雑所得）。残りはDCの中で運用を続ける
    let dcPay = 0;
    if (annLeft > 0) {
      dcPay = dc / annLeft; annLeft--; dc = annLeft > 0 ? dc - dcPay : 0;
      if (broke) { broke = false; cash += insGot; }
    }
    const pgross = pp.kiso + pp.kosei + dcPay;
    const taxedStage = stage && stage.type !== '無職' && stage.gross > 0;
    // 医療の保険料を年金から引かない時期：会社員（75歳未満は会社の健康保険）と、定率法で保険料を自分で入れた時期（入れた額を合計とみなす）
    const popt = { medical: !((employee && age < 75) || (stage?.method === 'rate' && stage.ins != null)) };
    popt.year = taxYear(inputs, age); // その年分の基礎控除を使う
    // 公的年金がまだない年は、定額の介護・後期高齢者の保険料をDCの年金から引かない（DCの受け取り方に関係なくかかるため）
    if (dcPay > 0 && !(pgross - dcPay > 0)) { popt.kaigo = 0; popt.kouki = 0; }
    const pnet = pensionNet(pgross, age, popt);
    const extraTax = (g) => (taxedStage ? combinedExtraTax({ gross: stage.gross, type: stage.type, aoiro: stage.aoiro ?? 0, age, ideco: idecoAt(age, stage) }, g, popt) : 0);
    const pensionCash = pnet.net - extraTax(pgross);
    row.dcAnn = dcPay; row.pension = pgross - dcPay; row.burden += pgross - pensionCash;
    detail.push(row);
    // 段階の手取り（住民税は前の年の分を引く）
    const sc = stageCash(stage, age, idecoAt(age, stage), taxYear(inputs, age));
    const income = sc.cash - prevResident;
    prevResident = sc.resident;
    const lastYearIncome = prevWageIncome; prevWageIncome = sc.wageIncome;
    const byRate = stage?.method === 'rate';
    // 定率法の保険料：国民年金（60歳未満・無職・アルバイト・自営業の間）と国保など
    let ins = 0;
    if (byRate) {
      const nonEmployee = isNonEmployee(stage);
      // 国保などは、空欄なら目安を入れる（前の年の給与所得×料率＋均等割などの定額分。どちらも市区町村で違う仮の値）。
      // 均等割の軽減は、給与所得と年金の所得（65歳以上は15万円を引く）の合計で決める
      const kokuho = stage.ins != null ? stage.ins * 12
        : Math.max(0, lastYearIncome - 43) * KOKUHO_RATE + kokuhoFlat(age, lastYearIncome + Math.max(0, pnet.misc - (age >= 65 ? 15 : 0)));
      ins = (nonEmployee && age < 60 ? KOKUMIN_NENKIN * (PAY_FACTOR[stage.pay] != null ? stage.pay : 1) : 0) + (nonEmployee ? kokuho : 0);
    }
    const inv = investAt(inputs, age) * 12; // 投資したい額（給料などの手取りから出す）

    if (broke) {
      // 資産が尽きた後：手取りと年金だけで暮らす（投資はしない）
      spendNow = Math.max(0, income + pensionCash - ins + insGot) / 12;
      // 保険の受け取りは、ふだんは現金に入るので、内訳では「現金から取り崩し」に入れる
      pt = { income: income / 12, pension: pensionCash / 12, ins: ins / 12, invest: 0, draw: insGot / 12, surplus: 0, drawGross: insGot / 12, drawCash: insGot / 12, drawLump: 0, drawOwn: 0 };
    } else {
      let need = 0, invNow = 0, kept = 0; // kept：DCの年金の余りを運用に回した額（invNow に含む）、need：資産から出す税引き後の額、invNow：実際に投資する額（どちらも万円/年）
      if (byRate) {
        // 定率法：（一時金の運用分＋自分の資産）×率の額を売ったときの税引き後の額を、使えるお金の「目標」にする。
        // 手取り＋年金−保険料が目標以上なら取り崩さない。目標を上回る分から投資し、残りも使う。足りないときだけ、足りない分を売る
        const base = income + pensionCash - ins;
        const fl = 1 - SALE_TAX * gainRatio(lump, lumpBasis), fo = 1 - SALE_TAX * gainRatio(own, basis);
        const g = (cash + own + lump) * stage.rate, g0 = Math.min(g, cash), g1 = Math.min(g - g0, lump), g2 = Math.min(g - g0 - g1, own);
        const target = g0 + g1 * fl + g2 * fo;
        invNow = Math.min(inv, Math.max(0, base - target));
        let want = Math.max(0, target - Math.max(0, base)); // 売って用意する税引き後の額
        let got = 0, grossSold = 0; // grossSold＝売った額（税金を引く前）。現金は税金なしでそのまま使う
        const t0 = Math.min(want, cash);
        if (t0 > 0) { cash -= t0; want -= t0; got += t0; grossSold += t0; }
        const t1 = Math.min(want, lump * fl);
        if (t1 > 0) { const gross = t1 / fl; lumpBasis *= Math.max(0, 1 - gross / lump); lump -= gross; want -= t1; got += t1; grossSold += gross; }
        const t2 = Math.min(want, own * fo);
        if (t2 > 0) { const gross = t2 / fo; basis *= Math.max(0, 1 - gross / own); own -= gross; got += t2; grossSold += gross; }
        spendNow = Math.max(0, base - invNow + got) / 12;
        pt = { income: income / 12, pension: pensionCash / 12, ins: ins / 12, invest: invNow / 12, draw: got / 12, surplus: 0, drawGross: grossSold / 12, drawCash: t0 / 12, drawLump: Math.max(0, t1) / 12, drawOwn: Math.max(0, t2) / 12 };
      } else {
        // 定額法：使う額に足りない分を資産から出す。投資は、手取りと年金が使う額を上回る分（余り）から出す。
        // 余りが投資より多い分は、預金として計算に入れない（使わない）
        need = livingAt(inputs, age) * 12 - income - pensionCash;
        const extra = Math.max(0, -need);
        invNow = Math.min(inv, extra);
        let surplus = extra - invNow;
        // DCの年金のうち使い切らなかった分は、一時金と同じように運用に回す（計算から消さない）
        if (dcPay > 0 && surplus > 0) {
          const pub = pgross - dcPay;
          kept = Math.min(surplus, Math.max(0, pensionCash - (pensionNet(pub, age, popt).net - extraTax(pub))));
          lump += kept; lumpBasis += kept; surplus -= kept; invNow += kept;
        }
        need = Math.max(0, need);
        pt = { income: income / 12, pension: pensionCash / 12, ins: 0, invest: invNow / 12, draw: need / 12, surplus: surplus / 12, drawGross: 0, drawCash: 0, drawLump: 0, drawOwn: 0 };
        spendNow = pt.income + pt.pension - pt.invest - pt.surplus + pt.draw;
      }
      own += invNow - kept; basis += invNow - kept;
      if (need > 1e-9) {
        // ⓪現金から（税金なし）
        const c0 = Math.min(need, cash);
        if (c0 > 0) { cash -= c0; need -= c0; pt.drawGross += c0 / 12; pt.drawCash = c0 / 12; }
        // ①一時金の運用分から（含み益の小さい方から）売る
        const gl = gainRatio(lump, lumpBasis);
        const takeNet = Math.min(need, lump * (1 - SALE_TAX * gl));
        if (takeNet > 0) {
          const gross = takeNet / (1 - SALE_TAX * gl);
          lumpBasis *= Math.max(0, 1 - gross / lump);
          lump -= gross; need -= takeNet;
          pt.drawGross += gross / 12; pt.drawLump = takeNet / 12;
        }
        // ②自分の資産から。足りなければ、売れるだけ売って尽きる（その年の使えるお金は、足りない分だけ減る）
        if (need > 1e-9) {
          const go = gainRatio(own, basis);
          const ownNet = own * (1 - SALE_TAX * go);
          if (need > ownNet + 1e-9) {
            const short = (need - ownNet) / 12;
            spendNow -= short; pt.draw -= short; pt.drawGross += own / 12; pt.drawOwn = ownNet / 12;
            depletedAge ??= age; own = 0; lump = 0; basis = 0; lumpBasis = 0; cash = 0;
          } else {
            const gross = need / (1 - SALE_TAX * go);
            basis *= Math.max(0, 1 - gross / own);
            own -= gross;
            pt.drawGross += gross / 12; pt.drawOwn = need / 12;
          }
        }
      }
    }
    // DCの中の運用（受け取りまで）
    // 掛金：何歳までが空欄なら会社員の段階の間、数字ならその年齢まで
    const paying = inputs.dc.payUntil == null ? employee : age <= inputs.dc.payUntil;
    const pay = paying && age < inputs.dc.startAge ? inputs.dc.monthly * 12 : 0;
    if (dc > 0 || pay > 0) {
      dc = (dc + pay) * (1 + grow(muDc, SIGMA_STOCK, zi));
    }
    const pf = portfolioAt(inputs, age);
    const r = grow(pf.mu, pf.sigma, portfolioZ(pf, zi, e?.[i]));
    own *= 1 + r; lump *= 1 + r;
    basis /= 1 + m.inflation; lumpBasis /= 1 + m.inflation;
    cash /= 1 + m.inflation; // 現金は金利0%として、物価の分だけ目減り
    ages.push(age);
    liquid.push(cash + own + lump);
    total.push(cash + own + lump + dc);
    spend.push(spendNow);
    for (const k of KEYS) breakdown[k].push(pt ? pt[k] : NaN);
  }
  return { detail, ages, total, liquid, spend, breakdown, retireTotal, retireLiquid, depletedAge };
}

// 3つの結末：会社員を終えた時点の資産と100歳時点の資産を比べる（以上なら増える、少なければ減る）
export function classify(retireTotal, finalTotal, depleted) {
  if (depleted) return 'depleted';
  if (!(retireTotal > 0)) return finalTotal > 0 ? 'up' : 'down';
  return finalTotal >= retireTotal ? 'up' : 'down';
}

const LABELS = {
  currentAge: '今の年齢', assets: '株・投資信託', basis: '株・投資信託のうち元本',
  'pension.avgIncome': '平均年収', 'pension.years': '会社員の年数', 'pension.direct65': '年金の見込み額', 'pension.startAge': '年金の受け取り開始',
  'dc.balance': 'DC・iDeCoの残高', 'dc.monthly': 'DC・iDeCoの掛金', 'dc.years': 'DC・iDeCoの加入年数', 'dc.startAge': 'DC・iDeCoの受け取り開始', 'dc.payUntil': 'DC・iDeCoの掛金を払う年齢',
  'severance.amount': '退職金', 'severance.years': '勤続年数',
  'market.stock': '株の利回り', 'market.bondShare': '守りの債券比率', 'market.bond': '債券の利回り', 'market.inflation': '想定インフレ率',
};

export const STAGE_TYPES = ['会社員', 'アルバイト・副業', '自営業', '無職'];
const NUM = ['①', '②', '③', '④', '⑤'];

// 働き方の段階と、守りの債券を入れ始める年齢のチェック
function validateStages(inputs) {
  const errs = [];
  const st = inputs.stages ?? [];
  if (st.length > 5) return ['時期は5つまでです'];
  let prev = inputs.currentAge - 1;
  st.forEach((s, k) => {
    const n = NUM[k];
    if (!STAGE_TYPES.includes(s.type)) errs.push(`${n}の働き方の種類を選んでください`);
    if (!Number.isInteger(s.until) || s.until > 100) errs.push(`${n}の「～何歳まで」を100までの整数で入れてください`);
    else if (k === 0 && s.until < inputs.currentAge) errs.push(`${n}の「～何歳まで」は今の年齢以上にしてください`);
    else if (s.until <= prev) errs.push(`${n}は${NUM[k - 1]}より後の年齢にしてください`);
    if (Number.isInteger(s.until)) prev = Math.max(prev, s.until);
    if (s.method !== undefined && !['amount', 'rate'].includes(s.method)) errs.push(`${n}の取り崩し方（定額法・定率法）を選んでください`);
    if (s.method === 'rate') {
      if (s.pay != null && PAY_FACTOR[s.pay] == null) errs.push(`${n}の国民年金の納付を、全額納付・半額免除・全額免除から選んでください`);
      if (s.ins !== undefined && s.ins !== null && (!Number.isFinite(s.ins) || s.ins < 0)) errs.push(`${n}の国民健康保険料などを0以上の数字で入れてください`);
      if (!Number.isFinite(s.rate) || s.rate < 0 || s.rate > 1) errs.push(`${n}の取り崩し率を0～100%で入れてください`);
    } else if (s.living !== undefined && (!Number.isFinite(s.living) || s.living < 0)) errs.push(`${n}の使う額を0以上の数字で入れてください`);
    if (s.invest !== undefined && (!Number.isFinite(s.invest) || s.invest < 0)) errs.push(`${n}の投資を0以上の数字で入れてください`);
    if (s.type === '無職' && s.net == null) return; // 無職は収入の欄なし
    const [v, what] = s.net != null ? [s.net, '手取り'] : [s.gross, s.type === '自営業' ? '売上−経費' : '年収'];
    if (s.type === '自営業' && s.aoiro != null && !AOIRO.includes(s.aoiro)) errs.push(`${n}の青色申告の控除を選んでください`);
    if (!Number.isFinite(v) || v < 0) errs.push(`${n}の${what}を0以上の数字で入れてください`);
  });
  if (st.length && st.every((s) => s.living !== undefined || s.method === 'rate') && st[st.length - 1].until !== 100) errs.push('最後の時期は100歳までにしてください');
  const inv = inputs.invest ?? [];
  if (inv.length > 5) errs.push('投資の行は5つまでです');
  else inv.forEach((r, k) => {
    const n = `投資の${NUM[k]}`;
    if (!Number.isInteger(r.from) || !Number.isInteger(r.until) || r.until > 100) errs.push(`${n}の年齢を100までの整数で入れてください`);
    else if (r.from > r.until) errs.push(`${n}は「何歳から」を「何歳まで」以下にしてください`);
    if (!Number.isFinite(r.monthly) || r.monthly < 0) errs.push(`${n}の金額を0以上の数字で入れてください`);
  });
  const b = inputs.bondStartAge;
  if (!Number.isInteger(b) || b < inputs.currentAge || b > 100) errs.push('守りの債券を入れ始める年齢は、今の年齢～100歳の整数にしてください');
  return errs;
}

// 入力のチェック。問題があれば日本語の文を返す（空なら正常）
export function validate(inputs) {
  const errs = [];
  const get = (k) => k.split('.').reduce((o, p) => o?.[p], inputs);
  for (const k of Object.keys(LABELS)) {
    const v = get(k);
    if ((k === 'pension.direct65' || k === 'dc.payUntil') && v == null) continue;
    if (k === 'market.inflation') { if (!Number.isFinite(v)) errs.push(`${LABELS[k]}を数字で入れてください`); continue; }
    if (!Number.isFinite(v) || v < 0) errs.push(`${LABELS[k]}を0以上の数字で入れてください`);
  }
  const periods = (inputs.stages ?? []).length > 0 && inputs.stages.every((s) => s.living !== undefined || s.method === 'rate');
  for (const d of periods ? [] : [40, 50, 60, 70, 80, 90]) {
    const v = inputs.livingByDecade?.[d];
    if (!Number.isFinite(v) || v < 0) errs.push(`${d === 40 ? '～40' : d}代の取り崩し額を0以上の数字で入れてください`);
  }
  errs.push(...validateStages(inputs));
  if (errs.length) return errs;
  const ageKeys = { currentAge: inputs.currentAge, 'pension.startAge': inputs.pension.startAge, 'dc.startAge': inputs.dc.startAge };
  if (inputs.dc.payUntil != null) ageKeys['dc.payUntil'] = inputs.dc.payUntil;
  for (const [k, v] of Object.entries(ageKeys)) if (!Number.isInteger(v)) errs.push(`${LABELS[k]}は整数（歳）で入れてください`);
  if (errs.length) return errs;
  if (inputs.currentAge < 18 || inputs.currentAge > 99) errs.push('今の年齢は18～99歳で入れてください');
  if (inputs.pension.startAge < 60 || inputs.pension.startAge > 75) errs.push('年金の受け取り開始は60～75歳にしてください');
  if (inputs.dc.payUntil != null && inputs.dc.payUntil > 100) errs.push('DC・iDeCoの掛金を払う年齢は100までにしてください');
  if (inputs.dc.startAge < 60 || inputs.dc.startAge > 75) errs.push('DC・iDeCoの受け取り開始は60～75歳にしてください');
  if (inputs.currentAge > inputs.dc.startAge && inputs.dc.balance > 0) errs.push('DC・iDeCoを受け取り済みなら、「株・投資信託」に含めてください');
  if (inputs.dc.self !== undefined && !(Number.isFinite(inputs.dc.self) && inputs.dc.self >= 0 && inputs.dc.self <= inputs.dc.monthly)) errs.push('iDeCoの自分の給料から払う分は、0以上で毎月の掛金以下にしてください');
  if (inputs.dc.yield !== undefined && !(Number.isFinite(inputs.dc.yield) && inputs.dc.yield > -1)) errs.push('DC・iDeCoの想定利回りを数字で入れてください');
  if (inputs.market.bondShare > 1) errs.push('守りの債券比率は0～100%にしてください');
  const h = holdingsOf(inputs);
  for (const [k, name] of [['cash', '現金・預金'], ['bond', '債券'], ['gold', 'ゴールド'], ['crypto', '暗号資産']]) {
    if (!Number.isFinite(h[k]) || h[k] < 0) errs.push(`${name}の金額を0以上の数字で入れてください`);
  }
  for (const [k, name] of [['bond', '債券'], ['gold', 'ゴールド'], ['crypto', '暗号資産']]) {
    const v = inputs.market[k];
    if (v !== undefined && !(Number.isFinite(v) && v > -1)) errs.push(`${name}の利回りを数字で入れてください`);
  }
  const ins = inputs.insurance ?? [];
  if (ins.length > 3) errs.push('保険の受け取りは3つまでです');
  ins.forEach((r, k) => {
    if (!Number.isInteger(r.age) || r.age < inputs.currentAge || r.age > 100) errs.push(`保険${k + 1}の受け取る年齢を、今の年齢～100歳の整数で入れてください`);
    if (!Number.isFinite(r.amount) || r.amount < 0) errs.push(`保険${k + 1}の受け取る金額を0以上の数字で入れてください`);
  });
  return errs;
}

// 小さい方から数えて q×件数 番目（1,000件の中央値は500番目、下位10％は100番目、上位10％は900番目）
const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];

// その年齢で受け取る年金の手取り（税・社会保険料を引いた後、今の物価、万円/月）
export function pensionNetMonthlyAt(inputs, age) {
  const parts = pensionParts(inputs);
  const pen = { ...parts, startAge: inputs.pension.startAge, birthYear: inputs.startYear - inputs.currentAge, slide: inputs.pension.slide };
  return pensionNet(pensionGross(age, pen), age, { year: taxYear(inputs, age) }).net / 12;
}

export function runMonteCarlo(inputs, { n = 1000, seed = 20261219 } = {}) {
  const rng = makeRng(seed);
  const years = 101 - inputs.currentAge;
  const counts = { up: 0, down: 0, depleted: 0 };
  const deplete = [];
  const cols = Array.from({ length: years }, () => []);
  const spendCols = Array.from({ length: years }, () => []);
  const drawCols = Array.from({ length: years }, () => []);
  const grossCols = Array.from({ length: years }, () => []);
  // 内訳：その年の「毎月使えるお金」と、その試行の内訳（手取り・年金・保険料・投資に回す分・使わない余り・取り崩しの出どころ）
  const rowCols = Array.from({ length: years }, () => []);
  const ROW_KEYS = ['income', 'pension', 'ins', 'invest', 'surplus', 'drawCash', 'drawLump', 'drawOwn'];
  let ages = [];
  // ゴールド・暗号資産を持つときだけ、別の乱数を作る（株の乱数の並びは変えない）
  const h = holdingsOf(inputs);
  const rng2 = h.gold > 0 || h.crypto > 0 ? makeRng(seed + 1) : null;
  for (let k = 0; k < n; k++) {
    const z = Array.from({ length: years }, () => normal(rng));
    const e = rng2 ? Array.from({ length: years }, () => ({ gold: normal(rng2), crypto: normal(rng2) })) : null;
    const r = simulatePath(inputs, z, e);
    ages = r.ages;
    counts[classify(r.retireTotal, r.total[years - 1], r.depletedAge != null)]++;
    deplete.push(r.depletedAge ?? 101);
    r.total.forEach((v, i) => cols[i].push(v));
    r.spend.forEach((v, i) => {
      if (Number.isNaN(v)) return;
      spendCols[i].push(v);
      rowCols[i].push([v, ...ROW_KEYS.map((k) => r.breakdown[k][i])]);
    });
    r.breakdown.draw.forEach((v, i) => {
      if (Number.isNaN(v)) return;
      drawCols[i].push(v);
      grossCols[i].push(r.breakdown.drawGross[i]);
    });
  }
  deplete.sort((a, b) => a - b);
  const p10Age = pct(deplete, 0.1);
  const bands = { ages, p10: [], p25: [], p50: [], p75: [], p90: [] };
  for (const c of cols) {
    c.sort((a, b) => a - b);
    bands.p10.push(pct(c, 0.1)); bands.p25.push(pct(c, 0.25)); bands.p50.push(pct(c, 0.5)); bands.p75.push(pct(c, 0.75)); bands.p90.push(pct(c, 0.9));
  }
  // 定率法の年は「使えるお金」、定額法の年は「毎月取り崩す額」（万円/月）。全部尽きた年は null
  bands.spend = { p10: [], p25: [], p50: [], p75: [], p90: [], draw: { p10: [], p50: [], p90: [] }, method: ages.map((a) => stageAt(inputs, a)?.method ?? 'amount') };
  for (const c of spendCols) {
    c.sort((a, b) => a - b);
    for (const q of ['p10', 'p25', 'p50', 'p75', 'p90']) bands.spend[q].push(c.length ? pct(c, { p10: 0.1, p25: 0.25, p50: 0.5, p75: 0.75, p90: 0.9 }[q]) : null);
  }
  for (const c of drawCols) {
    c.sort((a, b) => a - b);
    for (const q of ['p10', 'p50', 'p90']) bands.spend.draw[q].push(c.length ? pct(c, { p10: 0.1, p50: 0.5, p90: 0.9 }[q]) : null);
  }
  // 参考：売る額（税金を引く前）の中央値
  // 内訳：「毎月使えるお金」がちょうど中央値になる1つの試行の内訳を使う。
  // 部品を全部同じ試行から取るので、手取り＋年金−保険料−投資に回す分−使わない余り＋取り崩し＝中央値 がぴったり合う
  // （定率法で投資の額が資産で変わる年、尽きた試行がある年、全部尽きた後の年も同じ）
  const fixed = { income: [], pension: [], ins: [], invest: [], surplus: [] };
  bands.spend.drawSplit = { cash: [], lump: [], own: [] };
  for (const c of rowCols) {
    c.sort((a, b) => a[0] - b[0]);
    const row = c.length ? pct(c, 0.5) : null;
    const at = (k) => (row ? row[1 + ROW_KEYS.indexOf(k)] : null);
    for (const k of Object.keys(fixed)) fixed[k].push(at(k));
    bands.spend.drawSplit.cash.push(at('drawCash')); bands.spend.drawSplit.lump.push(at('drawLump')); bands.spend.drawSplit.own.push(at('drawOwn'));
  }
  bands.spend.fixed = fixed;
  bands.spend.drawGross = grossCols.map((c) => { if (!c.length) return null; c.sort((a, b) => a - b); return pct(c, 0.5); });
  const parts = pensionParts(inputs);
  const pen = { ...parts, startAge: inputs.pension.startAge, birthYear: inputs.startYear - inputs.currentAge, slide: 'なし' };
  return {
    share: { up: counts.up / n, down: counts.down / n, depleted: counts.depleted / n },
    depleteP10: p10Age >= 101 ? null : p10Age,
    afterDeplete: counts.depleted === 0 ? null : (() => {
      const age = Math.max(p10Age >= 101 ? inputs.pension.startAge : p10Age, inputs.pension.startAge);
      return { age, monthly: pensionNetMonthlyAt(inputs, age) };
    })(),
    bands,
    pension: { at65Monthly: (parts.kiso65 + parts.kosei65) / 12, atStartMonthly: pensionGross(inputs.pension.startAge, pen) / 12 },
  };
}

// グラフをタップした年齢に一番近い年の 下限(1割)・真ん中・上限(9割)
export function bandAt(bands, age) {
  const a = bands.ages;
  const i = Math.min(a.length - 1, Math.max(0, Math.round(age - a[0])));
  return { age: a[i], p10: bands.p10[i], p25: bands.p25?.[i], p50: bands.p50[i], p75: bands.p75?.[i], p90: bands.p90[i] };
}

// 万円の数字を「1億2,345万円」の形にする
export function yenText(v) {
  const m = Math.round(Math.max(0, v));
  if (m === 0) return '0円';
  const oku = Math.floor(m / 10000), rest = m % 10000;
  return `${oku ? `${oku}億` : ''}${rest ? `${rest.toLocaleString('ja-JP')}万` : ''}円`;
}

// 毎月使えるお金の内訳（中央値の場合・万円/月）：年齢ごとに 手取り（差引後）・公的年金・取り崩し（現金・一時金の運用分・自分の資産）
export function mixRows(bands) {
  const sp = bands.spend, f = sp?.fixed, d = sp?.drawSplit;
  if (!f || !d) return [];
  const z = (v) => (v == null || !(v > 0) ? 0 : v);
  // 保険料・投資に回す分・使わない余り・マイナスの手取り（住民税だけ払う年など）は、手取り → 年金 → 取り崩しの順に差し引く。
  // こうすると、棒の高さの合計が「毎月使えるお金」（中央値の場合）と同じになる
  return bands.ages.map((age, i) => {
    const r = { age, income: z(f.income[i]), pension: z(f.pension[i]), cash: z(d.cash[i]), lump: z(d.lump[i]), own: z(d.own[i]) };
    let cut = z(f.ins[i]) + z(f.invest[i]) + z(f.surplus[i]) + Math.max(0, -(f.income[i] ?? 0));
    for (const k of ['income', 'pension', 'cash', 'lump', 'own']) { const c = Math.min(cut, r[k]); r[k] -= c; cut -= c; }
    return r;
  });
}
