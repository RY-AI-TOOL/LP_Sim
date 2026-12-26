// 入力値の保存・呼び出し用：ブラウザに残した値を、画面に入れる前にきれいにする（壊れた物・知らない項目は捨てる）
import { STAGE_TYPES } from './simulate.js?v=202612261354';

export const SAVE_KEY = 'shisan-simulation-v1';
export const SLOTS = 3;
export const NAME_MAX = 10; // 保存名の最大の長さ
// 保存先の名前。1番目は以前の1件保存と同じ名前（前に保存した値がそのまま1番目に残る）
export const slotKey = (n) => (n === 1 ? SAVE_KEY : `${SAVE_KEY}-${n}`);

// 画面の数字欄・選択欄（id）
export const FIELD_IDS = ['age', 'assets', 'income', 'years', 'penStart', 'stock', 'infl', 'bondShare', 'bondStart',
  'dcBal', 'dcMonthly', 'dcSelf', 'dcPayUntil', 'dcYield', 'dcYears', 'dcStart', 'sevAmount', 'sevYears',
  'cash', 'bondAmt', 'bondYield', 'gold', 'goldYield', 'crypto', 'cryptoYield', 'ins1Age', 'ins1Amt', 'ins2Age', 'ins2Amt', 'ins3Age', 'ins3Amt'];
// 12/21に足した欄（株以外の資産・保険）。古い保存データには無いので、呼び出すときは初期値に戻す
export const NEW_FIELDS = ['cash', 'bondAmt', 'bondYield', 'gold', 'goldYield', 'crypto', 'cryptoYield', 'ins1Age', 'ins1Amt', 'ins2Age', 'ins2Amt', 'ins3Age', 'ins3Amt'];

const STAGE_KEYS = ['until', 'amt', 'living', 'rate', 'ins', 'invest', 'pay', 'aoiro'];
const NUMERIC = /^[0-9０-９.．,，\- ]*$/; // 数字と小数点・コンマ・マイナスだけ

const num = (v) => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v : '';
  return NUMERIC.test(s) ? s : '';
};

export function cleanSaved(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;
  if (!raw.fields || typeof raw.fields !== 'object' || !Array.isArray(raw.stages)) return null;
  if (raw.stages.length < 1 || raw.stages.length > 5) return null;
  const fields = {};
  for (const id of FIELD_IDS) if (id in raw.fields) fields[id] = num(raw.fields[id]);
  const stages = [];
  for (const r of raw.stages) {
    // 12/26になくした「傷病手当」の時期は、会社員・年収は空欄にして呼び出す（前の保存を開けなくしないため）
    const s = r && r.type === '傷病手当' ? { ...r, type: '会社員', amt: '' } : r;
    if (!s || !STAGE_TYPES.includes(s.type) || !['amount', 'rate'].includes(s.method)) return null;
    const c = { type: s.type, method: s.method };
    for (const k of STAGE_KEYS) c[k] = num(s[k]);
    stages.push(c);
  }
  const savedAt = typeof raw.savedAt === 'string' && raw.savedAt.length <= 20 && /^[0-9/: ]*$/.test(raw.savedAt) ? raw.savedAt : '';
  const name = typeof raw.name === 'string' ? raw.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, NAME_MAX) : '';
  return { v: 1, savedAt, name, fields, stages };
}

// 2つの入力（collectFormの形）が、保存日時を除いて同じか。初期値のまま保存しようとしていないかの確認に使う
export const sameInput = (a, b) => JSON.stringify([a.fields, a.stages]) === JSON.stringify([b.fields, b.stages]);
