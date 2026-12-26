// 結果のCSV出力（自分で結果を見直すための機能）。画面のブラウザの中で作り、端末にダウンロードするだけ（どこにも送らない）

// CSVの1マス：カンマ・引用符・改行を含むときは引用符で囲む
export function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const r1 = (v) => (v == null || Number.isNaN(v) ? '' : Number(v.toFixed(1)));
const pct = (v) => Number((v * 100).toFixed(2));
const two = (n) => String(n).padStart(2, '0');

// res：runMonteCarlo の結果、inputs：画面から読んだ入力。先頭のBOMは、日本語版Excelで文字化けしないため
export function buildCsv(res, inputs, now = new Date()) {
  const line = (...cells) => cells.map(csvCell).join(',');
  const m = inputs.market, p = inputs.pension, dc = inputs.dc, sv = inputs.severance;
  const out = [
    line('資産運用シミュレーション 結果'),
    line('出力日時', `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`),
    '',
    line('■入力'),
    line('今の年齢', inputs.currentAge), line('今の投資資産(万円)', inputs.assets),
    line('株の利回り(%)', pct(m.stock)), line('守りの債券比率(%)', pct(m.bondShare)), line('債券の利回り(%)', pct(m.bond)),
    line('想定インフレ率(%)', pct(m.inflation)), line('守りの債券を入れ始める年齢', inputs.bondStartAge),
    line('会社員のときの平均年収(万円/年)', p.avgIncome), line('会社員の年数', p.years), line('年金の受け取り開始', p.startAge), line('年金の目減り', p.slide),
    line('DC・iDeCo 残高(万円)', dc.balance), line('DC・iDeCo 毎月の掛金(万円/月)', dc.monthly), line('DC・iDeCo 自分の給料から払う分(万円/月)', dc.self),
    line('DC・iDeCo 想定利回り(%)', dc.yield == null ? '' : pct(dc.yield)), line('DC・iDeCo 加入年数', dc.years), line('DC・iDeCo 受け取り開始', dc.startAge),
    line('DC・iDeCo 掛金を払うのは何歳まで', dc.payUntil ?? '(空欄：会社員の間)'),
    line('退職金(万円)', sv.amount), line('退職金 勤続年数', sv.years),
    ...(() => {
      const h = { cash: 0, bond: 0, gold: 0, crypto: 0, ...(inputs.holdings ?? {}) };
      return [line('現金・預金(万円)', h.cash), line('債券(万円)', h.bond), line('ゴールド(万円)', h.gold), line('ゴールドの利回り(%)', m.gold == null ? '' : pct(m.gold)),
        line('暗号資産(万円)', h.crypto), line('暗号資産の利回り(%)', m.crypto == null ? '' : pct(m.crypto)),
        ...(inputs.insurance ?? []).map((r, k) => line(`保険${k + 1} 受け取る年齢・金額(万円)`, r.age, r.amount))];
    })(),
    line('時期', '種類', '～何歳まで', '金額(会社員・アルバイト・副業は年収、自営業は売上−経費、万円)', '取り崩し方', '使う額(万円/月)', '取り崩し率(%)', '国保などの保険料(万円/月)', '国民年金の納付', '投資(万円/月)', '青色申告の控除(万円)'),
    ...inputs.stages.map((s, k) => line(k + 1, s.type, s.until, s.gross ?? s.net ?? '', s.method === 'rate' ? '定率法' : '定額法',
      s.method === 'rate' ? '' : s.living, s.method === 'rate' ? pct(s.rate) : '', s.ins ?? '', { 1: '全額納付', 0.5: '半額免除', 0: '全額免除' }[s.pay] ?? '', s.invest ?? 0, s.type === '自営業' ? s.aoiro ?? 0 : '')),
    '',
    line('■結果（1,000通りの値動き）'),
    line('増えていく割合(%)', pct(res.share.up)), line('減るが100歳まで持つ割合(%)', pct(res.share.down)), line('途中で尽きる割合(%)', pct(res.share.depleted)),
    line('尽きる年齢(下位10％の場合)', res.depleteP10 ?? ''),
    '',
    line('■年齢ごと（金額は今の物価）'),
    line('※上位10％・下位10％は、グラフの帯の縁の値（運用成績の8割が、この範囲に収まる）'),
  ];
  const b = res.bands, sp = b.spend;
  out.push(line('年齢', '資産_上位10%(万円)', '資産_中央値(万円)', '資産_下位10%(万円)',
    '毎月使えるお金_上位10%(万円/月)', '毎月使えるお金_中央値(万円/月)', '毎月使えるお金_下位10%(万円/月)',
    '手取り(万円/月)', '年金(万円/月)', '保険料(万円/月)', '手取りのうち使わない分(万円/月)', '投資に回す分(万円/月)',
    '取り崩し額_上位10%(万円/月)', '取り崩し額_中央値(万円/月)', '取り崩し額_下位10%(万円/月)', '取り崩し方'));
  b.ages.forEach((age, i) => {
    out.push(line(age, r1(b.p90[i]), r1(b.p50[i]), r1(b.p10[i]),
      r1(sp.p90[i]), r1(sp.p50[i]), r1(sp.p10[i]),
      r1(sp.fixed.income[i]), r1(sp.fixed.pension[i]), r1(sp.fixed.ins[i]), r1(sp.fixed.surplus[i]), r1(sp.fixed.invest[i]),
      r1(sp.draw.p90[i]), r1(sp.draw.p50[i]), r1(sp.draw.p10[i]), sp.method[i] === 'rate' ? '定率法' : '定額法'));
  });
  return `\uFEFF${out.join('\r\n')}\r\n`;
}
