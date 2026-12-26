import { buildCsv } from './engine/csv.js?v=202612261944';
import { defaultInputs, validate, runMonteCarlo, pensionParts, stageBreaks, STAGE_TYPES, isNonEmployee, bandAt, mixRows, yenText, defaultPeriods } from './engine/simulate.js?v=202612261944';
import { pensionGross } from './engine/pension.js?v=202612261944';
import { wageNet } from './engine/tax.js?v=202612261944';
import { parseNumber } from './engine/parse.js?v=202612261944';
import { cleanSaved, sameInput, FIELD_IDS, NEW_FIELDS, slotKey, NAME_MAX } from './engine/saved.js?v=202612261944';
import { SIMPLE_IDS, validateSimple, simpleToInputs, simpleToForm, formToSimple } from './engine/simple.js?v=202612261944';

const $ = (id) => document.getElementById(id);
const num = (id) => parseNumber($(id).value) ?? NaN;
const opt = (id) => parseNumber($(id).value);
const pct = (id) => num(id) / 100;

// 時期の行（最大5つ）
const NUM = ['①', '②', '③', '④', '⑤'];
// 表示だけ短くする（中の値 'アルバイト・副業' は保存データとの互換のため変えない）
const TYPE_LABEL = { '会社員': '会社員', 'アルバイト・副業': 'アルバイト', '自営業': '自営業', '無職': '無職' };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const m1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

// 横軸の年齢の文字。右端（100歳など）は中央ぞろいだとグラフの外にはみ出して切れるので、右ぞろいにする
function ageLabel(cx, cy, a, W) {
  const end = cx + 14 > W;
  return `<text x="${end ? W - 1 : cx}" y="${cy}" font-size="9" text-anchor="${end ? 'end' : 'middle'}" fill="#666">${a}歳</text>`;
}

// 1行＝1つの時期：働き方（と金額）・使う額・投資。最後の時期は100歳まで
function addStageRow(s = { type: '会社員', until: '', method: 'amount', living: '', rate: 0.04, invest: 0 }, before = null) {
  const type = el('select', { className: 'type' }, ...STAGE_TYPES.map((t) => el('option', { value: t, textContent: TYPE_LABEL[t] })));
  type.value = s.type;
  const del = el('button', { type: 'button', className: 'del', textContent: '×' });
  const method = el('select', { className: 'method' },
    el('option', { value: 'amount', textContent: '定額法' }),
    el('option', { value: 'rate', textContent: '定率法' }));
  method.value = s.method ?? 'amount';
  const pay = el('select', { className: 'pay' },
    el('option', { value: '1', textContent: '全額納付' }),
    el('option', { value: '0.5', textContent: '半額免除' }),
    el('option', { value: '0', textContent: '全額免除' }));
  pay.value = String(s.pay ?? 1);
  method.addEventListener('change', showNext);
  const aoiro = el('select', { className: 'aoiro' },
    el('option', { value: '0', textContent: 'なし' }),
    el('option', { value: '10', textContent: '10万円' }),
    el('option', { value: '65', textContent: '65万円' }),
    el('option', { value: '75', textContent: '75万円' }));
  aoiro.value = String(s.aoiro ?? 0);
  aoiro.addEventListener('change', showNext);
  const row = el('div', { className: 'stage' },
    el('div', { className: 'st-head' }, el('b'), type, del),
    el('div', { className: 'st-body' },
      el('span', { className: 'until-wrap' }, el('i', { className: 'until-label', textContent: '～何歳まで' }), el('input', { className: 'until', inputMode: 'numeric', value: s.until }), el('i', { textContent: '歳' })),
      el('span', { className: 'until-fixed' }, el('i', { className: 'until-label', textContent: '～何歳まで' }), el('b', { textContent: '100' }), el('i', { textContent: '歳' })),
      el('span', { className: 'amt-wrap' }, el('i', { className: 'amt-label', textContent: '年収（額面）' }), el('input', { className: 'amt', inputMode: 'decimal', value: s.gross ?? '' }), el('i', { textContent: '万円/年' })),
      el('span', { className: 'aoiro-wrap' }, el('i', {}, '青色申告の控除', el('small', { className: 'aside', textContent: '（複式簿記とe-Taxで65万円。75万円は2027年分から、電子帳簿などの条件つき）' })), aoiro),
      el('span', { className: 'method-wrap' }, el('i', {}, '取り崩し方', el('small', { className: 'aside', textContent: '（足りない分を資産から取り崩す）' })), method),
      el('span', { className: 'living-wrap' }, el('i', { textContent: '使う額' }), el('input', { className: 'living', inputMode: 'decimal', value: s.living ?? '' }), el('i', { textContent: '万円/月' })),
      el('span', { className: 'pay-wrap' }, el('i', {}, '国民年金の納付', el('small', { className: 'aside', textContent: '（60歳まで。免除すると年金が減る。定額法は保険料を「使う額」に含める）' })), pay),
      el('span', { className: 'ins-wrap' }, el('i', {}, '国保などの保険料', el('small', { className: 'aside', textContent: '（空欄なら目安を自動で入れます）' })), el('input', { className: 'ins', inputMode: 'decimal', value: s.ins ?? '' }), el('i', { textContent: '万円/月' })),
      el('span', { className: 'rate-wrap' }, el('i', { textContent: '取り崩し率' }), el('input', { className: 'rate', inputMode: 'decimal', value: s.rate != null ? Math.round(s.rate * 10000) / 100 : 4 }), el('i', { textContent: '%/年' })),
      el('span', {}, el('i', { textContent: '投資' }), el('input', { className: 'invest', inputMode: 'decimal', value: s.invest ?? '' }), el('i', { textContent: '万円/月' }))),
    el('p', { className: 'st-until-note warn', hidden: true }),
    el('p', { className: 'st-take' }),
    el('p', { className: 'st-flow' }),
    el('p', { className: 'st-next' }));
  type.addEventListener('change', () => {
    row.querySelector('.amt').value = ''; // 働き方が変わると年収も変わるので、入れ直してもらう
    showNext();
  });
  del.addEventListener('click', () => { row.remove(); renumber(); });
  $('stages').insertBefore(row, before);
  renumber();
}

