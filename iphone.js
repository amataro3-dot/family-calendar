/* iPhone のカレンダーから取りこむ(v=7〜)
   - iPhone の「公開カレンダー」のリンク(webcal://p00-caldav.icloud.com/published/...)を読む
   - ブラウザからは iCloud を直接読めない(CORS)ので、中継役の Cloudflare Worker(family-ical.amataro3.workers.dev)を通す
   - 読むのは、きょうから2か月先まで。くり返す予定は1回ずつに分ける
   - 何日もつづく予定は、おわりの日(endDate)を入れる(v=9〜。前はメモに「〜○日まで」)
   - ics を読むのは ical.js(外のライブラリ。使うときだけ読みこむ) */
export const PROXY = "https://family-ical.amataro3.workers.dev/?u=";
const ICAL_URL = "https://cdn.jsdelivr.net/npm/ical.js@2.2.1/dist/ical.min.js";
export const RANGE_MONTHS = 2;

const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const addDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); return ymd(new Date(y, m - 1, d + n)); };

/* 使えるリンクか(iCloud の公開カレンダー。Google カレンダーの ics も読める) */
export function cleanUrl(raw) {
  let u;
  try { u = new URL(String(raw || "").trim().replace(/^webcals?:\/\//i, "https://")); } catch (e) { return null; }
  if (u.protocol !== "https:") return null;
  const icloud = /^p\d+-caldav\.icloud\.com$/.test(u.hostname) && u.pathname.startsWith("/published/");
  const google = u.hostname === "calendar.google.com" && u.pathname.startsWith("/calendar/ical/");
  return icloud || google ? u.toString() : null;
}

/* 読む範囲: きょうの0時 〜 2か月先の同じ日の終わり */
export function range(now = new Date()) {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = new Date(now.getFullYear(), now.getMonth() + RANGE_MONTHS, now.getDate(), 23, 59, 59);
  return { from, to, fromKey: ymd(from), toKey: ymd(to) };
}

let ICALp = null;
export function loadIcal(url = ICAL_URL) { return ICALp || (ICALp = import(url).then(m => m.default || m)); }

/* 中継役を通して ics の文字を取ってくる */
export async function fetchIcs(url, fetcher = fetch) {
  const r = await fetcher(PROXY + encodeURIComponent(url));
  if (!r.ok) { const e = new Error("ical-fetch"); e.code = "ical-fetch:" + r.status; throw e; }
  const t = await r.text();
  if (!/BEGIN:VCALENDAR/.test(t)) { const e = new Error("ical-bad"); e.code = "ical-bad"; throw e; }
  return t;
}

/* ICAL.Time → この端末の時刻(日本) */
function toLocal(ICAL, t) {
  if (t.isDate) return { date: `${t.year}-${pad(t.month)}-${pad(t.day)}`, time: "" };
  const d = t.toJSDate();
  return { date: ymd(d), time: hm(d) };
}

/* 1回分の予定 → カレンダーの形 { key, title, date, allDay, start, end, endDate, memo, sig } */
function shape(ICAL, item, s, e, rid) {
  const a = toLocal(ICAL, s);
  const allDay = !!s.isDate;
  let end = "", endDate = "";
  if (allDay) {
    // 終日の終わりは「次の日」で書かれる。2日以上なら、おわりの日に
    if (e) { const last = e.clone(); last.adjust(-1, 0, 0, 0); const b = toLocal(ICAL, last); if (b.date > a.date) endDate = b.date; }
  } else if (e) {
    const b = toLocal(ICAL, e);
    if (b.date === a.date) end = b.time > a.time ? b.time : "";
    else if (b.time === "00:00") {
      // 夜中の0時ちょうどに終わる予定は、前の日まで
      const last = addDays(b.date, -1);
      if (last > a.date) endDate = last;
    } else { endDate = b.date; end = b.time; }
  }
  const title = (item.summary || "").trim().slice(0, 100) || "(タイトルなし)";
  const memo = [item.location && "場所: " + item.location, (item.description || "").trim()].filter(Boolean).join("\n").slice(0, 1000);
  const v = { title, date: a.date, allDay, start: allDay ? "" : a.time, end, endDate, memo };
  return { key: (item.uid || title + a.date) + (rid ? "|" + rid : ""), ...v, sig: sigOf(v) };
}

/* 変わったかどうかを見るための「しるし」(タイトル・日にち・時間) */
//  (おわりの日がないときは、v=8 までと同じしるし)
export const sigOf = v => [v.date, v.allDay ? 1 : 0, v.start || "", v.end || "", v.title].join("|") + (v.endDate ? "|" + v.endDate : "");

/* ics の文字 → 範囲の中の予定(1回ずつ) */
export function parseIcs(ICAL, text, rg = range()) {
  const comp = new ICAL.Component(ICAL.parse(text));
  for (const tz of comp.getAllSubcomponents("vtimezone")) { try { ICAL.TimezoneService.register(tz); } catch (e) { } }
  const masters = new Map(), loose = [];
  const vevents = comp.getAllSubcomponents("vevent");
  for (const v of vevents) if (!v.hasProperty("recurrence-id")) masters.set(v.getFirstPropertyValue("uid"), new ICAL.Event(v));
  for (const v of vevents) {
    if (!v.hasProperty("recurrence-id")) continue;
    const m = masters.get(v.getFirstPropertyValue("uid"));
    if (m && m.isRecurring()) m.relateException(v); else loose.push(new ICAL.Event(v));
  }
  const fromT = ICAL.Time.fromJSDate(rg.from), toT = ICAL.Time.fromJSDate(rg.to);
  const inRange = date => date >= rg.fromKey && date <= rg.toKey;
  const out = [];
  for (const ev of masters.values()) {
    if (ev.component.getFirstPropertyValue("status") === "CANCELLED") continue;
    if (!ev.isRecurring()) {
      const x = shape(ICAL, ev, ev.startDate, ev.endDate, "");
      if (inRange(x.date)) out.push(x);
      continue;
    }
    const it = ev.iterator();
    let next, n = 0;
    // 何年も前からつづく予定もあるので、範囲の前は数えるだけで飛ばす(多くても2万回で止める)
    while ((next = it.next()) && n++ < 20000) {
      if (next.compare(toT) > 0) break;
      if (next.compare(fromT) < 0 && !next.isDate) continue;
      const det = ev.getOccurrenceDetails(next);
      if (det.item.component.getFirstPropertyValue("status") === "CANCELLED") continue;
      const x = shape(ICAL, det.item, det.startDate, det.endDate, det.recurrenceId.toString());
      if (inRange(x.date)) out.push(x);
    }
  }
  for (const ev of loose) { const x = shape(ICAL, ev, ev.startDate, ev.endDate, ev.recurrenceId?.toString() || ""); if (inRange(x.date)) out.push(x); }
  out.sort((a, b) => a.date.localeCompare(b.date) || (b.allDay - a.allDay) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  return out;
}

/* 予定の鍵(iPhone の予定の番号)→ 短いしるし(Firestore の中で使う) */
export async function hashKey(feedId, key) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(feedId + "\n" + key));
  return [...new Uint8Array(buf)].slice(0, 12).map(b => b.toString(16).padStart(2, "0")).join("");
}

/* 読んだ予定を、取りこみの記録(done)とくらべて分ける
   done[h] = { f: feedId, e: 予定のid(取りこまないなら ""), s: しるし, d: 日にち }
   - fresh:   まだ取りこんでいない
   - changed: 取りこんだあと、iPhone で時間などが変わった
   - gone:    取りこんだあと、iPhone で消えた(読めた範囲の中だけ) */
export async function sortOut(feeds, done, eventIds, rg = range()) {
  const fresh = [], changed = [], gone = [], seen = new Set();
  for (const f of feeds) {
    if (!f.items) continue;   // 読めなかったカレンダー
    for (const x of f.items) {
      const h = await hashKey(f.id, x.key);
      seen.add(h);
      const r = done[h];
      if (!r) { fresh.push({ ...x, h, feed: f }); continue; }
      if (!r.e || r.s === x.sig) continue;
      if (!eventIds.has(r.e)) continue;   // カレンダーのほうで消した
      changed.push({ ...x, h, feed: f, eid: r.e });
    }
  }
  const loaded = new Set(feeds.filter(f => f.items).map(f => f.id));
  for (const [h, r] of Object.entries(done)) {
    if (seen.has(h) || !r.e || !loaded.has(r.f) || r.s === "gone") continue;
    if (r.d < rg.fromKey || r.d > rg.toKey) continue;
    if (!eventIds.has(r.e)) continue;
    gone.push({ h, eid: r.e, feed: feeds.find(f => f.id === r.f) });
  }
  return { fresh, changed, gone };
}

/* 古い記録(30日より前)は消して、記録が大きくなりすぎないようにする */
export function prune(done, now = new Date()) {
  const lim = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30));
  const o = {};
  for (const [h, r] of Object.entries(done)) if (r.d >= lim) o[h] = r;
  return o;
}
