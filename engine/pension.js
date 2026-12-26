// 公的年金の計算（単位：万円/年、今の物価）。LP Sim の年金シートを移したもの。

// 老齢基礎年金の満額（令和8年度、昭和31年4月2日以後生まれ）：年847,300円
// 出典：日本年金機構「令和8年4月分からの年金額等について」
// https://www.nenkin.go.jp/oshirase/taisetu/kojin/2026/202604/0401.html
export const KISO_FULL_2026 = 84.73;

// 65歳から受け取る場合の見込み額。20～60歳はすべて年金に加入していたとみなす
export function estimatePension65({ avgIncome, years }) {
  return { kiso: KISO_FULL_2026, kosei: avgIncome * years * 5.481 / 1000 };
}

// 繰上げ（1か月0.4%減）・繰下げ（1か月0.7%増）
export function startAgeRate(startAge) {
  return startAge < 65 ? -0.004 * (65 - startAge) * 12 : 0.007 * (startAge - 65) * 12;
}

// マクロ経済スライド（2024年財政検証ベース。LP Sim 年金!J8:M10）
export const SLIDE = {
  'なし': { rate: 0, kisoEnd: 2026, koseiEnd: 2026 },
  '通常': { rate: 0.004, kisoEnd: 2037, koseiEnd: 2025 },
  '厳しめ': { rate: 0.004, kisoEnd: 2057, koseiEnd: 2026 },
};

// 在職老齢年金：働いて厚生年金に入っていると、老齢厚生年金（月額）と総報酬月額相当額の合計が65万円（令和8年度）を
// 超えた分の半分が、老齢厚生年金から引かれる（基礎年金は引かれない）。金額は万円/月。
// 出典：日本年金機構「在職老齢年金の計算方法」 https://www.nenkin.go.jp/service/jukyu/seido/roureinenkin/zaishoku/20150401-01.html
export const ZAISHOKU_LIMIT = 65;
export function zaishokuKosei(koseiMonthly, salaryMonthly) {
  if (!(koseiMonthly > 0)) return 0;
  return Math.max(0, koseiMonthly - Math.max(0, (koseiMonthly + salaryMonthly - ZAISHOKU_LIMIT) / 2));
}

// その年齢で受け取る年金（額面）。基礎年金と厚生年金に分けて返す
export function pensionGrossParts(age, { kiso65, kosei65, startAge, birthYear, slide }) {
  if (age < startAge) return { kiso: 0, kosei: 0 };
  const s = SLIDE[slide] ?? SLIDE['なし'];
  const year = birthYear + age;
  const kiso = kiso65 * (1 - s.rate) ** Math.max(0, Math.min(year, s.kisoEnd) - 2026);
  const kosei = kosei65 * (1 - s.rate) ** Math.max(0, Math.min(year, s.koseiEnd) - 2026);
  const adj = 1 + startAgeRate(startAge);
  return { kiso: kiso * adj, kosei: kosei * adj };
}

// その年齢で受け取る年金（額面）
export function pensionGross(age, o) {
  const p = pensionGrossParts(age, o);
  return p.kiso + p.kosei;
}