// 「＋ 時期を足す」：最後の時期（～100歳）の前に入れる。使う額は1つ前の時期を引き継ぐ
function insertPeriod() {
  const rows = [...$('stages').children];
  const last = rows[rows.length - 1];
  const prev = rows.length > 1 ? rows[rows.length - 2] : last;
  const living = prev ? prev.querySelector('.living').value : '';
  const m = prev ? prev.querySelector('.method').value : 'amount';
  const rate = prev ? (parseNumber(prev.querySelector('.rate').value) ?? 4) / 100 : 0.04;
  addStageRow({ type: '会社員', until: '', method: m, living, rate, invest: 0 }, rows.length > 1 ? last : null);
  // 戻り値：次に「～何歳まで」を入れてもらう行（1行だけだったときは、元の行が100歳までではなくなる）
  return rows.length > 1 ? last.previousElementSibling : $('stages').firstElementChild;
}

function renumber() {
  const rows = [...$('stages').children];
  rows.forEach((r, k) => {
    const isLast = k === rows.length - 1;
    r.querySelector('b').textContent = NUM[k];
    r.querySelector('.until-wrap').hidden = isLast;
    r.querySelector('.until-fixed').hidden = !isLast;
    r.querySelector('.type').setAttribute('aria-label', `${NUM[k]}の働き方`);
    r.querySelector('.until').setAttribute('aria-label', `${NUM[k]}は何歳まで`);
    r.querySelector('.amt').setAttribute('aria-label', `${NUM[k]}の金額`);
    r.querySelector('.living').setAttribute('aria-label', `${NUM[k]}の使う額（万円/月）`);
    r.querySelector('.method').setAttribute('aria-label', `${NUM[k]}の取り崩し方`);
    r.querySelector('.rate').setAttribute('aria-label', `${NUM[k]}の取り崩し率（%/年）`);
    r.querySelector('.pay').setAttribute('aria-label', `${NUM[k]}の国民年金の納付`);
    r.querySelector('.ins').setAttribute('aria-label', `${NUM[k]}の国民健康保険料など（万円/月）`);
    r.querySelector('.aoiro').setAttribute('aria-label', `${NUM[k]}の青色申告の控除`);
    r.querySelector('.invest').setAttribute('aria-label', `${NUM[k]}の投資（万円/月）`);
    r.querySelector('.del').setAttribute('aria-label', `${NUM[k]}を消す`);
    r.querySelector('.del').disabled = rows.length <= 1;
  });
  $('addStage').disabled = rows.length >= 5;
  showNext();
}

// 各時期の下に、手取りの目安・余り/不足・「→ 60歳から②」を出す
// 手取りの目安に入れるiDeCo自己負担（万円/年）。掛金を払う年齢の間だけ
function idecoNow(type, age) {
  const self = parseNumber($('dcSelf').value) ?? 0;
  const until = parseNumber($('dcPayUntil').value);
  const start = parseNumber($('dcStart').value) ?? 65;
  const paying = Number.isFinite(until) ? age <= until : type === '会社員';
  return paying && age < start ? self * 12 : 0;
}

function showNext() {
  queueMicrotask(markEmpty);
  const rows = [...$('stages').children];
  let from = parseNumber($('age').value);
  rows.forEach((r, k) => {
    const isLast = k === rows.length - 1;
    const type = r.querySelector('.type').value;
    const u = isLast ? 100 : parseNumber(r.querySelector('.until').value);
    const a = parseNumber(r.querySelector('.amt').value);
    const age = Number.isInteger(from) ? from : 40;
    let take = '', takeMonthly = null;
    // その時期の始まりの年齢（直前の時期の終わりの次の年齢）を前に付ける
    for (const l of r.querySelectorAll('.until-label')) l.textContent = `${Number.isInteger(from) ? from : '〇'}歳～何歳まで`;
    r.querySelector('.amt-wrap').hidden = type === '無職';
    r.querySelector('.amt-label').textContent = type === '自営業' ? '売上 − 経費' : '年収（額面）';
    r.querySelector('.aoiro-wrap').hidden = type !== '自営業';
    if (type === '無職') { take = '→ 収入なし（前の年の住民税は別に引きます）'; takeMonthly = 0; }
    else if (Number.isFinite(a) && a >= 0) {
      const now = parseNumber($('age').value);
      const year = new Date().getFullYear() + (Number.isInteger(now) ? Math.max(0, age - now) : 0); // その時期が始まる年の基礎控除を使う
      const x = wageNet(a, age, type, idecoNow(type, age), year, Number(r.querySelector('.aoiro').value));
      takeMonthly = (x.takeHome - x.residentTax) / 12;
      take = `→ 手取り 約${m1(takeMonthly)}万円/月（${type === '自営業' ? '税金を引いた目安。国民年金・国保は引いていません' : '税金・社会保険料を引いた目安'}）`;
    }
    r.querySelector('.st-take').textContent = take;
    // 手取り − 使う額 − 投資 ＝ 余り（預金扱い）／不足（資産から取り崩し）
    const byRate = r.querySelector('.method').value === 'rate';
    r.querySelector('.method-wrap .aside').textContent = byRate
      ? '（資産の○%を目標に、足りない分だけ取り崩す）'
      : '（足りない分を資産から取り崩す）';
    r.querySelector('.living-wrap').hidden = byRate;
    r.querySelector('.rate-wrap').hidden = !byRate;
    r.querySelector('.pay-wrap').hidden = !isNonEmployee({ type });
    r.querySelector('.ins-wrap').hidden = !(byRate && isNonEmployee({ type }));
    const living = parseNumber(r.querySelector('.living').value);
    const inv = parseNumber(r.querySelector('.invest').value) ?? 0;
    const rate = parseNumber(r.querySelector('.rate').value);
    let flow = '';
    if (byRate) {
      flow = Number.isFinite(rate)
        ? `→ 資産の${rate}%（税引き後）を毎年の目標にし、手取り${takeMonthly > 0 ? ` ${m1(takeMonthly)}万円/月` : ''}と年金で足りない分だけ取り崩します。資産は尽きません${inv > 0 ? `。投資 ${m1(inv)}万円/月は目標を上回る分から` : ''}`
        : '';
    } else if (takeMonthly != null && Number.isFinite(living) && Number.isFinite(inv)) {
      // 投資は手取りの余り（手取り−使う額）から出す。余りが投資より少なければ、余りの分だけ投資する
      const extra = takeMonthly - living;
      const head = `手取り ${m1(takeMonthly)} − 使う額 ${m1(living)} − 投資 ${m1(inv)} ＝ `;
      flow = extra <= -0.05
        ? `手取り ${m1(takeMonthly)} − 使う額 ${m1(living)} ＝ 不足 約${m1(-extra)}万円/月 → 資産から取り崩し${inv > 0 ? '。投資はしません' : ''}（年金をもらう年はその分減る）`
        : extra - inv <= -0.05
          ? `${head}投資の不足 約${m1(inv - extra)}万円/月 → 投資は余りの 約${m1(Math.max(0, extra))}万円/月 だけにします`
          : extra - inv >= 0.05
            ? `${head}余り 約${m1(extra - inv)}万円/月（計算に入れません。投資するなら「投資」へ）`
            : `${head}0（ちょうど）`;
    }
    const fl = r.querySelector('.st-flow');
    fl.textContent = flow;
    fl.className = `st-flow ${flow.includes('不足') ? 'short' : ''}`;
    r.querySelector('.st-next').textContent = !isLast && Number.isInteger(u) && u < 100 ? `→ ${u + 1}歳から${NUM[k + 1]}` : '';
    from = Number.isInteger(u) ? u + 1 : from;
  });
}

