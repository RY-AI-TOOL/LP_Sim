// DC・退職金 受け取り方くらべ：入力を計算用の形に直し、一時金・年金・併用の3通りを同じ条件で比べる（単位：万円）
import { defaultInputs, simulatePath, runMonteCarlo } from '../engine/simulate.js?v=202612261944';
import { parseNumber } from '../engine/parse.js?v=202612261944';

export const MODES = ['lump', 'annuity', 'mix'];
export const YIELD = 5, INFL = 2; // 初期値（%）

// 架空の例
export const EXAMPLE = {
  age: '58', retire: '60', income: '600', living: '25', assets: '2000', save: '5',
  pension: '190', penStart: '65', dc: '1500', dcMonthly: '3', dcYears: '20',
  sev: '1500', sevYears: '33', overlap: '20', dcStart: '65', annYears: '10', yield: '5', infl: '2',
};

const OPTIONAL = { income: 0, save: 0, dcMonthly: 0, sev: 0, sevYears: 0, overlap: null, yield: YIELD, infl: INFL };
export const NAMES = {
  age: '今の年齢', retire: '退職する年齢', income: '退職までの年収', living: '退職後の毎月の生活費', assets: '今の貯金・投資の合計', save: '退職までの毎月の積立',
  pension: '65歳からの年金の見込み', penStart: '年金の受け取り開始', dc: 'DCの残高', dcMonthly: 'DCの毎月の掛金', dcYears: 'DCの加入年数',
  sev: '退職金', sevYears: '勤続年数', overlap: '重なる年数', dcStart: 'DCを受け取り始める年齢', annYears: '年金で受け取る年数', yield: '利回り', infl: '物価の上がり方',
};
const INTEGER = ['age', 'retire', 'penStart', 'dcYears', 'sevYears', 'overlap', 'dcStart', 'annYears'];

// 画面の文字を数字にする。読めない文字は NaN（空欄とは区別する）
export function readInputs(form) {
  const v = {};
  for (const k of Object.keys(NAMES)) {
    const t = String(form[k] ?? '').trim();
    if (t === '') v[k] = k in OPTIONAL ? OPTIONAL[k] : NaN;
    else v[k] = parseNumber(t) ?? NaN;
  }
  return v;
}

const dcYearsAt = (v, start) => v.dcYears + (v.dcMonthly > 0 ? Math.max(0, Math.min(start, v.retire) - v.age) : 0);
const sevYearsAt = (v) => v.sevYears + v.retire - v.age;

export function validateCompare(v) {
  const errs = [];
  for (const k of Object.keys(NAMES)) {
    if (k === 'overlap' && v[k] === null) continue;
    if (!Number.isFinite(v[k])) errs.push(`${NAMES[k]}を数字で入れてください`);
    else if (v[k] < 0) errs.push(`${NAMES[k]}は0以上で入れてください`);
    else if (INTEGER.includes(k) && !Number.isInteger(v[k])) errs.push(`${NAMES[k]}は整数で入れてください`);
  }
  if (errs.length) return errs;
  if (v.age < 40 || v.age > 75) errs.push('今の年齢は40～75歳で入れてください');
  if (v.retire < v.age || v.retire > 75) errs.push('退職する年齢は、今の年齢～75歳で入れてください（退職済みなら今の年齢）');
  if (v.penStart < 60 || v.penStart > 75) errs.push('年金の受け取り開始は60～75歳で入れてください');
  if (v.dcStart < Math.max(60, v.age) || v.dcStart > 75) errs.push(`DCを受け取り始める年齢は${Math.max(60, v.age)}～75歳で入れてください`);
  if (v.annYears < 5 || v.annYears > 20) errs.push('年金で受け取る年数は5～20年で入れてください');
  if (!(v.dc > 0 || v.dcMonthly > 0 || v.sev > 0)) errs.push('DCの残高を入れてください');
  if (v.dc > 0 && !(v.dcYears > 0)) errs.push('DCの加入年数を入れてください（1年未満は1年）');
  if (v.sev > 0 && sevYearsAt(v) <= 5) errs.push('勤続5年以下の退職金は税金の計算が違うため、この道具では計算できません');
  if (v.overlap != null && v.overlap > Math.min(v.dcYears, v.sevYears)) errs.push('重なる年数は、DCの加入年数と勤続年数の短い方までにしてください');
  if (v.yield > 20 || v.infl > 20) errs.push('利回りと物価の上がり方は20%までで入れてください');
  return errs;
}

