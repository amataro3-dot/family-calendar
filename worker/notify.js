/* 通知の係(Cloudflare Worker「family-notify」、v=11〜)
   - 5分おき(Cron Triggers: *\/5 * * * *)に動いて、通知を FCM で送る
     A. 予定の前(自分が書いた予定だけ。予定ごとに何分前かをえらぶ。v=15〜 家族の予定には送らない)
     B. 毎朝のまとめ(その人が決めた時間。予定がない日は送らない)
     C. 家族が予定を足した・変えた・消したとき(feed を読んで送る。送ったら消す)
   - Firestore と FCM は、サービスアカウントの鍵で使う。鍵は Worker の「シークレット」SA_KEY にだけ入れる(JSON をまるごと)
     (ここ・メモには書かない)
   - Firestore の無料の回数におさまるように、予定は sys/notify にためておく(1時間に1回だけ全部読み直す。
     5分おきには「変わった予定」と feed だけ読む)。同じ通知を2回送らないように、送ったものも sys/notify に残す
   - 時間は日本時間(UTC+9、夏時間なし)
   - 直したら Cloudflare → Workers → family-notify →「コードを編集」に貼って「デプロイ」
     スマホで貼るときは、ちぢめた notify.min.js を1行ずつ(3回に分けて)貼る(長いコードを貼ると、エディタが字下げを足してくずれる・固まる)
     作り方: npx esbuild worker/notify.js --minify --format=esm --target=es2020 --charset=utf8 で出して、中の改行を \n にする */

const SITE = "https://calendar.muddys-games.com/";
const ICON = SITE + "icons/icon-192.png";
const WD = ["日", "月", "火", "水", "木", "金", "土"];
const NOTIFY0 = { a: true, b: true, c: true, morning: "07:00", defTimed: "30", defAllDay: "p21", ev: {} };
const TIMED = ["none", "0", "5", "10", "30", "60", "120", "p21"];
const ALLDAY = ["none", "d7", "p21"];
const RP = { day: 1, week: 1, month: 1, year: 1 };
const MAX_SEND = 35;        // 1回に送る数(Cloudflare の無料プランは、1回に外へ出られるのが50まで)
const FULL_EVERY = 60 * 60e3;
const JST = 9 * 3600e3;

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(run(env, event.scheduledTime || Date.now())); },
  async fetch() { return new Response("family-notify ok", { headers: { "content-type": "text/plain; charset=utf-8" } }); },
};

/* ---------- 日にち ---------- */
const pad = n => String(n).padStart(2, "0");
const ymdOf = ms => new Date(ms + JST).toISOString().slice(0, 10);          // その時刻の日本の日にち
const addDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const dow = s => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const at = (s, hm) => { const [y, m, d] = s.split("-").map(Number); const [h, mi] = (hm || "00:00").split(":").map(Number); return Date.UTC(y, m - 1, d, h, mi) - JST; };
const md = s => { const [, m, d] = s.split("-").map(Number); return `${m}/${d}(${WD[dow(s)]})`; };

/* その日に出る予定か(app.js の occursOn と同じ) */
function occursOn(e, day) {
  if (e.endDate) return day >= e.date && day <= e.endDate;
  if (!RP[e.repeat]) return e.date === day;
  if (day < e.date || (e.until && day > e.until) || (e.skip || []).includes(day)) return false;
  if (e.repeat === "day") return true;
  if (e.repeat === "week") return (e.days?.length ? e.days : [dow(e.date)]).map(Number).includes(dow(day));
  if (e.repeat === "month") return e.date.slice(8) === day.slice(8);
  return e.date.slice(5) === day.slice(5);
}
/* まだ使う予定か(古い予定はためておかない) */
function alive(e, today) {
  const old = addDays(today, -2);
  if (RP[e.repeat]) return !e.until || e.until >= old;
  return (e.endDate || e.date) >= old;
}
/* その人への「何分前」 */
function remindOf(n, e) {
  const c = n.ev?.[e.id];
  const ok = e.allDay ? ALLDAY : TIMED;
  return c != null && ok.includes(c) ? c : (e.allDay ? n.defAllDay : n.defTimed);
}
/* 何分前 → 送る時刻(ms)。day = その回の日にち */
function fireAt(e, day, code) {
  if (code === "none" || code == null) return null;
  if (code === "p21") return at(addDays(day, -1), "21:00");
  if (code === "d7") return at(day, "07:00");
  if (e.allDay || !e.start) return null;
  return at(day, e.start) - Number(code) * 60e3;
}
const timeOf = e => e.allDay ? "終日" : (e.start || "") + (e.end ? "〜" + e.end : "");