const readStages = () => {
  const rows = [...$('stages').children];
  return rows.map((r, k) => {
    const type = r.querySelector('.type').value;
    const until = k === rows.length - 1 ? 100 : parseNumber(r.querySelector('.until').value) ?? NaN;
    const invest = parseNumber(r.querySelector('.invest').value) ?? 0; // 空欄は投資なし
    const method = r.querySelector('.method').value;
    const s = method === 'rate'
      ? { type, until, method, rate: (parseNumber(r.querySelector('.rate').value) ?? NaN) / 100, ins: parseNumber(r.querySelector('.ins').value) ?? undefined, invest }
      : { type, until, method, living: parseNumber(r.querySelector('.living').value) ?? NaN, invest };
    s.pay = Number(r.querySelector('.pay').value);
    if (type !== '無職') s.gross = parseNumber(r.querySelector('.amt').value) ?? NaN;
    if (type === '自営業') s.aoiro = Number(r.querySelector('.aoiro').value);
    return s;
  });
};

// ── 入力値の保存・呼び出し（この端末のブラウザの中だけ。押したときだけ保存） ──
const STAGE_INPUTS = { until: '.until', amt: '.amt', living: '.living', rate: '.rate', ins: '.ins', invest: '.invest', pay: '.pay', aoiro: '.aoiro' };

