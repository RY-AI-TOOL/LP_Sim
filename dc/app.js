// 画面：入力を読み、結果の表・グラフ・内訳を出す
import { EXAMPLE, NAMES, MODES, readInputs, validateCompare, notices, comparePlans, shiftTable } from './compare.js?v=202612261944';
import { slotKey, cleanSaved, cleanName, isBlank, BLANK, NAME_MAX } from './saved.js?v=202612261944';

const $ = (id) => document.getElementById(id);
const LABEL = { lump: '一時金', annuity: '年金', mix: '併用' };
const man = (n) => Math.round(n).toLocaleString('ja-JP').replace(/^-0$/, '0');
const SMALL = 20; // 差がこれより小さければ「差は小さい」と書く（万円）

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function fillList(ul, items) {
  ul.replaceChildren(...items.map((t) => el('li', t)));
  ul.hidden = items.length === 0;
}
function fillTable(table, head, rows, cls = []) {
  const thead = el('thead'), tr = el('tr'), body = el('tbody');
  for (const h of head) tr.append(h instanceof Node ? h : el('th', h));
  thead.append(tr);
  rows.forEach((r, i) => { const row = el('tr', null, cls[i]); r.forEach((c, k) => row.append(el(k === 0 ? 'th' : 'td', c))); body.append(row); });
  table.replaceChildren(thead, body);
}
function modeHead(mode) {
  const th = el('th'); th.append(el('i', null, `key ${mode}`), LABEL[mode]); return th;
}

function showSummary(v, res) {
  $('title').textContent = `DCを${v.dcStart}歳から受け取る場合（年金は${v.annYears}年）`;
  fillTable($('summary'), ['（万円）', ...res.map((r) => modeHead(r.mode))], [
    ['税金と保険料', ...res.map((r) => man(r.burden))],
    ['手取りの合計', ...res.map((r) => man(r.net))],
    ['100歳まで持つ', ...res.map((r) => `${Math.round(r.keep * 100)}%`)],
    ['90歳のお金', ...res.map((r) => man(r.at90))],
    ['DCの一時金', ...res.map((r) => man(r.lump))],
    ['DCの年金（計）', ...res.map((r) => man(r.ann))],
  ], ['big']);
  const b = res.map((r) => r.burden), d = Math.max(...b) - Math.min(...b);
  $('diff').textContent = d < SMALL ? `税金と保険料の差は小さいです（最大で約${man(d)}万円）。` : `税金と保険料は、受け取り方で最大 約${man(d)}万円違います。`;
  const mix = res.find((r) => r.mode === 'mix');
  $('mixNote').textContent = mix.same === 'lump' ? '併用：全額が控除の枠に収まるので、一時金と同じ結果です。'
    : mix.same === 'annuity' ? '併用：退職金で控除の枠を使い切っているので、年金と同じ結果です。' : `併用：控除の枠の約${man(mix.lump)}万円を一時金、残りを年金で受け取る計算です。`;
}

function showShift(v, table) {
  const ages = [...new Set([60, 65, 70, 75, v.dcStart])].filter((a) => table.some((r) => r.start === a)).sort((a, b) => a - b);
  const rows = ages.map((a) => table.find((r) => r.start === a));
  const top = Math.max(1, ...rows.flatMap((r) => MODES.map((m) => r[m])));
  const NS = 'http:' + '//www.w3.org/2000/svg', W = 340, base = 146, H = 122, gw = W / rows.length, bw = Math.min(20, gw / 3 - 5);
  const add = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
  const out = [];
  rows.forEach((r, g) => {
    const cx = gw * (g + 0.5);
    MODES.forEach((m, k) => {
      const h = Math.max(0, r[m]) / top * H, x = cx + (k - 1) * (bw + 2) - bw / 2, y = base - h, q = Math.min(4, h);
      const p = add('path', { class: m, d: `M${x} ${base}V${y + q}Q${x} ${y} ${x + q} ${y}H${x + bw - q}Q${x + bw} ${y} ${x + bw} ${y + q}V${base}Z` });
      p.append(add('title', {}, `${r.start}歳から・${LABEL[m]}：${man(r[m])}万円`));
      out.push(p, add('text', { x: x + bw / 2, y: y - 4 }, man(r[m])));
    });
    out.push(add('text', { x: cx, y: base + 14, class: r.start === v.dcStart ? 'picked' : '' }, `${r.start}歳から`));
  });
  out.push(add('line', { class: 'axis', x1: 0, x2: W, y1: base, y2: base }));
  $('chart').replaceChildren(...out);
  fillTable($('shift'), ['開始（万円）', ...MODES.map((m) => modeHead(m))], table.map((r) => [`${r.start}歳`, ...MODES.map((m) => man(r[m]))]), table.map((r) => (r.start === v.dcStart ? 'big' : '')));
}

function showYears(res, mode) {
  $('tabs').replaceChildren(...res.map((r) => {
    const b = el('button', LABEL[r.mode]); b.type = 'button'; b.setAttribute('aria-pressed', String(r.mode === mode));
    b.addEventListener('click', () => showYears(res, r.mode)); return b;
  }));
  const rows = res.find((r) => r.mode === mode).rows;
  fillTable($('years'), ['年齢', 'DC', '退職金', '公的 年金', '税金と 保険料', '手元の お金'],
    rows.map((r) => [`${r.age}歳`, man(r.dcLump + r.dcAnn), man(r.sev), man(r.pension), man(r.burden), man(r.money)]));
}