/* ---------- Google のアクセストークン(サービスアカウント) ---------- */
let TOKEN = null;
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uStr = s => b64u(new TextEncoder().encode(s));
async function accessToken(sa) {
  if (TOKEN && TOKEN.exp > Date.now() + 120e3) return TOKEN.t;
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const head = b64uStr(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64uStr(JSON.stringify({
    iss: sa.client_email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging",
  }));
  const sig = b64u(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head + "." + body)));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + head + "." + body + "." + sig,
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("token: " + JSON.stringify(j).slice(0, 200));
  TOKEN = { t: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return TOKEN.t;
}

/* ---------- Firestore(REST) ---------- */
function val(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(val);
  if ("mapValue" in v) return obj(v.mapValue.fields);
  return null;
}
const obj = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, val(v)]));
const idOf = name => name.split("/").pop();

function store(sa, tok) {
  const root = `projects/${sa.project_id}/databases/(default)/documents`;
  const base = "https://firestore.googleapis.com/v1/" + root;
  const H = { authorization: "Bearer " + tok, "content-type": "application/json" };
  const ok = async r => { if (!r.ok) throw new Error(`firestore ${r.status}: ${(await r.text()).slice(0, 300)}`); return r.json(); };
  return {
    root,
    async get(path) {
      const r = await fetch(`${base}/${path}`, { headers: H });
      if (r.status === 404) return null;
      const j = await ok(r); return obj(j.fields);
    },
    async list(col) {
      const out = []; let page = "";
      do {
        const j = await ok(await fetch(`${base}/${col}?pageSize=300${page ? "&pageToken=" + page : ""}`, { headers: H }));
        for (const d of j.documents || []) out.push({ id: idOf(d.name), name: d.name, ...obj(d.fields) });
        page = j.nextPageToken || "";
      } while (page);
      return out;
    },
    async query(col, filter) {
      const j = await ok(await fetch(`${base}:runQuery`, { method: "POST", headers: H, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: col }], where: filter } }) }));
      return j.filter(x => x.document).map(x => ({ id: idOf(x.document.name), ...obj(x.document.fields) }));
    },
    async commit(writes) {
      if (!writes.length) return;
      await ok(await fetch(`${base}:commit`, { method: "POST", headers: H, body: JSON.stringify({ writes }) }));
    },
  };
}
const ff = (field, op, value) => ({ fieldFilter: { field: { fieldPath: field }, op, value } });
const S = s => ({ stringValue: s });

/* ---------- FCM ---------- */
async function send(sa, tok, token, m) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" },
    body: JSON.stringify({ message: {
      token,
      webpush: {
        headers: { Urgency: "high", TTL: String(m.ttl || 3600) },
        notification: { title: m.title, body: m.body, icon: ICON, tag: m.tag },
        fcm_options: { link: m.link },
      },
    } }),
  });
  if (r.ok) return "ok";
  const t = await r.text();
  if (r.status === 404 || /UNREGISTERED/.test(t)) return "dead";
  console.warn("fcm", r.status, t.slice(0, 300));
  return "err";
}