function collectForm() {
  const fields = {};
  for (const id of FIELD_IDS) fields[id] = $(id).value;
  const stages = [...$('stages').children].map((r) => {
    const s = { type: r.querySelector('.type').value, method: r.querySelector('.method').value };
    for (const [k, sel] of Object.entries(STAGE_INPUTS)) s[k] = r.querySelector(sel).value;
    return s;
  });
  const t = new Date();
  const savedAt = `${t.getMonth() + 1}/${t.getDate()} ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
  return { v: 1, savedAt, fields, stages };
}

function applyForm(c) {
  const d = defaultFieldValues();
  for (const id of NEW_FIELDS) if (!(id in c.fields)) $(id).value = d[id] ?? ''; // 古い保存データには無い欄
  for (const [id, v] of Object.entries(c.fields)) $(id).value = v;
  $('stages').replaceChildren();
  for (const s of c.stages) {
    addStageRow({ type: s.type, until: s.until, method: s.method });
    const r = $('stages').lastElementChild;
    for (const [k, sel] of Object.entries(STAGE_INPUTS)) r.querySelector(sel).value = s[k];
    if (!['1', '0.5', '0'].includes(r.querySelector('.pay').value)) r.querySelector('.pay').value = '1'; // 古い保存データには無い
    if (r.querySelector('.aoiro').selectedIndex < 0) r.querySelector('.aoiro').value = '0'; // 同上
  }
  renumber();
  updateEstimate(); updateMix(); openFilled();
  $('result').hidden = true; $('errors').hidden = true;
}

const say = (t) => { $('saveMsg').textContent = t; };
function storage(fn) {
  try { return fn(window.localStorage); } catch { say('この端末（ブラウザ）では保存できません（プライベートモードなど）。'); return undefined; }
}

let initialForm = null; // 開いた直後（初期値）の入力。初期値のまま保存しようとしたら確認する
// 保存は3つまで。「保存する／呼び出す／保存を消す」を押すと、1～3のどれかを選ぶ欄が出る
let slotMode = null;
function slotInfo(n) {
  const raw = storage((st) => st.getItem(slotKey(n)));
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  try { return cleanSaved(JSON.parse(raw)) ?? { savedAt: '', broken: true }; } catch { return { savedAt: '', broken: true }; }
}
function closeSlots() { slotMode = null; $('slotRow').hidden = true; }
function openSlots(mode) {
  const infos = [1, 2, 3].map(slotInfo);
  if (infos.includes(undefined)) return;
  slotMode = mode;
  $('slotTitle').textContent = { save: 'どこに保存しますか？', load: 'どれを呼び出しますか？', clear: 'どれを消しますか？' }[mode];
  $('slotRow').querySelectorAll('button[data-slot]').forEach((b, i) => {
    const info = infos[i];
    b.textContent = info ? (info.broken ? `${i + 1}：読み込めない` : `${i + 1}：${info.name || '名前なし'}\n${info.savedAt}`) : `${i + 1}：空き`;
    b.disabled = mode !== 'save' && info === null;
  });
  $('slotRow').hidden = false;
}
$('saveBtn').addEventListener('click', () => openSlots('save'));
$('loadBtn').addEventListener('click', () => openSlots('load'));
$('clearBtn').addEventListener('click', () => openSlots('clear'));
$('slotCancel').addEventListener('click', closeSlots);

function doSave(n) {
  const data = collectForm();
  if (initialForm && sameInput(data, initialForm) && !window.confirm('初期値が入力されていますが、保存しますか？（操作ミス防止の警告）')) return;
  const old = slotInfo(n);
  if (old === undefined) return;
  if (old && !window.confirm(`保存${n}（${old.name || '名前なし'}　${old.savedAt}）に上書きしますか？`)) return;
  const asked = window.prompt(`保存${n}の名前を付けてください（空欄でもOK、${NAME_MAX}文字まで）`, old?.name ?? '');
  if (asked === null) return;
  data.name = asked.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, NAME_MAX);
  const ok = storage((st) => { st.setItem(slotKey(n), JSON.stringify(data)); return true; });
  if (ok) say(`保存${n}${data.name ? `「${data.name}」` : ''}に ${data.savedAt} に保存しました（この端末の中だけ）。`);
}
function doLoad(n) {
  const c = slotInfo(n);
  if (c === undefined) return;
  if (c === null) { say(`保存${n}は空きです。`); return; }
  if (c.broken) { say(`保存${n}を読み込めませんでした（壊れているか、古い形式です）。`); return; }
  applyForm(c);
  closeAll();
  markEmpty(); // 空欄の印を付けてから計算する（空欄があれば、その枠が開く）
  // 呼び出したら、そのまま計算して結果を出す（「結果を見る」を押さなくてよい）。画面はスクロールしない
  const shown = run(false);
  const head = `保存${n}${c.name ? `「${c.name}」` : ''}（${c.savedAt || '以前の保存'}）を呼び出しました。`;
  say(shown ? `${head}結果を表示しています。` : `${head}入力に足りないところがあるので、直して「結果を見る」を押してください。`);
}
function doClear(n) {
  const c = slotInfo(n);
  if (c === undefined) return;
  if (c === null) { say(`保存${n}は空きです。`); return; }
  if (!window.confirm(`本当に保存${n}${c.name ? `「${c.name}」` : ''}を消しても良いですか？`)) return;
  storage((st) => st.removeItem(slotKey(n)));
  say(`保存${n}${c.name ? `「${c.name}」` : ''}を消しました。`);
}
$('slotRow').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-slot]');
  if (!b || !slotMode) return;
  const n = Number(b.dataset.slot), mode = slotMode;
  closeSlots();
  ({ save: doSave, load: doLoad, clear: doClear })[mode](n);
});

// ── 未入力の欄に色を付ける（必須の欄だけ。空欄でよい欄は付けない） ──
const OPTIONAL = new Set(['dcPayUntil', 'dcSelf', 'cash', 'bondAmt', 'gold', 'crypto', 'ins1Age', 'ins1Amt', 'ins2Age', 'ins2Amt', 'ins3Age', 'ins3Amt']);
function markEmpty() {
  const check = (el, optional) => {
    const hidden = el.closest('[hidden]') != null;
    el.classList.toggle('empty', !hidden && !optional && el.value.trim() === '');
  };
  for (const id of FIELD_IDS) { const el = $(id); if (el.tagName === 'INPUT') check(el, OPTIONAL.has(id)); }
  for (const r of $('stages').children) {
    for (const [k, sel] of Object.entries(STAGE_INPUTS)) check(r.querySelector(sel), k === 'ins' || k === 'invest');
  }
  for (const id of SIMPLE_IDS) check($(id), id === 'sAssets' || id === 'sInvest');
}

function fillDefaults() {
  const d = defaultInputs();
  const set = (id, v) => { $(id).value = v ?? ''; };
  set('age', d.currentAge); set('assets', d.assets);
  defaultPeriods().forEach((s) => addStageRow(s)); set('bondStart', d.bondStartAge);
  set('income', d.pension.avgIncome); set('years', d.pension.years); set('penStart', d.pension.startAge);
  const pc = (v) => Math.round(v * 10000) / 100; // 0.07 → 7（小数の誤差を出さない）
  set('stock', pc(d.market.stock).toFixed(1)); set('bondShare', pc(d.market.bondShare)); set('infl', pc(d.market.inflation));
  set('dcBal', d.dc.balance); set('dcMonthly', d.dc.monthly); set('dcYears', d.dc.years); set('dcStart', d.dc.startAge); set('dcSelf', d.dc.self); set('dcYield', Math.round(d.dc.yield * 10000) / 100);
  set('sevAmount', d.severance.amount); set('sevYears', d.severance.years);
  for (const [id, v] of Object.entries(defaultFieldValues())) set(id, v);
}

// 株以外の資産の欄の初期値（空欄＝0。利回りは%）
function defaultFieldValues() {
  const m = defaultInputs().market, pc = (v) => Math.round(v * 10000) / 100;
  return { cash: '', bondAmt: '', gold: '', crypto: '', bondYield: pc(m.bond), goldYield: pc(m.gold), cryptoYield: pc(m.crypto),
    ins1Age: '', ins1Amt: '', ins2Age: '', ins2Amt: '', ins3Age: '', ins3Amt: '' };
}

// 保険の行：年齢か金額のどちらかが入っている行だけ使う（片方だけなら入力チェックで知らせる）
function readInsurance() {
  const rows = [];
  for (const n of [1, 2, 3]) {
    const a = opt(`ins${n}Age`), v = opt(`ins${n}Amt`);
    if (a == null && v == null) continue;
    rows.push({ age: a ?? NaN, amount: v ?? NaN });
  }
  return rows;
}

// タップで開く枠：金額が入っている枠は開いておく（呼び出した保存に値があるときに見えるように）
const FOLD_AMOUNTS = ['cash', 'bondAmt', 'gold', 'crypto', 'ins1Age', 'ins1Amt', 'ins2Age', 'ins2Amt', 'ins3Age', 'ins3Amt', 'dcBal', 'dcMonthly'];
// 呼び出したときは、入力の大項目を全部閉じる（下までスクロールしなくて済むように）。
// 呼び出しのお知らせが見えるよう「入力値の保存・呼び出し」だけは開いたまま
function closeAll() {
  $('form').querySelectorAll('details.fold').forEach((d) => { if (d.id !== 'saveCard') d.open = false; });
}
function openFilled() {
  for (const id of FOLD_AMOUNTS) {
    const d = $(id).closest('details.fold');
    if (d && (opt(id) ?? 0) > 0) d.open = true;
  }
}

// 割合の表示：株・債券・ゴールド・暗号資産（現金は別）
function updateMix() {
  const v = { 株: opt('assets') ?? 0, 債券: opt('bondAmt') ?? 0, ゴールド: opt('gold') ?? 0, 暗号資産: opt('crypto') ?? 0 };
  const sum = Object.values(v).reduce((a, b) => a + (b > 0 ? b : 0), 0);
  $('mix').textContent = sum > 0
    ? `割合（現金を除く）：${Object.entries(v).filter(([, x]) => x > 0).map(([k, x]) => `${k} ${Math.round((x / sum) * 100)}%`).join('・')}`
    : '';
}

function readForm() {
  const D = defaultInputs(); // 画面にない固定値（年金の目減り）
  const assets = num('assets');
  return {
    startYear: new Date().getFullYear(), taxByYear: true,
    currentAge: num('age'), assets, basis: Number.isFinite(assets) ? assets : 0,
    stages: readStages(), invest: [], bondStartAge: num('bondStart'),
    pension: { avgIncome: num('income'), years: num('years'), direct65: null, startAge: num('penStart'), slide: D.pension.slide },
    dc: { balance: num('dcBal'), monthly: num('dcMonthly'), years: num('dcYears'), startAge: num('dcStart'), payUntil: opt('dcPayUntil'), yield: pct('dcYield'), self: opt('dcSelf') ?? 0 },
    severance: { amount: num('sevAmount'), years: num('sevYears') },
    market: { stock: pct('stock'), bondShare: pct('bondShare'), bond: pct('bondYield'), inflation: pct('infl'), gold: pct('goldYield'), crypto: pct('cryptoYield') },
    holdings: { cash: opt('cash') ?? 0, bond: opt('bondAmt') ?? 0, gold: opt('gold') ?? 0, crypto: opt('crypto') ?? 0 },
    insurance: readInsurance(),
  };
}

const man = (v) => (v >= 10000 ? `${(v / 10000).toFixed(1)}億` : `${Math.round(v).toLocaleString('ja-JP')}万`);

function updateEstimate() {
  const i = readForm();
  const ok = Number.isFinite(i.pension.startAge) && i.pension.startAge >= 60 && i.pension.startAge <= 75
    && Number.isFinite(i.pension.avgIncome) && Number.isFinite(i.pension.years);
  if (!ok) { $('estimate').textContent = ''; return; }
  const p = pensionParts(i);
  const g = pensionGross(i.pension.startAge, { ...p, startAge: i.pension.startAge, birthYear: 0, slide: 'なし' });
  $('estimate').textContent = `→ 見込み 月${(g / 12).toFixed(1)}万円（${i.pension.startAge}歳から・税と保険料の前・目減り前）`;
}

const KINDS = [['up', '増えていく', '増える'], ['down', '減るが100歳まで持つ', '減る'], ['depleted', '途中で尽きる', '尽きる']];

function drawChart(bands, breaks) {
  const svg = $('chart');
  const W = 340, H = 230, L = 46, R = 8, T = 10, B = 24;
  const ages = bands.ages, a0 = ages[0], a1 = ages[ages.length - 1];
  // 帯の上側は大きく伸びるので、真ん中の線が読めるよう縦軸を真ん中の線の約2.5倍までにする
  const yMax = Math.max(1, Math.min(Math.max(...bands.p90), Math.max(...bands.p50) * 2.5)) * 1.05;
  const x = (a) => L + ((a - a0) / Math.max(1, a1 - a0)) * (W - L - R);
  const y = (v) => T + (1 - v / yMax) * (H - T - B);
  const line = (arr) => arr.map((v, i) => `${x(ages[i]).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = (hi, lo) => `${line(hi)} ${lo.map((v, i) => `${x(ages[i]).toFixed(1)},${y(v).toFixed(1)}`).reverse().join(' ')}`;
  const band = area(bands.p90, bands.p10);
  const band2 = area(bands.p75, bands.p25); // 半分（5割）が収まる範囲
  let s = '';
  const raw = yMax / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  for (let v = 0; v <= yMax; v += step) {
    s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#e3e3e3"/>`;
    s += `<text x="${L - 4}" y="${y(v) + 3}" font-size="9" text-anchor="end" fill="#666">${man(v)}</text>`;
  }
  for (let a = Math.ceil(a0 / 10) * 10; a <= a1; a += 10) {
    s += ageLabel(x(a), H - 8, a, W);
  }
  s += `<defs><clipPath id="plot"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></clipPath></defs>`;
  s += `<polygon points="${band}" fill="#3a6fb0" opacity=".2" clip-path="url(#plot)"/>`;
  s += `<polygon points="${band2}" fill="#3a6fb0" opacity=".25" clip-path="url(#plot)"/>`;
  s += `<polyline points="${line(bands.p50)}" fill="none" stroke="#3a6fb0" stroke-width="2.5"/>`;
  for (const b of breaks) if (b >= a0 && b <= a1) s += `<line x1="${x(b)}" x2="${x(b)}" y1="${T}" y2="${H - B}" stroke="#888" stroke-dasharray="3 3"/>`;
  svg.innerHTML = s;
  drawMix(bands, x);
  chart = { bands, x, y, a0, a1, L, R, T, B, W, H };
  $('chartTip').hidden = true;
  $('tipHead').hidden = true;
  if (tipAge != null) showTipAt(tipAge);
}

// 毎月使えるお金の内訳（中央値の場合・万円/月）を、資産のグラフの下に低い積み上げ棒で出す。年齢の位置は上のグラフとそろえる
const MIX = [ // [キー, 凡例の名前, 色, グラフ上の短い名前]
  ['income', '給料', '#b4b4b4', '給料'],
  ['pension', '公的年金', '#b9dca4', '年金受給'],
  ['cash', '現金から取り崩し', '#e8cfa0', '現金'],
  ['lump', '退職金・DC一時金の運用分から取り崩し', '#ffe08a', '一時金'],
  ['own', '自分の資産から取り崩し', '#9bb7dc', '資産取崩'],
];
function drawMix(bands, x) {
  const svg = $('spendMix');
  const rows = mixRows(bands);
  const W = 340, H = 96, T = 6, B = 16, L = 46;
  const sum = (r) => MIX.reduce((t, [k]) => t + r[k], 0);
  const top = Math.max(1, ...rows.map(sum));
  const raw = top / 2, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((v) => v >= raw);
  const yMax = Math.max(top, step) * 1.05;
  const y = (v) => T + (1 - v / yMax) * (H - T - B);
  const bw = rows.length > 1 ? (x(rows[1].age) - x(rows[0].age)) * 0.8 : 6;
  let s = '';
  for (let v = 0; v <= yMax; v += step) {
    s += `<line x1="${L}" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}" stroke="#e3e3e3"/>`;
    s += `<text x="${L - 4}" y="${y(v) + 3}" font-size="9" text-anchor="end" fill="#666">${v}万</text>`;
  }
  for (const r of rows) {
    let base = 0;
    for (const [k, , color] of MIX) {
      if (r[k] <= 0) continue;
      s += `<rect x="${(x(r.age) - bw / 2).toFixed(1)}" y="${y(base + r[k]).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(base) - y(base + r[k])).toFixed(1)}" fill="${color}"/>`;
      base += r[k];
    }
  }
  const a0 = rows[0]?.age ?? 0, a1 = rows[rows.length - 1]?.age ?? 0;
  for (let a = Math.ceil(a0 / 10) * 10; a <= a1; a += 10) s += ageLabel(x(a), H - 4, a, W);
  s += '<g id="spendMixCursor"></g>';
  svg.innerHTML = s;
  // 凡例は、出てくる項目だけ
  $('spendMixKey').innerHTML = MIX.filter(([k]) => rows.some((r) => r[k] > 0.05)).map(([k, name]) => `<li><i class="mix-${k}"></i>${name}</li>`).join('');
  mixChart = { H, T, B, W, rows, y, bw };
}
let mixChart = null;
// 資産のグラフ：タップした年齢の5つの点（上位10％・上位25％・中央値・下位25％・下位10％）の横に、資産の金額を直接書く。
// 重ならないように縦に10px以上あけ、グラフの上下からはみ出さないようにする
function medLabel(p, x, y, T, B, H) {
  const W = 340, cx = x(p.age), right = cx < W - 110; // 右端に近いときは線の左に書く
  const items = [['上位10％', p.p90], ['上位25％', p.p75], ['中央値', p.p50], ['下位25％', p.p25], ['下位10％', p.p10]]
    .map(([name, v]) => ({ text: `${name} ${yenText(v)}`, cy: y(v) + 3, bold: name === '中央値' }));
  items[0].cy = Math.max(items[0].cy, T + 8);
  for (let k = 1; k < items.length; k++) items[k].cy = Math.max(items[k].cy, items[k - 1].cy + 10);
  const over = Math.max(0, items[items.length - 1].cy - (H - B - 2));
  const tx = right ? cx + 6 : cx - 6;
  // タップした年齢を「中央値」の左に書く。ふつうは線の左（中央値の金額と同じ高さ）。
  // 右端に近く金額を線の左に書くときは、グラフからはみ出さないよう「中央値」の文字の前に付ける
  if (!right) items[2].text = `${p.age}歳 ${items[2].text}`;
  const ageTag = right ? `<text x="${cx - 6}" y="${(items[2].cy - over).toFixed(1)}" font-size="9.5" text-anchor="end" fill="#1f4f8a" font-weight="bold" stroke="#fff" stroke-width="3" paint-order="stroke">${p.age}歳</text>` : '';
  return ageTag + items.map((it) => `<text x="${tx}" y="${(it.cy - over).toFixed(1)}" font-size="${it.bold ? 9.5 : 8.5}" text-anchor="${right ? 'start' : 'end'}" fill="#1f4f8a"${it.bold ? ' font-weight="bold"' : ''} stroke="#fff" stroke-width="3" paint-order="stroke">${it.text}</text>`).join('');
}
// タップした年齢の棒の横に、項目ごとの金額（万円/月）を直接書く。重ならないように縦にずらす
function mixLabels(age, x) {
  const { H, T, B, W, rows, y, bw } = mixChart;
  const r = rows.find((q) => q.age === age);
  const cx = x(age);
  let s = `<line x1="${cx}" x2="${cx}" y1="${T}" y2="${H - B}" stroke="#1f4f8a" stroke-width="1"/>`;
  if (!r) return s;
  const right = cx < W - 90; // 右端に近いときは棒の左に書く
  const tx = right ? cx + bw / 2 + 3 : cx - bw / 2 - 3;
  const items = [];
  let base = 0, total = 0;
  for (const [k, , , short] of MIX) {
    if (r[k] > 0.05) items.push({ text: `${short} ${m1(r[k])}`, cy: y(base + r[k] / 2) + 3 });
    base += r[k]; total += r[k];
  }
  items.push({ text: `計 ${m1(total)}万円`, cy: y(total) - 2, bold: true });
  // 下から順に、9px 以上あける。上にはみ出すときは、上からそろえ直す
  for (let k = 1; k < items.length; k++) items[k].cy = Math.min(items[k].cy, items[k - 1].cy - 9);
  const shift = Math.max(0, T + 8 - items[items.length - 1].cy);
  for (const it of items) it.cy += shift;
  for (const it of items) {
    s += `<text x="${tx}" y="${it.cy.toFixed(1)}" font-size="8.5" text-anchor="${right ? 'start' : 'end'}" fill="#1f4f8a"${it.bold ? ' font-weight="bold"' : ''} stroke="#fff" stroke-width="2.5" paint-order="stroke">${it.text}</text>`;
  }
  return s;
}

// グラフをタップ（マウスなら乗せる）と、その年齢の上位10％・中央値・下位10％を出す（上位10％・下位10％は帯の縁）
let chart = null;
let tipAge = null; // 今出している年齢（株の利回りを切り替えても、同じ年齢の表示を出し続ける）
function showTip(e) {
  if (!chart) return;
  const { a0, a1, L, R, W } = chart;
  const rect = e.currentTarget.getBoundingClientRect(); // 上の資産のグラフと下の内訳のグラフは、横軸の位置が同じ
  const vx = ((e.clientX - rect.left) / rect.width) * W;
  showTipAt(a0 + ((vx - L) / (W - L - R)) * Math.max(1, a1 - a0));
}
function showTipAt(age) {
  if (!chart) return;
  const { bands, x, y, T, B, H } = chart;
  const svg = $('chart');
  const p = bandAt(bands, age);
  tipAge = p.age;
  const dot = (v, r) => (y(v) >= T ? `<circle cx="${x(p.age)}" cy="${y(v)}" r="${r}" fill="#1f4f8a"/>` : '');
  let g = svg.querySelector('#cursor');
  if (!g) { svg.insertAdjacentHTML('beforeend', '<g id="cursor"></g>'); g = svg.querySelector('#cursor'); }
  g.innerHTML = `<line x1="${x(p.age)}" x2="${x(p.age)}" y1="${T}" y2="${H - B}" stroke="#1f4f8a" stroke-width="1"/>`
    + dot(p.p90, 2.5) + dot(p.p75, 2.5) + dot(p.p50, 3.5) + dot(p.p25, 2.5) + dot(p.p10, 2.5)
    + medLabel(p, x, y, T, B, H);
  const mc = $('spendMixCursor');
  if (mc && mixChart) mc.innerHTML = mixLabels(p.age, x);
  const tip = $('chartTip');
  tip.replaceChildren();
  // 行の名前（中央値は青の太字）
  const ROWS = [['上位10％', 'p90'], ['上位25％', 'p75'], ['中央値', 'p50'], ['下位25％', 'p25'], ['下位10％', 'p10']];
  const nameCell = (name) => el('span', { textContent: name, className: name === '中央値' ? 'med' : '' });
  const valClass = (name) => (name === '中央値' ? 'v med' : 'v'); // 中央値は金額も青の太字
  // 資産の金額はグラフに直接書くので、ここには毎月使えるお金（上位10％～下位10％）だけを出す。中央値の場合の内訳は、下の棒グラフに直接出す
  const i = p.age - bands.ages[0];
  if (bands.spend) {
    const sp = bands.spend;
    const yen = (v, minus) => (v == null ? '―' : `${minus && v > 0.05 ? '−' : ''}${m1(v)}万円`);
    const line = (name, v) => tip.append(nameCell(name), el('span', { textContent: '：' }), el('span', { className: valClass(name), textContent: v }));
    $('tipTitle').textContent = `${p.age}歳の毎月使えるお金`; // 見出しは枠の外（右の「株の利回りの変更」と同じ形）
    for (const [name, q] of ROWS) line(name, yen(sp[q][i]));
  }
  tip.hidden = false;
  $('tipHead').hidden = false;
}
for (const id of ['chart', 'spendMix']) {
  $(id).addEventListener('pointerdown', showTip);
  $(id).addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) showTip(e); });
}