// まちがいではないが、気をつける点
export function notices(v) {
  const out = [];
  if (v.pension > 0 && v.pension < 40) out.push('年金の見込みが年40万円より少なくなっています。月額ではなく年額で入れてください。');
  if (v.dc > 0 && v.dcStart < 65 && dcYearsAt(v, v.dcStart) < 10) out.push('DCの加入期間が合わせて10年に足りないと、60歳からは受け取れません（最も遅い場合で65歳から）。加入先に確認してください。');
  return out;
}

export function toInputs(v, mode, dcStart = v.dcStart, thisYear = new Date().getFullYear()) {
  const d = defaultInputs();
  const add = dcYearsAt(v, dcStart) - v.dcYears; // 重なる年数も、同じ会社で掛金を払う間は増える
  const now = v.overlap ?? Math.min(v.dcYears, v.sevYears);
  // 退職までは給料で暮らすとみなす（生活費も余りも計算に入れず、貯金は積立の分だけ増える）
  const work = { type: '会社員', until: v.retire - 1, method: 'amount', gross: v.income, living: 0, invest: v.save, pay: 1 };
  const after = { type: '無職', until: 100, method: 'amount', living: v.living, invest: 0, pay: 1 };
  return {
    ...d, taxByYear: true, startYear: thisYear, currentAge: v.age, assets: v.assets, basis: v.assets, bondStartAge: 100,
    stages: v.retire > v.age ? [work, after] : [after],
    pension: { ...d.pension, direct65: v.pension, startAge: v.penStart },
    dc: { balance: v.dc, monthly: v.dcMonthly, years: dcYearsAt(v, dcStart), startAge: dcStart, payUntil: null, yield: v.yield / 100, self: 0, mode, annYears: v.annYears, overlap: now + add },
    severance: { amount: v.sev, years: v.sev > 0 ? sevYearsAt(v) : 0 },
    market: { ...d.market, stock: v.yield / 100, bondShare: 0, inflation: v.infl / 100 },
  };
}

const total = (rows, f) => rows.reduce((t, r) => t + f(r), 0);
// 受け取り方で変わる税金と保険料：DCと退職金がない場合との差（値動きなし）
function burdenOf(v, inputs) {
  const none = { ...inputs, dc: { ...inputs.dc, balance: 0, monthly: 0 }, severance: { amount: 0, years: 0 } };
  const path = simulatePath(inputs, null);
  return { path, burden: total(path.detail, (r) => r.burden) - total(simulatePath(none, null).detail, (r) => r.burden) };
}

export function comparePlans(v, { n = 1000 } = {}) {
  return MODES.map((mode) => {
    const inputs = toInputs(v, mode);
    const { path, burden } = burdenOf(v, inputs);
    const lump = total(path.detail, (r) => r.dcLump), ann = total(path.detail, (r) => r.dcAnn);
    const mc = runMonteCarlo(inputs, { n }); // 乱数の種が同じなので、3通りとも同じ値動きになる
    return {
      mode, burden, lump, ann,
      net: lump + ann + total(path.detail, (r) => r.sev) - burden,
      keep: 1 - mc.share.depleted,
      at90: mc.bands.p50[90 - v.age],
      same: mode !== 'mix' ? null : ann === 0 ? 'lump' : lump === 0 ? 'annuity' : null,
      rows: path.detail.map((r, i) => ({ ...r, money: path.liquid[i] })),
    };
  });
}

export function shiftTable(v) {
  const out = [];
  for (let start = Math.max(60, v.age); start <= 75; start++) {
    out.push({ start, ...Object.fromEntries(MODES.map((m) => [m, burdenOf(v, toInputs(v, m, start)).burden])) });
  }
  return out;
}