const form = () => Object.fromEntries(Object.keys(NAMES).map((k) => [k, $(k).value]));
function run() {
  const v = readInputs(form()), errs = validateCompare(v);
  fillList($('errors'), errs);
  $('staleNote').hidden = true; $('result').classList.remove('stale');
  $('result').hidden = errs.length > 0;
  if (errs.length) return false;
  const res = comparePlans(v);
  fillList($('notices'), notices(v));
  showSummary(v, res); showShift(v, shiftTable(v)); showYears(res, 'lump');
  $('result').scrollIntoView({ block: 'start' });
  return true;
}

$('form').addEventListener('submit', (e) => { e.preventDefault(); run(); });
$('form').addEventListener('input', () => { if (!$('result').hidden) { $('result').classList.add('stale'); $('staleNote').hidden = false; } });

const fill = (fields) => { for (const k of Object.keys(NAMES)) $(k).value = fields[k]; };
const say = (t) => { $('saveMsg').textContent = t; };
const sameForm = (a, b) => Object.keys(NAMES).every((k) => a[k] === b[k]);
// 自分で入れた数字があるときだけ、消す前に聞く（空欄や入力例のままなら聞かない）
const okToReplace = (q) => { const f = form(); return isBlank(f) || sameForm(f, EXAMPLE) || window.confirm(q); };

$('exampleBtn').addEventListener('click', () => {
  if (!okToReplace('今の入力を消して、入力例に入れ替えますか？')) return;
  fill(EXAMPLE); say('入力例を入れました。'); run();
});
$('resetBtn').addEventListener('click', () => {
  if (!okToReplace('入力をすべて消しますか？（保存したものは消えません）')) return;
  fill(BLANK); closeSlots();
  $('result').hidden = true; $('errors').hidden = true; $('staleNote').hidden = true;
  say('入力をすべて消しました。利回りと物価は最初の値に戻しました。保存したものは残っています。');
});

// 入力の保存・呼び出し・消去（押したときだけ、この端末のブラウザの中に残す）
let slotMode = null;
function storage(fn) {
  try { return fn(window.localStorage); } catch { say('このブラウザでは保存を使えません（プライベートモードなど）。'); return undefined; }
}
// 空きは null、保存が使えなければ undefined
function slotInfo(n) {
  const raw = storage((st) => st.getItem(slotKey(n)));
  if (raw == null) return raw;
  let c = null;
  try { c = cleanSaved(JSON.parse(raw)); } catch { c = null; }
  return c ?? { broken: true, name: '読み込めない', savedAt: '' };
}
const slotName = (n, c) => `保存${n}${c.name ? `「${c.name}」` : ''}`;
function closeSlots() { slotMode = null; $('slotRow').hidden = true; }
function openSlots(mode) {
  const infos = [1, 2, 3].map(slotInfo);
  if (infos.includes(undefined)) return;
  if (mode === 'save' && isBlank(form())) { closeSlots(); say('まだ何も入力されていません。'); return; }
  if (mode !== 'save' && infos.every((c) => c === null)) { closeSlots(); say('保存したものはまだありません。'); return; }
  slotMode = mode; say('');
  $('slotTitle').textContent = { save: 'どこに保存しますか？', load: 'どれを呼び出しますか？', clear: 'どれを消しますか？' }[mode];
  $('slotRow').querySelectorAll('button[data-slot]').forEach((b, i) => {
    const c = infos[i];
    b.textContent = c ? `${i + 1}：${c.name || '名前なし'}\n${c.savedAt}` : `${i + 1}：空き`;
    b.disabled = mode !== 'save' && c === null;
  });
  $('slotRow').hidden = false;
}
function doSave(n, old) {
  if (old && !window.confirm(`${slotName(n, old)}に上書きしますか？`)) return;
  const asked = window.prompt(`保存${n}の名前を付けてください（空欄でもOK、${NAME_MAX}文字まで）`, old && !old.broken ? old.name : '');
  if (asked === null) return;
  const t = new Date();
  const data = { v: 1, name: cleanName(asked), savedAt: `${t.getFullYear()}/${t.getMonth() + 1}/${t.getDate()} ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`, fields: form() };
  if (storage((st) => { st.setItem(slotKey(n), JSON.stringify(data)); return true; })) say(`${slotName(n, data)}に保存しました（この端末の中だけ）。`);
}
function doLoad(n, c) {
  if (c.broken) { say(`保存${n}は壊れていて読み込めませんでした。`); return; }
  if (!okToReplace(`今の入力を消して、${slotName(n, c)}を呼び出しますか？`)) return;
  fill(c.fields);
  say(run() ? `${slotName(n, c)}を呼び出しました。` : `${slotName(n, c)}を呼び出しました。足りない入力があるので、下の赤い案内を見て直してください。`);
}
function doClear(n, c) {
  if (!window.confirm(`${slotName(n, c)}を消しますか？（元に戻せません）`)) return;
  if (storage((st) => { st.removeItem(slotKey(n)); return true; })) say(`${slotName(n, c)}を消しました。`);
}
$('saveBtn').addEventListener('click', () => openSlots('save'));
$('loadBtn').addEventListener('click', () => openSlots('load'));
$('clearBtn').addEventListener('click', () => openSlots('clear'));
$('slotCancel').addEventListener('click', closeSlots);
$('slotRow').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-slot]');
  if (!b || !slotMode) return;
  const n = Number(b.dataset.slot), mode = slotMode, c = slotInfo(n);
  closeSlots();
  if (c === undefined || (c === null && mode !== 'save')) return;
  ({ save: doSave, load: doLoad, clear: doClear })[mode](n, c);
});