function render(res, inputs) {
  const bar = $('bar');
  bar.replaceChildren();
  for (const [k, , short] of KINDS) {
    const p = res.share[k];
    if (p <= 0) continue;
    const d = document.createElement('div');
    d.className = k;
    d.style.width = `${(p * 100).toFixed(1)}%`; // CSSOM で設定（CSP の制限を受けない）
    d.textContent = p >= 0.1 ? short : '';
    bar.append(d);
  }
  $('legend').innerHTML = KINDS.map(([k, name]) => `<li><span><i class="${k}"></i>${name}</span><b>${Math.round(res.share[k] * 100)}%</b></li>`).join('');
  // 下位10％でも100歳まで持つときは、何も出さない
  $('worst').hidden = res.depleteP10 == null;
  $('worst').textContent = res.depleteP10 == null ? '' : `下位10％の場合、${res.depleteP10}歳で尽きます。`;
  const ad = res.afterDeplete;
  $('afterPension').hidden = ad == null;
  if (ad) {
    $('afterPension').textContent = `尽きても年金は一生続きます：${ad.age}歳で 月 約${ad.monthly.toFixed(1)}万円（手取り・今の物価）。`;
  }
  drawChart(res.bands, stageBreaks(inputs));
  $('result').hidden = false;
  $('result').open = true; // 閉じていても、結果を出したら開く
}

