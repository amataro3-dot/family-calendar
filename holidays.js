/* カレンダー(家族用) 日本の祝日(v=8〜)
   - ネットは使わず、ここで計算する(2000年〜2099年)
   - 決まった日・○月の第○月曜・春分の日/秋分の日(計算)・振替休日・国民の休日(祝日にはさまれた日)
   - 2019年(即位)・2020年/2021年(オリンピック)の特別な日も入れた
   - 法律で祝日が変わったら、ここを直す
   使い方: holidayName("2026-01-01") → "元日"(祝日でなければ "") */

const cache = new Map();
const pad = n => String(n).padStart(2, "0");
const key = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
// m月の第n月曜日
const nthMonday = (y, m, n) => { const w = new Date(y, m - 1, 1).getDay(); return 1 + ((8 - w) % 7) + (n - 1) * 7; };
// 春分の日・秋分の日(1980〜2099年の式)
const shunbun = y => Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
const shubun = y => Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));

function build(y) {
  const h = new Map();
  const add = (m, d, name) => h.set(key(y, m, d), name);
  if (y < 2000 || y > 2099) return h;

  add(1, 1, "元日");
  add(1, nthMonday(y, 1, 2), "成人の日");
  add(2, 11, "建国記念の日");
  if (y >= 2020) add(2, 23, "天皇誕生日");
  add(3, shunbun(y), "春分の日");
  add(4, 29, y >= 2007 ? "昭和の日" : "みどりの日");
  add(5, 3, "憲法記念日");
  if (y >= 2007) add(5, 4, "みどりの日");
  add(5, 5, "こどもの日");
  // 海の日
  if (y === 2020) add(7, 23, "海の日");
  else if (y === 2021) add(7, 22, "海の日");
  else if (y >= 2003) add(7, nthMonday(y, 7, 3), "海の日");
  else add(7, 20, "海の日");
  // 山の日
  if (y === 2020) add(8, 10, "山の日");
  else if (y === 2021) add(8, 8, "山の日");
  else if (y >= 2016) add(8, 11, "山の日");
  // 敬老の日
  add(9, y >= 2003 ? nthMonday(y, 9, 3) : 15, "敬老の日");
  add(9, shubun(y), "秋分の日");
  // スポーツの日(2019年までは体育の日)
  if (y === 2020) add(7, 24, "スポーツの日");
  else if (y === 2021) add(7, 23, "スポーツの日");
  else add(10, nthMonday(y, 10, 2), y >= 2020 ? "スポーツの日" : "体育の日");
  add(11, 3, "文化の日");
  add(11, 23, "勤労感謝の日");
  if (y <= 2018) add(12, 23, "天皇誕生日");
  if (y === 2019) { add(5, 1, "天皇の即位の日"); add(10, 22, "即位礼正殿の儀"); }

  // 国民の休日: 前の日と次の日が祝日で、日曜でない日
  const extra = [];
  for (let d = new Date(y, 0, 2); d.getFullYear() === y; d.setDate(d.getDate() + 1)) {
    const k = key(y, d.getMonth() + 1, d.getDate());
    if (h.has(k) || d.getDay() === 0) continue;
    const b = new Date(d); b.setDate(b.getDate() - 1);
    const a = new Date(d); a.setDate(a.getDate() + 1);
    if (h.has(key(b.getFullYear(), b.getMonth() + 1, b.getDate())) && h.has(key(a.getFullYear(), a.getMonth() + 1, a.getDate()))) extra.push(k);
  }
  extra.forEach(k => h.set(k, "国民の休日"));

  // 振替休日: 祝日が日曜なら、そのあとの祝日でない日
  const subs = [];
  for (const k of [...h.keys()].sort()) {
    const [yy, mm, dd] = k.split("-").map(Number);
    const d = new Date(yy, mm - 1, dd);
    if (d.getDay() !== 0) continue;
    const n = new Date(d);
    do n.setDate(n.getDate() + 1); while (h.has(key(n.getFullYear(), n.getMonth() + 1, n.getDate())));
    subs.push(key(n.getFullYear(), n.getMonth() + 1, n.getDate()));
  }
  subs.forEach(k => { if (k.startsWith(y + "-")) h.set(k, "振替休日"); });
  return h;
}

export function holidayName(k) {
  const y = +String(k).slice(0, 4);
  if (!cache.has(y)) cache.set(y, build(y));
  return cache.get(y).get(k) || "";
}
