// 黒い画面の設定を、CSSより先に入れる（一瞬白い画面が出ないように）。保存はこのブラウザの中だけ
try {
  if (localStorage.getItem('shisan-theme') === 'dark') document.documentElement.dataset.theme = 'dark';
} catch (e) { /* 保存が使えないブラウザ（プライベートモードなど）は明るい画面 */ }
// 簡易検証／詳細検証：最後に使った版。保存が無い・読めないときは簡易版（入口として）
let mode = 'simple';
try { if (localStorage.getItem('shisan-mode') === 'detail') mode = 'detail'; } catch (e) { /* 簡易版のまま */ }
document.documentElement.dataset.mode = mode;
