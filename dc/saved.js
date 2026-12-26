// 入力の保存・呼び出し用：この端末のブラウザに残した値を、画面に入れる前にきれいにする
import { NAMES, YIELD, INFL } from './compare.js?v=202612261944';

export const SLOTS = [1, 2, 3];
export const NAME_MAX = 10; // 保存名の最大の長さ
export const slotKey = (n) => `dc-uketori-kurabe-v1-${n}`;
export const BLANK = { ...Object.fromEntries(Object.keys(NAMES).map((k) => [k, ''])), yield: String(YIELD), infl: String(INFL) };

const text = (s, max) => (typeof s === 'string' || typeof s === 'number' ? String(s).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
export const cleanName = (s) => (typeof s === 'string' ? text(s, NAME_MAX) : '');

// 壊れていれば null。知らない項目は捨て、足りない項目は空欄にする
export function cleanSaved(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;
  if (!raw.fields || typeof raw.fields !== 'object' || Array.isArray(raw.fields)) return null;
  const fields = Object.fromEntries(Object.keys(NAMES).map((k) => [k, text(raw.fields[k], 20)]));
  return { v: 1, name: cleanName(raw.name), savedAt: typeof raw.savedAt === 'string' ? text(raw.savedAt, 20) : '', fields };
}

// 何も入れていないか（最初から入っている利回りと物価は数えない）
export const isBlank = (fields) => Object.keys(NAMES).every((k) => k === 'yield' || k === 'infl' || String(fields[k] ?? '').trim() === '');
