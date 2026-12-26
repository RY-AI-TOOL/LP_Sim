// 税金と社会保険料の計算（単位：万円/年）。LP Sim の DC受取シート（K～O列）を移したもの。

// 所得税の速算表：[課税所得の下限, 税率, 控除額]
export const BRACKETS = [
  [0, 0.05, 0],
  [195, 0.1, 9.75],
  [330, 0.2, 42.75],
  [695, 0.23, 63.6],
  [900, 0.33, 153.6],
  [1800, 0.4, 279.6],
  [4000, 0.45, 479.6],
];

export function quickTax(taxable) {
  if (!(taxable > 0)) return 0;
  let row = BRACKETS[0];
  for (const b of BRACKETS) if (taxable >= b[0]) row = b;
  return Math.max(0, taxable * row[1] - row[2]);
}

// 公的年金等控除
function pensionDeduction(gross, age) {
  if (age < 65 && gross <= 130) return 60;
  if (age >= 65 && gross <= 330) return 110;
  if (gross <= 410) return gross * 0.25 + 27.5;
  if (gross <= 770) return gross * 0.15 + 68.5;
  if (gross <= 1000) return gross * 0.05 + 145.5;
  return 195.5;
}

// 国保の所得割の料率（仮の値。LP Sim と同じ）。市区町村ごとに違う
export const KOKUHO_RATE = 0.1;

// 所得税の基礎控除（合計所得金額 total 万円）。令和8・9年分と令和10年分以後で違う。2,350万円を超える場合の減額は入れない
// 出典：国税庁 No.1199 基礎控除、財務省「令和8年度税制改正の大綱」
export function basicDeduction(total, year) {
  if (year <= 2027) return total <= 489 ? 104 : total <= 655 ? 67 : 62;
  return total <= 132 ? 99 : 62;
}

// 公的年金の手取り。国保の料率・介護保険料・後期高齢者医療保険料は仮の値（LP Sim と同じ）
// medical:false：医療の保険料（国保・75歳以上は後期高齢者医療）を年金からは引かない（会社の健康保険に入っている、
// または保険料を自分で入れた時期）。介護保険料（65歳以上）は引く
// year：西暦を渡すと、その年分の基礎控除を使う。渡さなければ前からの額（132万円以下95万円、それ以外62万円）
export function pensionNet(gross, age, opt = {}) {
  const p = { kokuhoRate: KOKUHO_RATE, kaigo: 7.5, kouki: 8.6, medical: true, ...opt };
  if (!(gross > 0)) return { net: 0, insurance: 0, incomeTax: 0, residentTax: 0, misc: 0 };
  const misc = Math.max(0, gross - pensionDeduction(gross, age));
  const medical = !p.medical ? 0 : age >= 75 ? p.kouki : Math.max(0, misc - 43) * p.kokuhoRate;
  const insurance = medical + (age >= 65 ? p.kaigo : 0);
  const taxable = Math.max(0, misc - (p.year != null ? basicDeduction(misc, p.year) : misc <= 132 ? 95 : 62) - insurance);
  const incomeTax = quickTax(taxable) * 1.021;
  const residentTax = misc <= 45 ? 0 : Math.max(0, misc - 43 - insurance) * 0.1 + 0.5;
  return { net: gross - insurance - incomeTax - residentTax, insurance, incomeTax, residentTax, misc };
}

// 退職所得控除（年数に対する額）
export const retirementDeduction = (years) => (years <= 20 ? Math.max(80, 40 * years) : 800 + 70 * (years - 20));

// 前に受けた退職手当等（退職金・DCの一時金）と勤続期間が重なる年数。前の収入金額がその控除額に満たないときは、
// 収入金額に見合う年数（800万円以下は収入÷40万円、超えは（収入−800万円）÷70万円＋20、1未満切捨て）までを重複期間とする
// 出典：国税庁 No.2732 退職手当等に対する源泉徴収 https://www.nta.go.jp/taxes/shiraberu/taxanswer/gensen/2732.htm
// overlap：実際に重なる年数（分かる場合）。前の期間の終わり側で重なるとみなし、見合う年数が前の期間より短い分だけ減らす
export function overlapYears(prev, thisYears, overlap = null) {
  const full = prev.amount >= retirementDeduction(prev.years);
  const eq = prev.amount <= 800 ? prev.amount / 40 : (prev.amount - 800) / 70 + 20;
  const counted = full ? prev.years : Math.floor(eq);
  if (overlap != null) return Math.max(0, Math.min(thisYears, overlap - Math.max(0, prev.years - counted)));
  return Math.min(thisYears, counted);
}

// 重なる年数の分を引いた退職所得控除（最低80万円）
export function retirementDeductionAfter(years, overlap = 0) {
  const base = retirementDeduction(years);
  return overlap > 0 ? Math.max(80, base - (overlap <= 20 ? 40 * overlap : 800 + 70 * (overlap - 20))) : base;
}

// 退職所得（DCの一時金・退職金）の手取り。years は加入年数・勤続年数。
// overlap：前に受けた退職手当等と重なる年数。重なる分の控除（年数に対する額）を引いた残りが控除額（最低80万円）
export function retirementLumpNet(amount, years, overlap = 0) {
  if (!(amount > 0)) return { net: 0, tax: 0 };
  const deduction = retirementDeductionAfter(years, overlap);
  const half = Math.max(0, (amount - deduction) / 2);
  const tax = quickTax(half) * 1.021 + half * 0.1;
  return { net: amount - tax, tax };
}

