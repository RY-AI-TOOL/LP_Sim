// 入力欄の文字を数字にする。全角数字・全角の小数点やマイナス・カンマも受け付ける。空欄は null
export function parseNumber(s) {
  const t = String(s ?? '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[．。]/g, '.').replace(/[－ー−]/g, '-').replace(/[,，、\s　]/g, '');
  return t === '' ? null : Number(t);
}
