// 簡易検証：6つの入力だけで計算する。働く時期と退職後の2行の計画に置きかえ、DC・退職金・保険・株以外の資産は0
import { defaultInputs } from './simulate.js?v=202612261354';
import { parseNumber } from './parse.js?v=202612261354';

export const SIMPLE_IDS = ['sAge', 'sAssets', 'sIncome', 'sLiving', 'sInvest', 'sWorkUntil'];

const PENSION_FROM = 22; // 年金の加入は22歳から働いたとみなす
const PENSION_START = 65;
const pensionYears = (s) => Math.max(0, s.workUntil - PENSION_FROM + 1);

// 入力のチェック（簡易版の欄の名前で知らせる）。手取りより多く使う・積み立てるのはエラーにしない
export function validateSimple(s) {
  const errs = [];
  const need = [['age', '今の年齢'], ['income', '年収'], ['living', '毎月の生活費'], ['workUntil', '何歳まで働く']];
  for (const [k, name] of need) if (!Number.isFinite(s[k])) errs.push(`${name}を入れてください`);
  if (Number.isFinite(s.age) && Number.isFinite(s.workUntil) && s.workUntil < s.age) errs.push('何歳まで働くは、今の年齢以上にしてください');
  if (Number.isFinite(s.workUntil) && s.workUntil > 99) errs.push('何歳まで働くは99歳以下にしてください');
  if (Number.isFinite(s.age) && (!Number.isInteger(s.age) || s.age < 18 || s.age > 99)) errs.push('今の年齢は18～99歳の整数で入れてください');
  if (Number.isFinite(s.workUntil) && !Number.isInteger(s.workUntil)) errs.push('何歳まで働くは整数で入れてください');
  const plus = [['income', '年収'], ['living', '毎月の生活費'], ['invest', '毎月の投資信託の積立'], ['assets', '今の貯金・投資の合計']];
  for (const [k, name] of plus) if (Number.isFinite(s[k]) && s[k] < 0) errs.push(`${name}は0以上で入れてください`);
  return errs;
}

// 計算用の入力（runMonteCarlo に渡す形）。前提（利回り・物価など）は詳細版の初期値と同じ
export function simpleToInputs(s, startYear) {
  const d = defaultInputs();
  const assets = s.assets ?? 0;
  return {
    ...d,
    startYear, taxByYear: true, currentAge: s.age, assets, basis: assets,
    bondStartAge: Math.max(d.bondStartAge, s.age), // 画面に無い欄なので、今の年齢より前にならないようにする
    stages: [
      { type: '会社員', until: s.workUntil, method: 'amount', gross: s.income, living: s.living, invest: s.invest ?? 0, pay: 1 },
      { type: '無職', until: 100, method: 'amount', living: s.living, invest: 0, pay: 1 },
    ],
    pension: { ...d.pension, avgIncome: s.income, years: pensionYears(s), startAge: PENSION_START },
    dc: { ...d.dc, balance: 0, monthly: 0 },
    severance: { amount: 0, years: 0 },
    holdings: { cash: 0, bond: 0, gold: 0, crypto: 0 },
    insurance: [],
  };
}

const str = (v) => (v == null ? '' : String(v));

// 詳細版の欄と時期の計画の形（保存データと同じ形・値は文字列）
export function simpleToForm(s) {
  const row = (type, until, amt, invest) => ({ type, method: 'amount', until, amt, living: str(s.living), invest, rate: '4', ins: '', pay: '1' });
  return {
    fields: { age: str(s.age), assets: str(s.assets), income: str(s.income), years: str(pensionYears(s)), penStart: String(PENSION_START) },
    stages: [row('会社員', str(s.workUntil), str(s.income), str(s.invest ?? 0)), row('無職', '', '', '0')],
  };
}

// 詳細版の欄から簡易版の数字を作る。最初の会社員の行から年収・使う額・投資・最後の歳を取る
export function formToSimple(form) {
  const w = form.stages.find((r) => r.type === '会社員');
  const n = (v) => parseNumber(v);
  return {
    age: n(form.fields.age), assets: n(form.fields.assets),
    income: w ? n(w.amt) : null, living: w ? n(w.living) : null, invest: w ? n(w.invest) : null, workUntil: w ? n(w.until) : null,
  };
}