// 会社員の社会保険料（本人負担分、2026年度）。協会けんぽ全国平均・厚生年金・雇用保険
export const SOCIAL = { kenpo: 0.0495, kaigo: 0.0081, kodomo: 0.00115, kosei: 0.0915, koyo: 0.005, koseiCapMonthly: 65 };
const kaigoAge = (age) => age >= 40 && age <= 64;

// 給与所得控除（最低69万円：令和8年分以後。令和8・9年分だけの特例（実質74万円）は入れない）
function wageDeduction(g) {
  const band = g <= 180 ? g * 0.4 - 10 : g <= 360 ? g * 0.3 + 8 : g <= 660 ? g * 0.2 + 44 : g <= 850 ? g * 0.1 + 110 : 195;
  return Math.max(69, band);
}

// 給与所得（額面から給与所得控除を引いた額・万円/年）。国保の目安に使う
export const wageIncome = (gross) => (gross > 0 ? Math.max(0, gross - wageDeduction(gross)) : 0);

// 自営業の青色申告特別控除（万円）。75万円は令和9年分から（それより前の年は65万円まで）
// 出典：国税庁の案内（令和9年分から適用） https://www.nta.go.jp/taxes/shiraberu/shinkoku/kojin_jigyo/0026007-003_02.pdf
export const AOIRO = [0, 10, 65, 75];
// 働いて得た所得（万円/年）。会社員・アルバイトは給与所得、自営業は「売上−経費」から青色申告特別控除を引いた額
export function workIncome(gross, type, aoiro = 0, year = null) {
  if (type !== '自営業') return wageIncome(gross);
  return gross > 0 ? Math.max(0, gross - (year != null && year < 2027 ? Math.min(65, aoiro) : aoiro)) : 0;
}

// 国保の定額分（均等割・介護分、単身・万円/年）。市区町村ごとに違う仮の値で、東京都中央区の令和7年度の例
// （医療分47,300円＋後期高齢者支援金分16,800円、40～64歳は介護分16,600円）。
// 軽減：所得（給与所得＋年金の所得）が43万円以下は7割、43＋31万円以下は5割、43＋57万円以下は2割（令和8年度、単身）
// income に true／false を渡すと、7割軽減あり／なし（古い呼び方）
// 出典：中央区「国民健康保険料の軽減」 https://www.city.chuo.lg.jp/a0024/kurashi/hokennenkin/kokuho/kokuhonitsuite/noufu/fhonen_20100326151515959.html
//       世田谷区「令和8年度 軽減基準表」 https://www.city.setagaya.lg.jp/02060/300.html
export const KOKUHO_FLAT = { base: 6.41, kaigo: 1.66 };
export function kokuhoCut(income) {
  if (typeof income === 'boolean') return income ? 0.7 : 0;
  return income <= 43 ? 0.7 : income <= 43 + 31 ? 0.5 : income <= 43 + 57 ? 0.2 : 0;
}
export function kokuhoFlat(age, income) {
  if (age >= 75) return 0; // 後期高齢者医療は別に計算
  const f = 1 - kokuhoCut(income);
  return KOKUHO_FLAT.base * f + (age >= 40 && age <= 64 ? KOKUHO_FLAT.kaigo * f : 0);
}

// 給料（額面・万円/年）の手取り。住民税は翌年に払うので takeHome には含めない
// 自営業は gross に「売上−経費」を渡す
export function wageNet(gross, age, type, ideco = 0, year = null, aoiro = 0) {
  if (!(gross > 0)) return { takeHome: 0, social: 0, incomeTax: 0, residentTax: 0 };
  const s = SOCIAL;
  const social = type === '会社員'
    ? gross * (s.kenpo + s.kodomo + s.koyo + (kaigoAge(age) ? s.kaigo : 0)) + Math.min(gross, s.koseiCapMonthly * 12) * s.kosei
    : 0; // アルバイト・副業、自営業：国民年金・国保は生活費（取り崩し額）に含めてもらう
  const income = workIncome(gross, type, aoiro, year);
  // iDeCoの自己負担分は全額が所得控除（所得税・住民税が安くなる）。手取りからは掛金を引く
  const incomeTax = quickTax(Math.max(0, income - social - (year != null ? basicDeduction(income, year) : 62) - ideco)) * 1.021;
  const residentTax = income <= 45 ? 0 : Math.max(0, income - social - 43 - ideco) * 0.1 + 0.5;
  return { takeHome: gross - social - incomeTax - ideco, social, incomeTax, residentTax };
}

// 給料と年金を同じ年にもらうとき、別々に計算した税より増える分（万円/年）。
// 給与所得と年金の雑所得を合計して、基礎控除などを1回だけ使う（住民税も同じ）。別々の計算は wageNet と pensionNet がしている
export function combinedExtraTax({ gross, type, age, ideco = 0, aoiro = 0 }, pensionGrossAmount, opt = {}) {
  if (!(gross > 0) || !(pensionGrossAmount > 0)) return 0;
  const w = wageNet(gross, age, type, ideco, opt.year ?? null, aoiro);
  const p = pensionNet(pensionGrossAmount, age, opt);
  const wIncome = workIncome(gross, type, aoiro, opt.year ?? null);
  const sum = (wIncome - w.social - ideco) + (p.misc - p.insurance);
  const combInc = quickTax(Math.max(0, sum - (opt.year != null ? basicDeduction(wIncome + p.misc, opt.year) : 62))) * 1.021;
  const combRes = wIncome + p.misc <= 45 ? 0 : Math.max(0, sum - 43) * 0.1 + 0.5;
  return Math.max(0, combInc - (w.incomeTax + p.incomeTax)) + Math.max(0, combRes - (w.residentTax + p.residentTax));
}
