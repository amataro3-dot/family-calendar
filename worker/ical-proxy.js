/* 中継役(Cloudflare Worker)。カレンダーから iPhone の公開カレンダーを読むため(v=7〜)
   - ブラウザからは iCloud の ics を直接読めない(CORS)ので、ここで代わりに取ってきて返す
   - 置き場所: Cloudflare(デフォルト アカウント)→ Workers → 名前 family-ical → https://family-ical.amataro3.workers.dev/
   - 読めるのは iCloud の公開カレンダー(p00-caldav.icloud.com/published/...)と Google カレンダーの ics だけ(ほかのサイトの中継にはしない)
   - 秘密は何も持たない。リンクはここに残さない(ログにも出さない)
   使い方: GET https://family-ical.amataro3.workers.dev/?u=<公開カレンダーのリンク> */
const ORIGINS = ["https://calendar.muddys-games.com"];
const MAX = 5 * 1024 * 1024;   // 5MB まで

function okUrl(raw) {
  let u;
  try { u = new URL(String(raw || "").trim().replace(/^webcals?:\/\//i, "https://")); } catch (e) { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const icloud = /^p\d+-caldav\.icloud\.com$/.test(u.hostname) && u.pathname.startsWith("/published/");
  const google = u.hostname === "calendar.google.com" && u.pathname.startsWith("/calendar/ical/");
  return icloud || google ? u : null;
}

export default {
  async fetch(req) {
    const origin = req.headers.get("Origin") || "";
    const cors = { "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0], "Vary": "Origin" };
    const out = (body, status, more = {}) => new Response(body, { status, headers: { ...cors, "Cache-Control": "no-store", ...more } });
    if (req.method === "OPTIONS") return out(null, 204, { "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "86400" });
    if (req.method !== "GET") return out("method", 405);
    const u = okUrl(new URL(req.url).searchParams.get("u"));
    if (!u) return out("bad url", 400);
    let r;
    try {
      // 中継先が別のアドレスに飛ばすときも、同じ決まりで確かめる(3回まで)
      for (let i = 0; i < 3; i++) {
        r = await fetch(u.toString(), { redirect: "manual", headers: { "User-Agent": "family-calendar", "Accept": "text/calendar" } });
        if (r.status < 300 || r.status >= 400) break;
        const next = okUrl(new URL(r.headers.get("Location") || "", u).toString());
        if (!next) return out("bad redirect", 502);
        u.href = next.href;
      }
    } catch (e) { return out("fetch failed", 502); }
    if (!r.ok) return out("upstream " + r.status, r.status === 404 ? 404 : 502);
    if (Number(r.headers.get("Content-Length") || 0) > MAX) return out("too big", 413);
    const text = await r.text();
    if (text.length > MAX) return out("too big", 413);
    if (!text.includes("BEGIN:VCALENDAR")) return out("not a calendar", 502);
    return out(text, 200, { "Content-Type": "text/calendar; charset=utf-8" });
  }
};