/* ---------- 1回分 ---------- */
async function run(env, now = Date.now()) {
  const sa = JSON.parse(env.SA_KEY);
  const tok = await accessToken(sa);
  const db = store(sa, tok);
  const today = ymdOf(now);

  // ためておいたもの
  const raw = await db.get("sys/notify");
  let st = {};
  try { st = raw?.s ? JSON.parse(raw.s) : {}; } catch (e) { st = {}; }
  st.ev ||= {}; st.sent ||= {}; st.q ||= [];
  const prevRun = st.run || 0;

  // 予定: 1時間に1回は全部読み直す。ほかは、変わった予定だけ
  const put = e => { if (alive(e, today)) st.ev[e.id] = slim(e); else delete st.ev[e.id]; };
  if (!st.full || now - st.full > FULL_EVERY || st.v !== 2) {   // v=2: 予定に author を持つ(v=15〜)
    const old = S(addDays(today, -2));
    const lists = await Promise.all([
      db.query("events", ff("date", "GREATER_THAN_OR_EQUAL", old)),
      db.query("events", ff("endDate", "GREATER_THAN_OR_EQUAL", old)),
      db.query("events", ff("repeat", "IN", { arrayValue: { values: ["day", "week", "month", "year"].map(S) } })),
    ]);
    st.ev = {};
    lists.flat().forEach(put);
    st.full = now; st.v = 2;
  } else {
    const since = new Date(Math.max(0, prevRun - 120e3)).toISOString();   // 2分かさねて読む(書きこみのおくれのため)
    (await db.query("events", ff("updatedAt", "GREATER_THAN", { timestampValue: since }))).forEach(put);
  }

  // 家族が足した・変えた・消した記録
  const feed = await db.list("feed");
  for (const f of feed) for (const it of f.items || []) if (it.k === "del") delete st.ev[it.i];

  const [fam, notifies, pushes] = await Promise.all([db.get("config/family"), db.list("notify"), db.list("push")]);
  const members = fam?.members || {};
  const nameOf = mid => members[mid]?.name || "だれか";
  const N = Object.fromEntries(notifies.map(d => [d.id, { ...NOTIFY0, ...d, ev: d.ev || {} }]));
  const T = Object.fromEntries(pushes.filter(d => members[d.id]).map(d => [d.id, d.t || {}]));
  const setting = mid => N[mid] || NOTIFY0;

  // 送るもの
  const out = [...st.q.filter(m => now - m.made < 30 * 60e3)];   // 前の回に送りきれなかったもの(30分まで)
  const from = Math.max(prevRun || now - 5 * 60e3, now - 20 * 60e3);
  const events = Object.entries(st.ev).map(([id, e]) => ({ id, ...e }));
  const mark = (key, m) => { if (st.sent[key]) return; st.sent[key] = now + 3 * 86400e3; out.push({ ...m, made: now }); };

  for (const mid of Object.keys(T)) {
    if (!Object.keys(T[mid]).length) continue;
    const n = setting(mid);
    const mine = events.filter(e => (e.viewers || []).includes(mid));
    // A. 予定の前(自分が書いた予定だけ。v=15〜)
    if (n.a) for (const e of mine.filter(e => e.author === mid)) {
      const code = remindOf(n, e);
      for (const day of [addDays(today, -1), today, addDays(today, 1), addDays(today, 2)]) {
        if (!occursOn(e, day) || (e.endDate && day !== e.date)) continue;   // 何日もつづく予定は、はじまりの日だけ
        const t = fireAt(e, day, code);
        if (t == null || t <= from || t > now) continue;
        const soon = code === "p21" ? (day === today ? "きょう" : "あした") : code === "d7" ? "きょう" : code === "0" ? "いまから" : Number(code) >= 60 ? `${Number(code) / 60}時間後` : `${code}分後`;
        mark(`a|${mid}|${e.id}|${day}|${code}`, {
          mid, tag: `a-${e.id}-${day}`, link: SITE + "?d=" + day,
          title: `🔔 ${e.allDay ? "" : e.start + " "}${e.title}`,
          body: `${soon}・${md(day)} ${timeOf(e)}`,
        });
      }
    }
    // B. 毎朝のまとめ
    if (n.b) {
      const t = at(today, n.morning || "07:00");
      if (t > from && t <= now && !st.sent[`b|${mid}|${today}`]) {
        const list = mine.filter(e => occursOn(e, today)).sort((a, b) =>
          (!!b.allDay - !!a.allDay) || (a.start || "").localeCompare(b.start || "") || (a.title || "").localeCompare(b.title || ""));
        if (list.length) mark(`b|${mid}|${today}`, {
          mid, tag: `b-${today}`, link: SITE + "?d=" + today, ttl: 6 * 3600,
          title: `☀️ きょうの予定(${list.length}件)`,
          body: list.slice(0, 6).map(e => `${e.endDate && today > e.date ? "つづき" : timeOf(e)} ${e.title}`).join("\n") + (list.length > 6 ? `\nほか${list.length - 6}件` : ""),
        });
        else st.sent[`b|${mid}|${today}`] = now + 3 * 86400e3;
      }
    }
  }

  // C. 家族が予定を足した・変えた・消した(人ごと・書いた人ごとにまとめる)
  const VERB = { add: "足し", edit: "変え", del: "消し" };
  const box = {};
  for (const f of feed) for (const it of f.items || []) {
    for (const mid of it.v || []) {
      if (mid === f.by || !T[mid] || !Object.keys(T[mid]).length || !setting(mid).c) continue;
      ((box[mid] ||= {})[f.by] ||= []).push(it);
    }
  }
  for (const [mid, byAuthor] of Object.entries(box)) for (const [by, items] of Object.entries(byAuthor)) {
    const kinds = [...new Set(items.map(x => x.k))];
    const line = x => `${x.d ? md(x.d) + " " : ""}${x.s || ""}${x.s ? " " : ""}${x.t}`;
    const title = items.length === 1 ? `${nameOf(by)}が予定を${VERB[items[0].k]}ました`
      : kinds.length === 1 ? `${nameOf(by)}が予定を${items.length}件${VERB[kinds[0]]}ました`
      : `${nameOf(by)}が予定を${items.length}件 直しました`;
    const head = kinds.length > 1 ? kinds.map(k => `${VERB[k]}た${items.filter(x => x.k === k).length}件`).join("・") + "\n" : "";
    out.push({
      mid, tag: `c-${by}-${now}`, link: SITE + (items[0].d ? "?d=" + items[0].d : ""), ttl: 6 * 3600, made: now,
      title, body: head + items.slice(0, 4).map(line).join("\n") + (items.length > 4 ? `\nほか${items.length - 4}件` : ""),
    });
  }

  // 送る(スマホごと)
  const dead = {};
  let used = 0;
  const left = [];
  for (const m of out) {
    const toks = Object.entries(T[m.mid] || {});
    if (used + toks.length > MAX_SEND) { left.push(m); continue; }
    for (const [k, t] of toks) {
      used++;
      const r = await send(sa, tok, t.token, m);
      if (r === "dead") (dead[m.mid] ||= []).push(k);
    }
  }

  // しまう: 送れなかったもの・古い印を片づけて、feed を消して、もう使えないトークンを外す(まとめて1回で書く)
  for (const [k, exp] of Object.entries(st.sent)) if (exp < now) delete st.sent[k];
  st.q = left; st.run = now;
  const writes = [{ update: { name: `${db.root}/sys/notify`, fields: { s: S(JSON.stringify(st)) } } }];
  for (const f of feed) writes.push({ delete: f.name });
  for (const [mid, keys] of Object.entries(dead)) writes.push({
    update: { name: `${db.root}/push/${mid}`, fields: {} },
    updateMask: { fieldPaths: keys.map(k => "t.`" + k + "`") },
  });
  await db.commit(writes);
  return { sent: used, waiting: left.length, events: events.length, feed: feed.length, dead: Object.values(dead).flat().length };
}

/* ためておく予定の形(いるところだけ) */
function slim(e) {
  const o = { title: e.title || "", date: e.date || "", allDay: !!e.allDay, start: e.start || "", end: e.end || "", viewers: e.viewers || [], author: e.author || "" };
  if (e.endDate) o.endDate = e.endDate;
  if (RP[e.repeat]) { o.repeat = e.repeat; if (e.days?.length) o.days = e.days; if (e.until) o.until = e.until; if (e.skip?.length) o.skip = e.skip; }
  return o;
}