// 株の利回りだけを変えた場合（入力値の −2%・−1%・入力値・+1%・+2%）。同じ乱数で比べる。タップすると画面全体がその利回りの結果に切り替わる
let sensItems = [];
let sensToken = 0;
function renderSens(inputs, baseRes) {
  const base = inputs.market.stock;
  const token = ++sensToken;
  sensItems = [-0.02, -0.01, 0, 0.01, 0.02].map((d) => {
    const stock = Math.round((base + d) * 10000) / 10000;
    if (stock < 0) return null;
    const inp = d === 0 ? inputs : { ...inputs, market: { ...inputs.market, stock } };
    return { d, stock, inp, res: d === 0 ? baseRes : null };
  }).filter(Boolean);
  // ボタンは先に出し、他の利回りの計算は結果の表示のあとに1つずつ行う（先に全部計算すると、スマホで結果が出るまで待たされる）
  $('sens').innerHTML = sensItems.map((it, i) => {
    const v = `株${+(it.stock * 100).toFixed(2)}%`;
    return `<li data-i="${i}" class="${it.d === 0 ? 'sel' : 'wait'}">${v}${it.d === 0 ? '<small>（入力値）</small>' : ''}</li>`;
  }).join('');
  const done = (it, i, res) => {
    if (token !== sensToken) return;
    it.res = res;
    $('sens').children[i]?.classList.remove('wait');
  };
  const pending = sensItems.map((it, i) => [it, i]).filter(([it]) => !it.res);
  // 別のところ（Web Worker）で計算して、画面が固まらないようにする。使えない環境では、少しずつ画面で計算する
  let worker = null;
  try { worker = new Worker(new URL(`./engine/worker.js${new URL(import.meta.url).search}`, import.meta.url), { type: 'module' }); } catch { worker = null; }
  const fallback = () => pending.forEach(([it, i], k) => { if (!it.res) setTimeout(() => done(it, i, runMonteCarlo(it.inp)), 60 * (k + 1)); });
  if (!worker) { fallback(); return; }
  worker.onmessage = (e) => {
    const [it, i] = pending[e.data.id];
    done(it, i, e.data.res);
    if (pending.every(([x]) => x.res) || token !== sensToken) worker.terminate();
  };
  worker.onerror = () => { worker.terminate(); fallback(); };
  pending.forEach(([it], k) => worker.postMessage({ id: k, inputs: it.inp }));
}
$('sens').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  const it = sensItems[Number(li.dataset.i)];
  if (!it || !it.res) return;
  for (const x of $('sens').children) x.classList.toggle('sel', x === li);
  lastRun = { res: it.res, inputs: it.inp };
  render(it.res, it.inp);
});

function run(scroll) {
  const simple = isSimple();
  const s = simple ? readSimple() : null;
  const inputs = simple ? simpleToInputs(s, new Date().getFullYear()) : readForm();
  const simpleErrs = simple ? validateSimple(s) : [];
  const errs = simpleErrs.length ? simpleErrs : validate(inputs);
  const box = $('errors');
  if (errs.length) {
    // 閉じている枠の中に未入力の欄があれば開く（エラーの欄が見えるように）
    if (!simple) document.querySelectorAll('details.fold').forEach((d) => { if (d.querySelector('input.empty')) d.open = true; });
    box.innerHTML = errs.map((e) => `<li>${e}</li>`).join('');
    box.hidden = false; $('result').hidden = true;
    return false;
  }
  box.hidden = true;
  const res = runMonteCarlo(inputs);
  lastRun = { res, inputs };
  tipAge = res.bands.ages[res.bands.ages.length - 1]; // 最初は一番右（100歳）の表示を出しておく
  render(res, inputs);
  renderSens(inputs, res);
  if (scroll) $('result').scrollIntoView({ behavior: 'smooth' });
  return true;
}


fillDefaults();
initialForm = collectForm();
markEmpty();
updateEstimate(); updateMix(); openFilled();
// 行の文字や空いている所をタップしても、入力欄やプルダウンが反応しないようにする（欄そのものを押したときだけ反応）
$('form').addEventListener('click', (e) => {
  if (e.target.closest('label') && !e.target.closest('input, select, button')) e.preventDefault();
});
$('form').addEventListener('input', () => { updateEstimate(); markEmpty(); updateMix(); });
$('stages').addEventListener('input', (e) => {
  const n = e.target.closest('.stage')?.querySelector('.st-until-note');
  if (n) n.hidden = true;
  showNext();
});
// 「～何歳まで」が範囲外（前の時期より前・今の年齢より前・次の時期より後・100以上）なら、範囲内に直して知らせる
$('stages').addEventListener('change', (e) => {
  const inp = e.target.closest('.until');
  if (!inp) return;
  const rows = [...$('stages').children];
  const r = inp.closest('.stage'), k = rows.indexOf(r);
  const note = r.querySelector('.st-until-note');
  const v = parseNumber(inp.value);
  if (!Number.isFinite(v)) return;
  const prev = k === 0 ? parseNumber($('age').value) : parseNumber(rows[k - 1].querySelector('.until').value) + 1;
  const nextRow = rows[k + 1];
  const nextU = nextRow && k + 1 < rows.length - 1 ? parseNumber(nextRow.querySelector('.until').value) : NaN;
  const min = Number.isFinite(prev) ? prev : -Infinity;
  const max = Number.isFinite(nextU) && nextU - 1 >= min ? nextU - 1 : 99;
  let fixed = Math.round(v), why = '';
  if (fixed < min) { fixed = min; why = `この時期は${min}歳からなので、${min}歳以上にしてください`; }
  else if (fixed > max) { fixed = max; why = max === 99 ? '「～何歳まで」は99歳までにしてください（最後の時期が100歳まで続きます）' : `次の時期は${max + 1}歳までなので、${max}歳以下にしてください`; }
  if (why) { inp.value = fixed; note.textContent = `${why}。${fixed}歳に直しました。`; note.hidden = false; }
  else { inp.value = fixed; note.hidden = true; }
  showNext();
});
$('age').addEventListener('input', showNext);
for (const id of ['dcSelf', 'dcPayUntil', 'dcStart']) $(id).addEventListener('input', showNext);
$('addStage').addEventListener('click', () => { insertPeriod().querySelector('.until').focus(); });
// ── 結果をCSVで出力（自分用）。直近の「結果を見る」の結果を、この端末にダウンロードするだけ ──
let lastRun = null;
$('csvBtn').addEventListener('click', () => {
  if (!lastRun) { $('csvMsg').textContent = '先に「結果を見る」を押してください'; return; }
  const t = new Date(), two = (n) => String(n).padStart(2, '0');
  const url = URL.createObjectURL(new Blob([buildCsv(lastRun.res, lastRun.inputs, t)], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `資産運用シミュレーション結果_${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $('csvMsg').textContent = '';
});

$('form').addEventListener('submit', (e) => { e.preventDefault(); run(true); });
// 使う額の初期値は0なので、開いた直後は結果を出さない（ボタンを押してから）

// 明るい画面・黒い画面の切り替え。選んだ方はこのブラウザに保存し、次に開いたときも同じにする（theme.js が最初に読む）
function themeLabel() {
  const dark = document.documentElement.dataset.theme === 'dark';
  $('themeBtn').textContent = dark ? '☀ ライトモード' : '🌙 ダークモード';
  $('themeBtn').setAttribute('aria-pressed', String(dark));
}
themeLabel();
$('themeBtn').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  if (dark) document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem('shisan-theme', dark ? 'dark' : 'light'); } catch { /* 保存できなくても、この画面では切り替える */ }
  themeLabel();
});

// PCのキーボード：左右のキーで、グラフの年齢を1歳ずつ進める・戻す（入力欄で打っているときは動かさない）
document.addEventListener('keydown', (e) => {
  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!step || tipAge == null || !chart || $('result').hidden || !$('result').open) return;
  if (e.target.closest('input, select, textarea') || e.altKey || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  showTipAt(tipAge + step);
});

// ── 簡易検証／詳細検証の切り替え（theme.js が最初に data-mode を入れる。選んだ方はこのブラウザに保存） ──
const isSimple = () => document.documentElement.dataset.mode === 'simple';
const SIMPLE_KEYS = ['age', 'assets', 'income', 'living', 'invest', 'workUntil'];
const readSimple = () => Object.fromEntries(SIMPLE_KEYS.map((k, n) => [k, opt(SIMPLE_IDS[n])]));
const fillSimple = (s) => SIMPLE_KEYS.forEach((k, n) => { $(SIMPLE_IDS[n]).value = s[k] ?? ''; });
let simpleDirty = false; // 簡易版の数字を変えたら true。変えていなければ、詳細版の数字は書きかえない
for (const id of SIMPLE_IDS) $(id).addEventListener('input', () => { simpleDirty = true; });

function modeLabel() {
  $('modeSimple').setAttribute('aria-pressed', String(isSimple()));
  $('modeDetail').setAttribute('aria-pressed', String(!isSimple()));
}
function switchMode(mode) {
  if ((mode === 'simple') === isSimple()) return;
  if (mode === 'detail') {
    if (simpleDirty) {
      const c = collectForm(), f = simpleToForm(readSimple());
      applyForm({ ...c, fields: { ...c.fields, ...f.fields }, stages: f.stages });
      simpleDirty = false;
    }
  } else {
    fillSimple(formToSimple(collectForm()));
    simpleDirty = false;
  }
  document.documentElement.dataset.mode = mode;
  try { localStorage.setItem('shisan-mode', mode); } catch { /* 保存できなくても、この画面では切り替える */ }
  $('result').hidden = true; $('errors').hidden = true;
  lastRun = null; // 前の版の結果をCSVに出さない
  modeLabel(); markEmpty();
}
fillSimple(formToSimple(collectForm()));
if ($('sLiving').value === '0') $('sLiving').value = ''; // 生活費は自分で入れてもらう（0のままだと意味の薄い結果になる）
modeLabel(); markEmpty();
$('modeSimple').addEventListener('click', () => switchMode('simple'));
$('modeDetail').addEventListener('click', () => switchMode('detail'));
