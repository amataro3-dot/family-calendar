/* カレンダー(家族用) 画面(v=17)
   - ログイン → 月のカレンダー。日を押すとその日の予定。＋で予定を書く
   - 登録: ホストが「家族の設定」で名前・大人/子ども・色を用意 → 家族はログイン画面の「はじめて使う人」で自分の名前を押して、自分でパスワードを決める
   - 見せる相手: 大人は「家族みんな / ほかの大人の名前(=大人だけ) / 自分だけ / えらぶ」。子どもの予定はいつも家族みんな
     (v=5〜: 「大人だけ」と書かず、ほかの大人の名前を出す。えみの画面は「みつる」、みつるの画面は「えみ」)
   - タグ(v=6〜): 一人ひとりが「バイト」「塾」などを作っておく。日を押して、その日の上のタグを押すと、すぐ予定に入る
   - iPhone から取りこむ(v=7〜): iPhone の公開カレンダーを読んで、1件ずつ見せる相手を決めて取りこむ。iPhone で変わった・消えたら知らせる
   - 祝日(v=8〜): holidays.js で計算。月のカレンダーは日曜と同じ赤、日を押したときの見出しに名前
   - 何日もつづく予定(v=9〜): endDate(おわりの日)。はじまりからおわりまで毎日出る
   - くり返す予定(v=9〜): repeat(day|week|month|year)・days(毎週の曜日)・until(いつまで)・skip(この日だけ消した日)
     何日もつづく予定とくり返しは、1つの予定でいっしょには使えない
   - 時間は1分きざみ(v=12〜。前は5分きざみ)
   - 名前の〇(v=13〜): 月のカレンダーは、名前の1文字目の〇(その人の色、1日に1人1つ)。その日の一覧の左にも〇
   - 予定の色(v=13〜): 自分の予定だけ、自分の画面で色をえらべる。家族の画面では、いつもその人の色。タグにも色
     v=14〜: 色は自分の「〇」に出す(月のカレンダーは色ごとに〇を分ける、一覧の〇も予定の色)。一覧の左の線は人の色にもどした
   - 通知(v=11〜): 予定の前(見る人が一人ずつ、予定ごとに何分前かをえらぶ)・毎朝のまとめ・家族が予定を足した/変えた/消したとき。
     送るのは Cloudflare Worker family-notify(5分おき)。スマホごとに「🔔 通知」でオンにする。iPhone はホーム画面に追加したときだけ
   - 見る人を今の家族にそろえる(v=20〜): アプリを開いたとき、自分が書いた「家族みんな」「大人だけ」の予定の viewers を、
     いまの家族(大人)にそろえる(あとから足した人に見える・外した人は消す)。通知(feed)は書かない。syncViewers
   - 子どもの画面には、大人/子ども・見せる相手のしくみを一切出さない(欄・説明・見える人・しるし)
   - v=15〜: カレンダー+タグでちょうど1画面。マスに予定の名前(v=17〜 みんなの予定、前に書いた人の〇)。タグを先に押して日にちを押すと入る。
     日にちを押すと下の画面(タグ → 日にち → 予定の一覧)へ。下の画面では左下に小さいカレンダー、右下に ▲ と ＋。
     「予定の前」の通知は自分の予定だけ(家族の予定を見る画面に通知の欄はない)
   - v=16〜: メニューに「❓ 使い方」(help.js。Q&A と検索。子どもには見せる相手の項目を出さない)
   - v=17〜: マスにみんなの予定の名前(前に書いた人の〇)。家族の〇だけの表示はやめた。入りきらないときは「+数」
   - 直す・消すは、書いた本人だけ。ホストは「家族の設定」で家族を用意する・パスワードをリセット・外す */
import * as F from "./fb.js?v=20";
import * as I from "./iphone.js?v=20";
import { holidayName } from "./holidays.js?v=20";
import { showHelp } from "./help.js?v=20";

const COLORS = ["#e8664a", "#3b82c4", "#3a9d6a", "#d4a017", "#9b59b6", "#e05a9a", "#16a3a3", "#7a8a99"];
/* 予定の色(v=13〜。自分の画面だけ)。"" = 自分の色。家族の色(COLORS)とはべつの並び。ルール(firestore.rules)と同じ */
const EVC = [["", "自分の色"], ["red", "赤", "#e53935"], ["orange", "オレンジ", "#f57c00"], ["yellow", "黄", "#f2c200"], ["lime", "黄緑", "#7cb342"],
  ["sky", "水色", "#29a8e0"], ["purple", "紫", "#8e44ad"], ["pink", "ピンク", "#e84a8a"], ["brown", "茶", "#795548"], ["black", "黒", "#333333"]];
const evHex = k => (EVC.find(c => c[0] === k && k) || [])[2] || "";
/* 自分のタグの予定なら、そのタグの順番。ちがえば大きな数(v=19〜) */
const tagRank = e => { if (!S.me || e.author !== S.me.mid) return 1e9; const i = (S.tags || []).findIndex(t => t.name === e.title); return i < 0 ? 1e9 : i; };
const WD = ["日", "月", "火", "水", "木", "金", "土"];
const VIS = { all: "家族みんな", adults: "大人だけ", self: "自分だけ", pick: "えらぶ" };
const ROLE = { host: "ホスト", adult: "大人", child: "子ども" };
/* 通知の「何分前」(v=11〜)。Worker(worker/notify.js)と同じ */
const TIMED = [["none", "なし"], ["0", "その時間"], ["5", "5分前"], ["10", "10分前"], ["30", "30分前"], ["60", "1時間前"], ["120", "2時間前"], ["p21", "前の日の21時"]];
const ALLDAY = [["none", "なし"], ["d7", "その日の7時"], ["p21", "前の日の21時"]];
const NOTIFY0 = { a: true, b: true, c: true, morning: "07:00", defTimed: "30", defAllDay: "p21", ev: {} };

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const dayLabel = s => { const d = parse(s); return `${d.getMonth() + 1}月${d.getDate()}日(${WD[d.getDay()]})`; };

const S = {
  me: null,        // { uid, mid, role }
  fam: null,       // config/family
  events: [],
  month: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(),
  sel: ymd(new Date()),
  stop: [],        // 見張りを止める関数
  open: new Set(), // まだ登録していない人(家族の設定で使う)
  tags: [],        // 自分のタグ
  ical: { feeds: [], done: {} },   // iPhone から取りこむ(本人だけ)
  notify: { ...NOTIFY0 },          // 通知の設定(本人だけ)
  tagMode: null,   // タグをえらんでいるとき { id: タグの id, added: { 日にち: { id, data } }, busy: Set }(v=15〜)
};
/* 通知を押して開いたときは、その日を出す(?d=YYYY-MM-DD) */
(() => {
  const d = new URLSearchParams(location.search).get("d");
  if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) { S.sel = d; const x = parse(d); S.month = new Date(x.getFullYear(), x.getMonth(), 1); history.replaceState(null, "", location.pathname); }
})();
const members = () => S.fam?.members || {};
const mem = mid => members()[mid];
const isAdult = role => role === "host" || role === "adult";
const isHost = () => !!S.me && S.fam?.hostUid === S.me.uid;
const myRole = () => mem(S.me?.mid)?.role;
const isChild = () => myRole() === "child";
/* 「大人だけ」のかわりに出す名前(自分以外の大人) */
const adultsLabel = () => Object.entries(members()).filter(([id, m]) => id !== S.me?.mid && isAdult(m.role)).map(([, m]) => m.name).join("・") || "大人だけ";

/* ---------- ちょっとした知らせ ---------- */
let toastT;
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2600);
}
function errMsg(e) {
  const c = e?.code || e?.message || "";
  if (/bad-login|invalid-credential|wrong-password|user-not-found|invalid-email/.test(c)) return "名前かパスワードがちがいます";
  if (/weak-password/.test(c)) return "パスワードは6文字以上にしてください";
  if (/too-many-requests/.test(c)) return "何回もまちがえたので、少し待ってからやり直してください";
  if (/network|unavailable/.test(c)) return "つながりません。電波のいい所でやり直してください";
  if (/claim-failed/.test(c)) return "登録できませんでした。もう一度やり直すか、ホストに聞いてください(" + c.replace("claim-failed:", "") + ")";
  if (/setup-failed/.test(c)) return "設定できませんでした。もう家族の設定がされているか、Firebase にルールがまだ貼られていません(" + c.replace("setup-failed:", "") + ")";
  if (/same-name/.test(c)) return "同じ名前の人がもういます";
  if (/permission/.test(c)) return "この操作はできません";
  if (/ical-fetch:404/.test(c)) return "カレンダーが見つかりません。iPhone で「公開カレンダー」がオンになっているか見てください";
  if (/ical-fetch|ical-bad|Failed to fetch|Load failed|NetworkError/.test(c)) return "iPhone のカレンダーが読めませんでした。電波のいい所で、もう一度やってみてください";
  return "うまくいきませんでした(" + c + ")";
}

/* ---------- 下から出る画面(シート)。Android の戻るボタンで閉じる ---------- */
function openSheet(html, onReady) {
  const sh = $("sheet");
  sh.innerHTML = `<div class="sheet-in">${html}</div>`;
  sh.hidden = false;
  document.body.classList.add("noscroll");
  if (!history.state?.sheet) history.pushState({ sheet: 1 }, "");
  onReady && onReady(sh);
}
function closeSheet(fromPop) {
  const sh = $("sheet");
  if (sh.hidden) return;
  sh.hidden = true; sh.innerHTML = "";
  document.body.classList.remove("noscroll");
  if (!fromPop && history.state?.sheet) history.back();
}
addEventListener("popstate", () => closeSheet(true));

/* パスワードの欄と「見る」ボタン(押すと文字が見える・もう一度押すと隠す) */
function pwBox(id, ac) {
  return `<span class="pw"><input id="${id}" type="password" autocomplete="${ac}" minlength="${ac === "new-password" ? 6 : 1}" required><button type="button" class="eye" data-eye="${id}" aria-label="パスワードを見る">👁</button></span>`;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-eye]"); if (!b) return;
  const i = $(b.dataset.eye), show = i.type === "password";
  i.type = show ? "text" : "password";
  b.classList.toggle("on", show); b.setAttribute("aria-label", show ? "パスワードを隠す" : "パスワードを見る");
});

/* ---------- ログインの画面 ---------- */
function showLogin(msg) {
  stopWatch();
  document.body.classList.remove("tagmode");
  $("app").innerHTML = `<div class="login">
<h1>📅 カレンダー</h1>
<form id="lf" class="card">
<label>名前<input id="ln" autocomplete="username" required></label>
<label>パスワード${pwBox("lp", "current-password")}</label>
<button class="main" id="lb">ログイン</button>
<p class="err" id="le">${esc(msg || "")}</p>
</form>
<div class="card first" id="first" hidden><div class="lbl">はじめて使う人は、自分の名前を押してね</div><div class="names" id="names"></div></div>
<p class="small" id="setupP" hidden><a href="#" id="setup">はじめての設定(ホストになる)</a></p>
</div>`;
  // まだ登録していない人の名前(ホストが用意した人)
  S.stop.push(F.watchOpen(list => {
    if (!$("names")) return;
    list.sort((a, b) => a.name.localeCompare(b.name, "ja"));
    $("first").hidden = !list.length;
    $("names").innerHTML = list.map(o => `<button type="button" class="sub" data-mid="${esc(o.mid)}">${esc(o.name)}</button>`).join("");
    $("names").querySelectorAll("[data-mid]").forEach(b => b.onclick = () => showClaim(b.dataset.mid, b.textContent));
  }));
  // 家族がまだないときだけ「はじめての設定」を出す
  F.isReady().then(r => { if ($("setupP")) $("setupP").hidden = r; });
  $("lf").onsubmit = async e => {
    e.preventDefault();
    $("lb").disabled = true; $("le").textContent = "";
    try { await F.login($("ln").value, $("lp").value); }
    catch (x) { $("le").textContent = errMsg(x); $("lb").disabled = false; }
  };
  $("setup").onclick = e => { e.preventDefault(); showSetup(); };
}

function colorPick(name, sel) {
  return `<div class="colors">${COLORS.map(c => `<label><input type="radio" name="${name}" value="${c}" ${c === sel ? "checked" : ""}><span style="background:${c}"></span></label>`).join("")}</div>`;
}

function showSetup() {
  $("app").innerHTML = `<div class="login">
<h1>📅 はじめての設定</h1>
<form id="sf" class="card">
<p class="small">あなたがホストになります。ほかの家族の名前とパスワードは、このあと「家族の設定」で作ります。</p>
<label>あなたの名前<input id="sn" maxlength="12" required></label>
<label>パスワード(6文字以上)${pwBox("sp", "new-password")}</label>
<label>もう一度${pwBox("sp2", "new-password")}</label>
<div class="lbl">あなたの色</div>${colorPick("sc", COLORS[0])}
<button class="main" id="sb">作る</button>
<p class="err" id="se"></p>
</form>
<p class="small"><a href="#" id="back">← ログインにもどる</a></p>
</div>`;
  $("back").onclick = e => { e.preventDefault(); showLogin(); };
  $("sf").onsubmit = async e => {
    e.preventDefault();
    if ($("sp").value !== $("sp2").value) { $("se").textContent = "パスワードが同じではありません"; return; }
    $("sb").disabled = true; $("se").textContent = "";
    // 設定が終わるまで、ログインの見張りを待たせる(家族を書く前に「メンバーではない」と判断してしまうため)
    setupBusy = true;
    try {
      await F.setupFamily($("sn").value, $("sp").value, document.querySelector("input[name=sc]:checked").value);
      setupBusy = false; start(F.auth.currentUser);
    } catch (x) { setupBusy = false; $("se").textContent = errMsg(x); $("sb").disabled = false; }
  };
}

/* 自分で登録する(はじめて使う人) */
function showClaim(mid, name) {
  stopWatch();
  $("app").innerHTML = `<div class="login">
<h1>📅 ${esc(name)}さん</h1>
<form id="cf" class="card">
<p class="small">パスワードを決めてね。次からは、名前とこのパスワードでログインします。</p>
<label>パスワード(6文字以上)${pwBox("cp", "new-password")}</label>
<label>もう一度${pwBox("cp2", "new-password")}</label>
<button class="main" id="cb">登録</button>
<p class="err" id="ce"></p>
</form>
<p class="small"><a href="#" id="back">← もどる</a></p>
</div>`;
  $("back").onclick = e => { e.preventDefault(); showLogin(); };
  $("cf").onsubmit = async e => {
    e.preventDefault();
    if ($("cp").value !== $("cp2").value) { $("ce").textContent = "パスワードが同じではありません"; return; }
    $("cb").disabled = true; $("ce").textContent = "";
    setupBusy = true;   // 登録が終わるまで、ログインの見張りを待たせる
    try { await F.claim(mid, $("cp").value); setupBusy = false; start(F.auth.currentUser); }
    catch (x) { setupBusy = false; $("ce").textContent = errMsg(x); $("cb").disabled = false; }
  };
}

/* ---------- ログインしたあと ---------- */
function stopWatch() { S.stop.forEach(f => { try { f(); } catch (e) { } }); S.stop = []; }

async function start(user) {
  stopWatch();
  $("app").innerHTML = `<p class="loading">読みこみ中…</p>`;
  const me = await F.loadMe(user.uid);
  if (!me) { await F.logout(); showLogin("この家族のメンバーではありません。ホストに聞いてください"); return; }
  S.me = { uid: user.uid, mid: me.mid };
  S.tagMode = null;
  let upgraded = false;
  S.fam = null; S.events = []; S.evReady = false; S.syncBusy = false; S.syncStop = false;
  const onErr = e => { console.warn(e); toast(errMsg(e)); };
  S.stop.push(F.watchFamily(f => {
    S.fam = f;
    if (f && !f.members?.[S.me.mid]) { F.logout(); return; }   // 外された
    // v=3 までに作ったホストは、いまの形にそろえる(1回だけ)
    if (f && !upgraded && isHost()) { upgraded = true; F.upgradeHost(S.me.mid, f.members[S.me.mid]).catch(e => console.warn(e)); }
    render();
    syncViewers();
  }, e => {
    // 外された・パスワードを作り直された(前のアカウント)ときは、読めなくなるのでログアウト
    if (/permission/.test(e?.code || "")) { F.logout().then(() => showLogin("ログインし直してください")); return; }
    onErr(e);
  }));
  S.stop.push(F.watchEvents(S.me.mid, list => { S.events = list; S.evReady = true; render(); syncViewers(); }, onErr));
  S.stop.push(F.watchOpen(list => { S.open = new Set(list.map(o => o.mid)); }));
  S.stop.push(F.watchTags(S.me.mid, list => { S.tags = list; render(); }));
  S.stop.push(F.watchIcal(S.me.mid, d => { S.ical = d; }));
  S.stop.push(F.watchNotify(S.me.mid, d => { S.notify = { ...NOTIFY0, ...(d || {}), ev: d?.ev || {} }; }));
  // このスマホで通知を受けているなら、トークンを新しくしておく(変わることがある)
  if (F.pushMid() === S.me.mid && window.Notification?.permission === "granted") F.pushOn(S.me.mid, deviceName()).catch(e => console.warn(e));
  F.onPush((n, o) => { if (n.title) toast(n.title + (n.body ? "  " + n.body.split("\n")[0] : "")); }).then(f => S.stop.push(f));
}

/* ---------- 通知の「何分前」(v=11〜) ---------- */
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const deviceName = () => isIos() ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : "PC";
const remindDef = allDay => allDay ? S.notify.defAllDay : S.notify.defTimed;
const remindOk = (code, allDay) => (allDay ? ALLDAY : TIMED).some(([k]) => k === code);
/* その予定の、自分への通知(えらんでいなければ、はじめの値) */
function remindOf(e) {
  const c = e?.id ? S.notify.ev[e.id] : undefined;
  return c != null && remindOk(c, !!e.allDay) ? c : remindDef(!!e?.allDay);
}
const remindOpts = (allDay, v) => (allDay ? ALLDAY : TIMED).map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${t}</option>`).join("");
const bellRow = (id, allDay, v) => `<div class="bell"><b>🔔 あなたへの通知</b><select id="${id}">${remindOpts(allDay, v)}</select></div>`;
/* えらんだ「何分前」をしまう(はじめの値と同じなら、しまわない) */
async function saveRemind(id, allDay, code) {
  const cur = S.notify.ev[id];
  const want = code === remindDef(allDay) ? null : code;
  if ((cur ?? null) === want) return;
  await F.setRemind(S.me.mid, id, want);
}

let setupBusy = false;
F.watchAuth(user => {
  if (setupBusy) return;
  closeSheet();
  if (user) start(user); else { S.me = null; showLogin(); }
});

/* ---------- カレンダー ---------- */
function eventsOn(day) {
  // v=19〜: 自分の予定で名前がタグと同じものは、タグの順でいちばん上(家族の予定は時間順のまま)
  // 何日もつづく予定の2日目から(時間が決まっていない)は、終日の予定と同じに並べる
  const whole = e => e.allDay || (!!e.endDate && day > e.date);
  return S.events.filter(e => occursOn(e, day)).sort((a, b) =>
    (tagRank(a) - tagRank(b)) || (whole(b) - whole(a)) || (whole(a) ? 0 : (a.start || "").localeCompare(b.start || "")) || (a.title || "").localeCompare(b.title || ""));
}

/* ---------- 何日もつづく予定・くり返す予定(v=9〜) ---------- */
const RP = { day: "毎日", week: "毎週", month: "毎月", year: "毎年" };
const md = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const weekDays = e => (e.days?.length ? e.days : [parse(e.date).getDay()]).map(Number);
/* その日に出る予定か */
function occursOn(e, day) {
  if (e.endDate) return day >= e.date && day <= e.endDate;
  if (!RP[e.repeat]) return e.date === day;
  if (day < e.date || (e.until && day > e.until) || (e.skip || []).includes(day)) return false;
  const a = parse(e.date), b = parse(day);
  if (e.repeat === "day") return true;
  if (e.repeat === "week") return weekDays(e).includes(b.getDay());
  if (e.repeat === "month") return a.getDate() === b.getDate();
  return a.getDate() === b.getDate() && a.getMonth() === b.getMonth();   // year
}
/* 「毎週 火・木」など */
function repeatLabel(e) {
  if (!RP[e.repeat]) return "";
  const d = parse(e.date);
  const how = e.repeat === "week" ? "毎週 " + [...weekDays(e)].sort().map(i => WD[i]).join("・")
    : e.repeat === "month" ? `毎月 ${d.getDate()}日`
    : e.repeat === "year" ? `毎年 ${d.getMonth() + 1}月${d.getDate()}日` : "毎日";
  return how;
}
const repeatSpan = e => `${md(e.date)}から${e.until ? md(e.until) + "まで" : ""}`;
/* 予定の日にちと時間(予定を見る画面) */
function whenText(e) {
  if (e.endDate) return e.allDay ? `${dayLabel(e.date)} 〜 ${dayLabel(e.endDate)}(終日)`
    : `${dayLabel(e.date)} ${e.start || ""} 〜 ${dayLabel(e.endDate)} ${e.end || ""}`.trim();
  if (RP[e.repeat]) return `🔁 ${repeatLabel(e)} ${timeLabel(e)}(${repeatSpan(e)})`;
  return `${dayLabel(e.date)} ${timeLabel(e)}`;
}
/* 一覧の小さい字(何日もつづく・くり返し) */
const spanNote = e => e.endDate ? `${md(e.date)}〜${md(e.endDate)}` : RP[e.repeat] ? "🔁 " + repeatLabel(e) : "";
const colorOf = mid => mem(mid)?.color || "#aaa";
const nameOf = mid => mem(mid)?.name || "(いない人)";
/* 名前の1文字目(v=13〜) */
const iniOf = mid => Array.from((mem(mid)?.name || "?").trim())[0] || "?";
const ini = (mid, cls, bg) => `<i class="ini${cls ? " " + cls : ""}" style="background:${bg || colorOf(mid)}">${esc(iniOf(mid))}</i>`;
/* 予定の〇の色: 自分の予定はえらんだ色(なければ自分の色)、ほかの人の予定はその人の色(v=14〜) */
const evColor = e => (e.author === S.me.mid && evHex(e.color)) || colorOf(e.author);
/* 色がいくつかあるときは、〇を同じ大きさに分ける(v=14〜) */
const splitBg = cols => cols.length < 2 ? cols[0] : `conic-gradient(${cols.map((c, i) => `${c} ${i * 100 / cols.length}% ${(i + 1) * 100 / cols.length}%`).join(",")})`;
/* 予定の色をえらぶ欄 */
function evColorPick(name, sel) {
  const me = S.me.mid;
  return `<div class="colors evc">${EVC.map(([k, t, h]) => `<label><input type="radio" name="${name}" value="${k}" ${k === (sel || "") ? "checked" : ""}>${k ? `<span style="background:${h}"></span>` : `<span class="ini" style="background:${colorOf(me)}">${esc(iniOf(me))}</span>`}<small>${t}</small></label>`).join("")}</div>`;
}
const pickedColor = name => (document.querySelector(`input[name="${name}"]:checked`) || {}).value || "";

function visLabel(e) {
  if (e.vis === "all" || isChild()) return "";   // 子どもには見せる相手のしるしを出さない
  if (e.vis === "self") return "🔒 自分だけ";
  const others = (e.viewers || []).filter(v => v !== e.author).map(nameOf);
  return "👀 " + [nameOf(e.author), ...others].join("・");
}
/* 見せる相手 → 見せる人の番号(子どもはいつも家族みんな) */
function viewersFor(vis, picks) {
  const all = Object.keys(members());
  if (isChild()) vis = "all";
  let v;
  if (vis === "all") v = all;
  else if (vis === "adults") v = all.filter(id => isAdult(mem(id).role));
  else if (vis === "self") v = [S.me.mid];
  else v = [S.me.mid, ...(picks || []).filter(id => mem(id))];
  return [...new Set([S.me.mid, ...v])];
}
/* 見る人を今の家族にそろえる(v=20〜)
   「家族みんな」は書いたときの家族、「大人だけ」は書いたときの大人を viewers に入れている。
   そのため、あとから足した人には前の予定が見えなかった。アプリを開いたとき(家族が変わったときも)、
   自分が書いた「家族みんな」「大人だけ」の予定を、いまの家族(大人)にそろえる。外した人は消す。
   直せるのは書いた本人だけ(ルール)なので、それぞれが自分の予定を直す。家族への通知(feed)は書かない */
function viewersNow(e) {
  if (e.vis !== "all" && e.vis !== "adults") return null;
  const all = Object.keys(members());
  const v = e.vis === "all" ? all : all.filter(id => isAdult(mem(id).role));
  return [...new Set([S.me.mid, ...v])];
}
async function syncViewers() {
  if (!S.me || !S.fam || !S.evReady || S.syncBusy || S.syncStop) return;
  if (!mem(S.me.mid)) return;
  const fix = [];
  for (const e of S.events) {
    if (e.author !== S.me.mid) continue;
    const want = viewersNow(e); if (!want) continue;
    const have = new Set(e.viewers || []);
    if (want.length === have.size && want.every(id => have.has(id))) continue;
    fix.push([e.id, want]);
  }
  if (!fix.length) return;
  S.syncBusy = true;
  try { await F.fixViewers(fix); }
  catch (e) { console.warn("見る人をそろえられませんでした", e); S.syncStop = true; }   // 失敗したら、この回はもうしない(くり返さない)
  finally { S.syncBusy = false; }
}
/* 時間。day をつけると、何日もつづく予定は「10:00〜」「つづき」「〜15:00」 */
function timeLabel(e, day) {
  if (e.allDay) return "終日";
  if (e.endDate && day) {
    if (day === e.date) return (e.start || "") + "〜";
    if (day === e.endDate) return "〜" + (e.end || "");
    if (day > e.date && day < e.endDate) return "つづき";
  }
  return (e.start || "") + (e.end ? "〜" + e.end : "");
}

/* ---------- カレンダーの画面(v=15〜) ----------
   - 1画面目: 「カレンダー + タグ(2段・横スクロール)」でちょうど1画面。マスは画面に合わせてのびる(66px より小さくしない)
     マスにみんなの予定の名前(4つまで。前に書いた人の〇。v=17〜。前は自分の予定の名前+家族の〇)
   - タグを先に押す →「えらんだ状態」(S.tagMode)。日にちを押すと、すぐその日に入る(何日でも)。同じ日をもう一度押すと、いま入れた分を消す
   - タグをえらんでいないときに日にちを押すと、下へするっと動いて「タグ → 日にち → その日の予定」
   - 下の画面のときは、左下に小さいカレンダー、右下に ▲(カレンダーに戻る)と ＋ */
const MAX_CHIPS = 4;
/* マスが低くて予定の名前が入りきらないときは、下からへらして「+数」にする(v=17〜) */
function fitChips() {
  document.querySelectorAll(".grid .d").forEach(d => {
    const box = d.querySelector(".chips"); if (!box) return;
    const n = +d.dataset.n, bottom = () => d.getBoundingClientRect().bottom - 3;
    // +数は右上にあるので、名前の最後で見る(v=18〜)
    const over = () => { const l = box.querySelector(":scope>i:last-of-type"); return l && l.getBoundingClientRect().bottom > bottom(); };
    if (!over()) return;
    let b = box.querySelector("b");
    while (over() && box.querySelectorAll(":scope>i").length > 1) {
      const is = box.querySelectorAll(":scope>i"); is[is.length - 1].remove();
      if (!b) { b = document.createElement("b"); box.append(b); }
      b.textContent = "+" + (n - box.querySelectorAll(":scope>i").length);
    }
  });
}
let gridVis = true;   // カレンダーが見えているか。作り直すときにちらつかないよう、前の状態を覚える

/* 月のマス(大きいカレンダーと小さいカレンダーで使う)。5週で足りる月は5週 */
function monthDays(m) {
  const y = m.getFullYear(), mo = m.getMonth(), first = new Date(y, mo, 1 - m.getDay()), out = [];
  for (let i = 0; i < 42; i++) {
    out.push(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
    if (i === 34 && new Date(y, mo, 1 - m.getDay() + 35).getMonth() !== mo) break;
  }
  return out;
}
const dayCls = (d, mo, k, today) => [d.getMonth() !== mo && "out", k === today && "today", k === S.sel && "sel",
  (d.getDay() === 0 || holidayName(k)) && "sun", d.getDay() === 6 && !holidayName(k) && "sat"].filter(Boolean);

function render() {
  if (!S.me || !S.fam) return;
  if (S.drag) { S.dirty = true; return; }   // タグをずらしているあいだは、あとで描きなおす
  const m = S.month, y = m.getFullYear(), mo = m.getMonth();
  const today = ymd(new Date());
  const tm = tagModeTag();
  if (S.tagMode && !tm) endTagMode();   // えらんでいたタグが消された
  document.body.classList.toggle("tagmode", !!tagModeTag());   // タグをえらんでいるあいだは、知らせを上に出す(帯にかぶらないように)
  const days = monthDays(m);
  const cells = days.map(d => {
    const k = ymd(d), evs = eventsOn(k), hol = holidayName(k);
    // v=17〜: みんなの予定の名前(4つまで)。前に書いた人の〇。入りきらないときは fitChips() でへらして「+数」
    const chips = evs.slice(0, MAX_CHIPS).map(e => `<i style="--c:${evColor(e)}">${ini(e.author)}${esc(e.title)}</i>`).join("") + (evs.length > MAX_CHIPS ? `<b>+${evs.length - MAX_CHIPS}</b>` : "");
    return `<button class="${["d", ...dayCls(d, mo, k, today)].join(" ")}" data-d="${k}" data-n="${evs.length}"${hol ? ` title="${hol}"` : ""}><span class="n">${d.getDate()}</span><span class="chips">${chips}</span></button>`;
  }).join("");
  const meM = mem(S.me.mid) || {};
  const list = eventsOn(S.sel);
  const hol = holidayName(S.sel);
  // 作り直す前の、スクロールの位置(ページ・タグの横)
  const sy = scrollY, sx = $("tags")?.scrollLeft || 0;
  const anchor = !gridVis && $("tags") ? $("tags").getBoundingClientRect().top : null;   // 下の画面にいるときは、タグの位置を動かさない(月が変わってマスの高さが変わっても)
  $("app").innerHTML = `
<div class="scr" style="--rows:${days.length / 7}">
<header class="top">
 <button class="nav" id="prev" aria-label="前の月">‹</button>
 <button class="ym" id="ym">${y}年${mo + 1}月</button>
 <button class="nav" id="next" aria-label="次の月">›</button>
 <button class="who" id="who"><i style="background:${meM.color || "#aaa"}"></i>${esc(meM.name || "")}</button>
</header>
<div class="week">${WD.map((w, i) => `<span class="${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${w}</span>`).join("")}</div>
<div class="gridw">
 <div class="grid" id="grid">${cells}</div>
 ${tm ? `<div class="tagbar"><span>日にちを押すと「<b>${esc(tm.name)}</b>」が入ります</span><button id="tagend">おわる</button></div>` : ""}
</div>
<div class="tags" id="tags">${S.tags.map((t, i) => `<button class="tag${tm && t.id === tm.id ? " on" : ""}" data-tag="${i}" style="--tc:${evHex(t.color) || colorOf(S.me.mid)}">${evHex(t.color) ? `<i class="dot" style="background:${evHex(t.color)};margin:0"></i>` : "🏷"} ${esc(t.name)}${t.allDay ? "" : `<small>${esc(t.start)}${t.end ? "〜" + esc(t.end) : ""}</small>`}</button>`).join("")}<button class="tag new" id="tagset">${S.tags.length ? "＋" : "🏷 タグを作る"}</button></div>
</div>
<section class="day" id="day">
 <h2 id="dh">${dayLabel(S.sel)}${hol ? ` <span class="hol">${hol}</span>` : ""}</h2>
 ${list.length ? `<ul class="evs">${list.map(e => `<li data-id="${e.id}" style="--c:${colorOf(e.author)}">
  ${ini(e.author, "big", evColor(e))}<span class="nm" style="color:${colorOf(e.author)}">${esc(nameOf(e.author))}</span><span class="t">${esc(timeLabel(e, S.sel))}</span>
  <span class="ti">${esc(e.title)}</span>
  <span class="by">${esc(spanNote(e))}${visLabel(e) ? ` <em>${esc(visLabel(e))}</em>` : ""}</span>
 </li>`).join("")}</ul>` : `<p class="empty">予定はありません</p>`}
 <button class="addday" id="addday">＋ この日に予定を書く</button>
</section>
${miniCal()}
<button class="upfab${gridVis ? " hide" : ""}" id="up" aria-label="カレンダーに戻る">▲</button>
<button class="fab" id="add" aria-label="予定を書く">＋</button>`;
  scrollTo(0, sy); $("tags").scrollLeft = sx;
  if (anchor != null) scrollBy(0, $("tags").getBoundingClientRect().top - anchor);
  const goMonth = n => { S.month = new Date(S.month.getFullYear(), S.month.getMonth() + n, 1); render(); };
  $("prev").onclick = () => goMonth(-1);
  $("next").onclick = () => goMonth(1);
  $("ym").onclick = () => { const t = new Date(); S.month = new Date(t.getFullYear(), t.getMonth(), 1); S.sel = ymd(t); render(); };
  $("grid").onclick = e => {
    const b = e.target.closest("[data-d]"); if (!b) return;
    if (S.tagMode) { tagDay(b.dataset.d); return; }   // タグをえらんでいるときは、その日に入れる(下には動かない)
    pickDay(b.dataset.d);
    scrollToDay(true);
  };
  document.querySelectorAll(".evs li").forEach(li => li.onclick = () => {
    const ev = S.events.find(x => x.id === li.dataset.id); if (!ev) return;
    ev.author === S.me.mid && RP[ev.repeat] ? repeatMenu(ev, S.sel) : showEvent(ev);   // v=19〜 自分の予定も、まず見る画面
  });
  $("add").onclick = () => editEvent(null);
  $("addday").onclick = () => editEvent(null);
  $("up").onclick = () => scrollTo({ top: 0, behavior: "smooth" });
  $("who").onclick = showMenu;
  $("tagset").onclick = showTags;
  if (tm) $("tagend").onclick = () => { endTagMode(); render(); };
  document.querySelectorAll("[data-tag]").forEach(b => b.onclick = () => { if (Date.now() - (S.noTap || 0) < 500) return; tagTap(+b.dataset.tag); });
  wireTagDrag();
  swipe($("grid"), goMonth);
  miniWire(goMonth);
  watchGrid();
  fitChips();
}

/* えらぶ日をかえる(ちがう月の日なら、その月にする) */
function pickDay(k) {
  S.sel = k;
  const d = parse(k); S.month = new Date(d.getFullYear(), d.getMonth(), 1);
  render();
}
/* 下の画面(タグ → 日にち → その日の予定)まで動く */
function scrollToDay(smooth) {
  const t = $("tags"); if (!t) return;
  scrollTo({ top: t.getBoundingClientRect().top + scrollY - 6, behavior: smooth ? "smooth" : "auto" });
}

/* カレンダーが見えなくなったら、小さいカレンダーと ▲ を出す
   (IntersectionObserver だと、ゆっくりスクロールしたときに「見えた」を取りこぼすので、スクロールのたびに見る) */
function watchGrid() {
  const g = $("grid"); if (!g) return;
  const n = g.lastElementChild?.querySelector(".n");
  const on = (n || g).getBoundingClientRect().bottom > 0;   // 最後の段の日にちの数字が見えていれば「見えている」
  if (on === gridVis && $("up")?.classList.contains("hide") === on) return;
  gridVis = on;
  $("up")?.classList.toggle("hide", on); $("mcal")?.classList.toggle("hide", on);
}
let gridTick = false;
addEventListener("scroll", () => { if (gridTick) return; gridTick = true; requestAnimationFrame(() => { gridTick = false; watchGrid(); }); }, { passive: true });
let fitT;
addEventListener("resize", () => {
  watchGrid();
  clearTimeout(fitT); fitT = setTimeout(() => { if ($("grid") && gridVis) render(); }, 250);   // マスの高さが変わったら、入る予定の数を数え直す
});

/* 左右にスワイプで月をかえる */
function swipe(el, go) {
  let x0 = null, y0 = 0;
  el.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener("touchend", e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  });
}

/* ---------- 小さいカレンダー(下の画面の左下。v=15〜) ---------- */
function miniCal() {
  const m = S.month, mo = m.getMonth(), today = ymd(new Date());
  const cells = monthDays(m).map(d => {
    const k = ymd(d), evs = eventsOn(k);
    const ids = new Set(evs.map(e => e.author));
    const who = [...Object.keys(members()).filter(id => ids.has(id)), ...[...ids].filter(id => !mem(id))];
    return `<button class="${dayCls(d, mo, k, today).join(" ")}" data-md="${k}"><b>${d.getDate()}</b><em>${who.map(a => `<i style="background:${colorOf(a)}"></i>`).join("")}</em></button>`;
  }).join("");
  return `<div class="mcal${gridVis ? " hide" : ""}" id="mcal">
<div class="mh"><button id="mprev" aria-label="前の月">‹</button><span>${m.getFullYear()}年${mo + 1}月</span><button id="mnext" aria-label="次の月">›</button></div>
<div class="mw">${WD.map((w, i) => `<span class="${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${w}</span>`).join("")}</div>
<div class="mg" id="mg">${cells}</div></div>`;
}
function miniWire(go) {
  $("mprev").onclick = () => go(-1);
  $("mnext").onclick = () => go(1);
  $("mg").onclick = e => {
    const b = e.target.closest("[data-md]"); if (!b) return;
    pickDay(b.dataset.md);   // その日の予定に切りかえて、下の画面のまま
    scrollToDay(false);
  };
  swipe($("mcal"), go);
}

/* ---------- タグの並びを長押しでずらす(v=19〜。カレンダーの下のタグだけ) ----------
   0.5秒長押し → ふるえて(Android)指についてくる → ほかのタグがよける → はなした所に入る(自分のタグの並びを保存)
   長押しの前に指が動いたら、ふつうの横スクロール。長押しして動かさずにはなしたら、何もしない */
const LONG_PRESS = 500;
const tagOrder = () => [...$("tags").querySelectorAll("[data-tag]")].map(b => +b.dataset.tag);
function wireTagDrag() {
  const box = $("tags"); if (!box) return;
  box.oncontextmenu = e => { if (e.target.closest("[data-tag]")) e.preventDefault(); };
  let wait = null;   // 長押しを待っているあいだ { timer, x, y }
  box.addEventListener("touchstart", e => {
    const b = e.target.closest("[data-tag]");
    if (!b || e.touches.length > 1 || S.drag) return;
    const t = e.touches[0];
    wait = { x: t.clientX, y: t.clientY, timer: setTimeout(() => { wait = null; dragStart(b, t.clientX, t.clientY); }, LONG_PRESS) };
  }, { passive: true });
  box.addEventListener("touchmove", e => {
    const t = e.touches[0];
    if (S.drag) { e.preventDefault(); dragMove(t.clientX, t.clientY); return; }
    if (wait && Math.hypot(t.clientX - wait.x, t.clientY - wait.y) > 8) { clearTimeout(wait.timer); wait = null; }   // ふつうのスクロール
  }, { passive: false });
  const end = () => { if (wait) { clearTimeout(wait.timer); wait = null; } if (S.drag) dragEnd(); };
  box.addEventListener("touchend", end);
  box.addEventListener("touchcancel", end);
}
function dragStart(el, x, y) {
  const r = el.getBoundingClientRect();
  S.drag = { el, box: $("tags"), ox: x - r.left, oy: y - r.top, x, y, from: tagOrder(), raf: 0 };
  try { navigator.vibrate?.(30); } catch (_) {}
  el.classList.add("lift");
  dragPlace();
  const loop = () => {   // はしに持っていくと、自動で横にスクロール
    const d = S.drag; if (!d) return;
    const br = d.box.getBoundingClientRect(), edge = 40;
    const v = d.x < br.left + edge ? -6 : d.x > br.right - edge ? 6 : 0;
    if (v) { const s = d.box.scrollLeft; d.box.scrollLeft += v; if (d.box.scrollLeft !== s) { dragHit(); dragPlace(); } }
    d.raf = requestAnimationFrame(loop);
  };
  S.drag.raf = requestAnimationFrame(loop);
}
function dragMove(x, y) { const d = S.drag; d.x = x; d.y = y; dragHit(); dragPlace(); }
/* 指の下のタグを見つけて、そこへ入れる(よける動きつき)。位置はずらす前の場所(offset)で見る */
function dragHit() {
  const d = S.drag, br = d.box.getBoundingClientRect();
  const others = [...d.box.querySelectorAll("[data-tag]")].filter(b => b !== d.el);
  const hit = others.find(b => {
    const l = br.left + b.offsetLeft - d.box.scrollLeft, t = br.top + b.offsetTop;
    return d.x >= l && d.x <= l + b.offsetWidth && d.y >= t && d.y <= t + b.offsetHeight;
  });
  if (!hit) return;
  const all = [...d.box.querySelectorAll("[data-tag]")];
  const after = all.indexOf(hit) > all.indexOf(d.el);
  const before = new Map(others.map(b => [b, b.getBoundingClientRect()]));
  if (after) hit.after(d.el); else hit.before(d.el);
  others.forEach(b => {
    const a = before.get(b), n = b.getBoundingClientRect(), dx = a.left - n.left, dy = a.top - n.top;
    if (!dx && !dy) return;
    b.style.transition = "none"; b.style.transform = `translate(${dx}px,${dy}px)`;
    b.offsetWidth;   // いったん前の場所に置いてから、するっと動かす
    b.style.transition = "transform .18s"; b.style.transform = "";
  });
}
function dragPlace() {
  const d = S.drag; d.el.style.transform = "";
  const n = d.el.getBoundingClientRect(), br = d.box.getBoundingClientRect();
  const top = Math.min(Math.max(d.y - d.oy, br.top + 1), br.bottom - n.height - 1);   // 上下はタグの欄の中だけ(切れないように)
  d.el.style.transform = `translate(${d.x - d.ox - n.left}px,${top - n.top}px) scale(1.04)`;
}
function dragEnd() {
  const d = S.drag; cancelAnimationFrame(d.raf);
  const order = tagOrder();
  d.el.classList.remove("lift"); d.el.style.transform = "";
  S.drag = null; S.noTap = Date.now();
  const changed = order.join() !== d.from.join();
  if (changed) {
    const list = order.map(i => S.tags[i]);
    S.tags = list;
    F.saveTags(S.me.mid, list).catch(() => toast("並びを保存できませんでした"));
  }
  if (changed || S.dirty) { S.dirty = false; render(); }
}

/* ---------- タグを先に押して、日にちに入れる(v=15〜) ---------- */
const tagModeTag = () => S.tagMode && S.tags.find(t => t.id === S.tagMode.id);
function endTagMode() { S.tagMode = null; }
function tagTap(i) {
  const t = S.tags[i]; if (!t) return;
  if (S.tagMode?.id === t.id) { endTagMode(); render(); return; }   // もう一度押すと、もとにもどる
  S.tagMode = { id: t.id, added: {}, busy: new Set() };
  render();
  if ($("grid").getBoundingClientRect().bottom < 40) scrollTo({ top: 0, behavior: "smooth" });   // 下の画面からなら、カレンダーまで戻る
}
/* えらんでいるタグを、その日に入れる。いま入れた日をもう一度押すと消す */
async function tagDay(k) {
  const md = S.tagMode, t = tagModeTag();
  if (!md || !t || md.busy.has(k)) return;
  md.busy.add(k);
  try {
    const had = md.added[k];
    if (had) {
      await F.removeEvent(had.id, S.events.find(e => e.id === had.id) || had.data);
      delete md.added[k];
      toast(`${dayLabel(k)}の「${t.name}」を消しました`);
    } else {
      const r = await quickAdd(t, k);
      if (r) md.added[k] = r;
    }
  } catch (x) { toast(errMsg(x)); }
  finally { md.busy.delete(k); }
}

/* ---------- 予定を見る。v=15〜 通知の欄はなし(家族の予定には通知を送らない)
   v=19〜 自分の予定も、まずここ(メモを読むだけで直す画面にならないように)。自分のなら「直す」「消す」 ---------- */
function showEvent(e) {
  const mine = e.author === S.me.mid;
  openSheet(`<h3>${ini(e.author, "big", evColor(e))}${esc(e.title)}</h3>
<p class="meta">${esc(whenText(e))}</p>
${e.memo ? `<p class="memo">${esc(e.memo)}</p>` : ""}
<p class="meta">書いた人: ${esc(nameOf(e.author))}${isChild() ? "" : `<br>見える人: ${esc(e.vis === "all" ? "家族みんな" : visLabel(e).replace(/^👀 /, ""))}`}</p>
${mine ? `<div class="btns"><button class="sub" id="x">閉じる</button><button class="del" id="xd">消す</button><button class="main" id="xe">直す</button></div>
<p class="err" id="xr"></p>`
  : `<p class="small">予定を直せるのは、書いた人だけです。</p>
<div class="btns"><button class="sub" id="x">閉じる</button></div>`}`, () => {
    $("x").onclick = () => closeSheet();
    if (!mine) return;
    $("xe").onclick = () => editEvent(e);
    $("xd").onclick = async () => {
      if (!confirm("この予定を消しますか？")) return;
      try { await F.removeEvent(e.id, e); closeSheet(); toast("消しました"); } catch (x) { $("xr").textContent = errMsg(x); }
    };
  });
}

/* くり返す予定を押したとき(自分の予定) */
function repeatMenu(e, day) {
  openSheet(`<h3>${ini(e.author, "big", evColor(e))}${esc(e.title)}</h3>
<p class="meta">${esc(dayLabel(day))} ${esc(timeLabel(e))}<br>🔁 ${esc(repeatLabel(e))}(${esc(repeatSpan(e))})</p>
${e.memo ? `<p class="memo">${esc(e.memo)}</p>` : ""}
<div class="menu">
<button class="sub" id="r1">この日だけ消す</button>
<button class="sub" id="r2">全部直す</button>
<button class="del" id="r3">全部消す</button>
<button class="sub" id="rx">やめる</button>
</div>
<p class="err" id="re"></p>`, () => {
    $("rx").onclick = () => closeSheet();
    $("r2").onclick = () => editEvent(e);
    $("r1").onclick = async () => {
      if (!confirm(`${dayLabel(day)}の「${e.title}」だけ消しますか？\n(ほかの日はそのままです)`)) return;
      const skip = [...new Set([...(e.skip || []), day])].sort().slice(-300);
      try { await F.saveEvent(e.id, { skip }, e); closeSheet(); toast("この日だけ消しました"); } catch (x) { $("re").textContent = errMsg(x); }
    };
    $("r3").onclick = async () => {
      if (!confirm(`「${e.title}」を全部消しますか？\n(くり返しの日が全部なくなります)`)) return;
      try { await F.removeEvent(e.id, e); closeSheet(); toast("消しました"); } catch (x) { $("re").textContent = errMsg(x); }
    };
  });
}

/* ---------- 予定を書く・直す ---------- */
function editEvent(e) {
  const child = isChild();
  const v = { title: "", color: "", date: S.sel, allDay: false, start: "", end: "", memo: "", vis: "all", viewers: [], endDate: "", repeat: "", days: [], until: "", skip: [], ...(e || {}) };
  const rp = RP[v.repeat] ? v.repeat : "";
  const wdays = rp === "week" ? weekDays(v) : [parse(v.date).getDay()];
  const others = Object.entries(members()).filter(([id]) => id !== S.me.mid);
  openSheet(`<h3>${e ? "予定を直す" : "予定を書く"}</h3>
<form id="ef">
<label>タイトル<input id="et" maxlength="100" required value="${esc(v.title)}"></label>
<div class="lbl">予定の色(あなたの画面だけ)</div>${evColorPick("ecol", v.color)}
<p class="small">家族の画面では、いつもあなたの色です。</p>
<div class="row"><label>日にち<input id="ed" type="date" required value="${esc(v.date)}"></label><label id="edl" ${v.endDate ? "" : "hidden"}>おわりの日<input id="ed2" type="date" value="${esc(v.endDate)}"></label></div>
<label class="chk"><input type="checkbox" id="emd" ${v.endDate ? "checked" : ""}> 何日もつづく</label>
<label class="chk"><input type="checkbox" id="ea" ${v.allDay ? "checked" : ""}> 終日</label>
<div class="row" id="etime"><label><span id="esl">はじまり</span><input id="es" type="time" step="60" value="${esc(v.start)}"></label><label><span id="eel">おわり</span><input id="ee" type="time" step="60" value="${esc(v.end)}"></label></div>
<label>くり返し<select id="er">${[["", "しない"], ["day", "毎日"], ["week", "毎週"], ["month", "毎月(同じ日)"], ["year", "毎年"]].map(([k, t]) => `<option value="${k}" ${k === rp ? "selected" : ""}>${t}</option>`).join("")}</select></label>
<div id="erb" ${rp ? "" : "hidden"}>
<div class="wd" id="ewd" ${rp === "week" ? "" : "hidden"}>${WD.map((w, i) => `<label><input type="checkbox" value="${i}" ${wdays.includes(i) ? "checked" : ""}><span class="${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${w}</span></label>`).join("")}</div>
<label class="chk"><input type="checkbox" id="eu" ${v.until ? "checked" : ""}> いつまでか決める</label>
<label id="eul" ${v.until ? "" : "hidden"}>いつまで<input id="eu2" type="date" value="${esc(v.until)}"></label>
</div>
<p class="small" id="erh"></p>
${bellRow("eb", !!v.allDay, e ? remindOf(e) : remindDef(!!v.allDay))}
<p class="small">通知は、あなたにだけ届きます(家族には届きません)。</p>
<label>メモ<textarea id="em" maxlength="1000" rows="3">${esc(v.memo)}</textarea></label>
${child ? "" : `<div class="lbl">見せる相手</div>
<div class="seg" id="ev">${Object.entries(VIS).map(([k, t]) => `<button type="button" data-v="${k}" class="${v.vis === k ? "on" : ""}">${esc(k === "adults" ? adultsLabel() : t)}</button>`).join("")}</div>
<div class="pick" id="ep" ${v.vis === "pick" ? "" : "hidden"}>${others.map(([id, m]) => `<label class="chk"><input type="checkbox" value="${id}" ${v.viewers.includes(id) ? "checked" : ""}><i class="dot" style="background:${m.color}"></i>${esc(m.name)}<small>${ROLE[m.role] || ""}</small></label>`).join("")}<p class="small">あなたにはいつも見えます。</p></div>
<p class="small" id="evh"></p>`}
<p class="err" id="ex"></p>
<div class="btns">${e ? `<button type="button" class="del" id="edel">消す</button>` : ""}<button type="button" class="sub" id="ec">やめる</button><button class="main" id="eok">保存</button></div>
</form>`, () => {
    let vis = child ? "all" : v.vis;
    const hint = () => { if ($("evh")) $("evh").textContent = { all: "家族みんなに見えます", adults: adultsLabel() + "とあなたに見えます", self: "あなただけに見えます", pick: "チェックした人とあなたに見えます" }[vis]; };
    let bellAll = !!v.allDay;
    const timeOn = () => {
      $("etime").hidden = $("ea").checked;
      if (bellAll !== $("ea").checked) { bellAll = $("ea").checked; $("eb").innerHTML = remindOpts(bellAll, remindDef(bellAll)); }   // 終日にしたら、えらべる時間をかえる
    };
    // 何日もつづく ⇔ くり返し は、どちらか1つだけ
    const spanOn = () => {
      const multi = $("emd").checked, rep = $("er").value;
      $("edl").hidden = !multi;
      if (multi && !$("ed2").value) { const d = parse($("ed").value || S.sel); d.setDate(d.getDate() + 1); $("ed2").value = ymd(d); }
      $("er").disabled = multi; $("emd").disabled = !!rep;
      $("erb").hidden = !rep; $("ewd").hidden = rep !== "week"; $("eul").hidden = !$("eu").checked;
      $("esl").textContent = multi ? "はじまり(1日目)" : "はじまり"; $("eel").textContent = multi ? "おわり(最後の日)" : "おわり";
      $("erh").textContent = multi ? "何日もつづく予定は、くり返せません" : rep ? "くり返す予定は、何日もつづく予定にできません" : "";
    };
    $("emd").onchange = spanOn; $("er").onchange = spanOn; $("eu").onchange = spanOn;
    $("ea").onchange = timeOn; timeOn(); spanOn(); hint();
    if (!child) $("ev").onclick = ev => {
      const b = ev.target.closest("[data-v]"); if (!b) return;
      vis = b.dataset.v;
      $("ev").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
      $("ep").hidden = vis !== "pick"; hint();
    };
    $("ec").onclick = () => closeSheet();
    if (e) $("edel").onclick = async () => {
      if (!confirm(RP[e.repeat] ? "くり返しの予定を全部消しますか？" : "この予定を消しますか？")) return;
      try { await F.removeEvent(e.id, e); closeSheet(); toast("消しました"); } catch (x) { $("ex").textContent = errMsg(x); }
    };
    $("ef").onsubmit = async ev => {
      ev.preventDefault();
      const viewers = viewersFor(vis, vis === "pick" ? [...$("ep").querySelectorAll("input:checked")].map(x => x.value) : []);
      if (vis === "pick" && viewers.length === 1) { $("ex").textContent = "見せる人を1人以上えらんでください(自分だけなら「自分だけ」)"; return; }
      const allDay = $("ea").checked;
      const start = allDay ? "" : $("es").value, end = allDay ? "" : $("ee").value;
      if (!allDay && !start) { $("ex").textContent = "はじまりの時間を入れてください(時間がなければ「終日」)"; return; }
      const date = $("ed").value;
      const endDate = $("emd").checked ? $("ed2").value : "";
      if ($("emd").checked && !endDate) { $("ex").textContent = "おわりの日を入れてください"; return; }
      if (endDate && endDate <= date) { $("ex").textContent = "おわりの日は、日にちより後にしてください(1日だけなら「何日もつづく」を外す)"; return; }
      if (!endDate && end && start && end < start) { $("ex").textContent = "おわりの時間が、はじまりより前です"; return; }
      const repeat = endDate ? "" : $("er").value;
      const days = repeat === "week" ? [...$("ewd").querySelectorAll("input:checked")].map(x => +x.value) : [];
      if (repeat === "week" && !days.length) { $("ex").textContent = "くり返す曜日をえらんでください"; return; }
      const until = repeat && $("eu").checked ? $("eu2").value : "";
      if (repeat && $("eu").checked && !until) { $("ex").textContent = "いつまでかを入れてください(ずっとなら「いつまでか決める」を外す)"; return; }
      if (until && until < date) { $("ex").textContent = "「いつまで」が、日にちより前です"; return; }
      const skip = repeat && RP[v.repeat] ? (v.skip || []).filter(d => d >= date) : [];
      const data = { title: $("et").value.trim(), date, allDay, start, end, memo: $("em").value.trim(), author: S.me.mid, vis, viewers, endDate, repeat, days, until, skip, color: pickedColor("ecol") };
      if (!data.title) { $("ex").textContent = "タイトルを入れてください"; return; }
      $("eok").disabled = true;
      try {
        const id = e ? e.id : await F.addEvent(data);
        if (e) await F.saveEvent(e.id, data, data);
        saveRemind(id, allDay, $("eb").value).catch(x => console.warn(x));
        S.sel = data.date; const d = parse(data.date); S.month = new Date(d.getFullYear(), d.getMonth(), 1);
        closeSheet(); render(); toast(e ? "直しました" : "書きました");
      } catch (x) { $("ex").textContent = errMsg(x); $("eok").disabled = false; }
    };
  });
}

/* ---------- メニュー(名前を押したとき) ---------- */
function showMenu() {
  const m = mem(S.me.mid) || {};
  openSheet(`<h3><i class="dot" style="background:${m.color}"></i>${esc(m.name)} ${isHost() ? "<small>ホスト</small>" : ""}</h3>
<div class="menu">
<button class="sub" id="mn">🔔 通知</button>
${isHost() ? `<button class="sub" id="mf">👪 家族の設定</button>` : ""}
<button class="sub" id="mt">🏷 タグ</button>
<button class="sub" id="mi">📱 iPhone から取りこむ</button>
<button class="sub" id="mc">🎨 自分の色をかえる</button>
<button class="sub" id="mhelp">❓ 使い方</button>
<button class="sub" id="mo">ログアウト</button>
<button class="sub" id="mx">閉じる</button>
</div>`, () => {
    if (isHost()) $("mf").onclick = showFamily;
    $("mt").onclick = showTags;
    $("mn").onclick = () => showNotify();
    $("mi").onclick = () => showIphone();
    $("mhelp").onclick = () => showHelp({ openSheet, closeSheet, child: isChild() });
    $("mc").onclick = () => openSheet(`<h3>自分の色</h3>${colorPick("mc2", m.color)}<p class="err" id="ce"></p><div class="btns"><button class="sub" id="cx">やめる</button><button class="main" id="cok">決める</button></div>`, () => {
      $("cx").onclick = () => closeSheet();
      $("cok").onclick = async () => {
        try { await F.setColor(S.me.mid, document.querySelector("input[name=mc2]:checked").value); closeSheet(); }
        catch (x) { $("ce").textContent = errMsg(x); }
      };
    });
    $("mo").onclick = async () => {
      if (!confirm("ログアウトしますか？" + (F.pushMid() === S.me.mid ? "\n(このスマホへの通知も止まります)" : ""))) return;
      closeSheet();
      if (F.pushMid()) await F.pushOff();
      await F.logout();
    };
    $("mx").onclick = () => closeSheet();
  });
}

/* ---------- 家族の設定(ホストだけ) ---------- */
function showFamily() {
  const order = { host: 0, adult: 1, child: 2 };
  const list = Object.entries(members()).sort((a, b) => order[a[1].role] - order[b[1].role]);
  const used = new Set(list.map(([, m]) => m.color));
  const free = COLORS.find(c => !used.has(c)) || COLORS[0];
  openSheet(`<h3>👪 家族の設定</h3>
<ul class="fam">${list.map(([id, m]) => `<li><i class="dot" style="background:${m.color}"></i><b>${esc(m.name)}</b><small>${ROLE[m.role]}</small>
${S.open.has(id) ? `<em class="wait">まだ登録していません</em>` : ""}
${m.role === "host" ? "" : `<span class="fb">${S.open.has(id) ? "" : `<button class="mini" data-r="${id}">パスワードをリセット</button>`}<button class="mini del" data-x="${id}">外す</button></span>`}</li>`).join("")}</ul>
<form id="af" class="card">
<div class="lbl">家族を足す</div>
<label>名前<input id="an" maxlength="12" required></label>
<div class="seg" id="ar"><button type="button" data-v="adult" class="on">大人</button><button type="button" data-v="child">子ども</button></div>
<div class="lbl">色</div>${colorPick("ac", free)}
<button class="main" id="ab">足す</button>
<p class="small">足した人は、ログイン画面の「はじめて使う人」に名前が出ます。そこから自分でパスワードを決めて登録します。</p>
</form>
<p class="err" id="fe"></p>
<div class="btns"><button class="sub" id="fx">閉じる</button></div>`, sh => {
    let role = "adult";
    $("ar").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; role = b.dataset.v; $("ar").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); };
    $("fx").onclick = () => closeSheet();
    $("af").onsubmit = async e => {
      e.preventDefault(); $("ab").disabled = true; $("fe").textContent = "";
      try {
        const name = $("an").value.trim();
        await F.addMember(name, role, document.querySelector("input[name=ac]:checked").value);
        toast(`${name}さんを足しました`); setTimeout(showFamily, 300);
      } catch (x) { $("fe").textContent = errMsg(x); $("ab").disabled = false; }
    };
    sh.querySelectorAll("[data-r]").forEach(b => b.onclick = async () => {
      const id = b.dataset.r, m = mem(id);
      if (!confirm(`${m.name}さんのパスワードをリセットしますか？\n(前のパスワードは使えなくなります。ログイン画面の「はじめて使う人」から、もう一度登録してもらいます。予定はそのまま残ります)`)) return;
      try { await F.resetMember(id, m); toast("リセットしました"); setTimeout(showFamily, 300); } catch (x) { $("fe").textContent = errMsg(x); }
    });
    sh.querySelectorAll("[data-x]").forEach(b => b.onclick = async () => {
      const id = b.dataset.x, m = mem(id);
      if (!confirm(`${m.name}さんを家族から外しますか？\n(${m.name}さんはログインできなくなります。書いた予定は残ります)`)) return;
      try { await F.removeMember(id, m); toast("外しました"); setTimeout(showFamily, 300); } catch (x) { $("fe").textContent = errMsg(x); }
    });
  });
}

/* ---------- タグ ---------- */
/* タグの予定を、その日にすぐ入れる。入れたら { id, data } を返す(v=15〜 タグを先に押して、日にちを押したとき) */
async function quickAdd(t, day) {
  if (!t) return null;
  const vis = isChild() ? "all" : (t.vis || "all");
  const data = { title: t.name, date: day, allDay: !!t.allDay, start: t.allDay ? "" : (t.start || ""), end: t.allDay ? "" : (t.end || ""),
    memo: "", author: S.me.mid, vis, viewers: viewersFor(vis, t.picks), color: evHex(t.color) ? t.color : "" };
  if (vis === "pick" && data.viewers.length === 1) { data.vis = "self"; }
  const id = await F.addEvent(data);
  if (t.remind && remindOk(t.remind, data.allDay)) saveRemind(id, data.allDay, t.remind).catch(x => console.warn(x));
  toast(`${dayLabel(day)}に「${t.name}」を入れました`);
  return { id, data: { ...data, id } };
}

const tagTime = t => t.allDay ? "終日" : (t.start || "") + (t.end ? "〜" + t.end : "");
function tagVis(t) {
  if (isChild() || !t.vis || t.vis === "all") return "";
  if (t.vis === "adults") return adultsLabel();
  if (t.vis === "self") return "自分だけ";
  return (t.picks || []).map(nameOf).join("・");
}

function showTags() {
  openSheet(`<h3>🏷 タグ</h3>
<p class="small">よく入れる予定を、タグにしておけます。カレンダーの下のタグを押してから日にちを押すと、その日にすぐ入ります(続けて何日でも)。</p>
${S.tags.length ? `<ul class="fam">${S.tags.map((t, i) => `<li>${evHex(t.color) ? `<i class="dot" style="background:${evHex(t.color)}"></i>` : ""}<b>${esc(t.name)}</b><small>${esc(tagTime(t))}${tagVis(t) ? "・" + esc(tagVis(t)) : ""}</small>
<span class="fb"><button class="mini" data-te="${i}">直す</button><button class="mini del" data-td="${i}">消す</button></span></li>`).join("")}</ul>` : `<p class="empty">まだタグがありません</p>`}
<p class="err" id="te"></p>
<div class="btns"><button class="sub" id="tx">閉じる</button><button class="main" id="tn">＋ タグを作る</button></div>`, sh => {
    $("tx").onclick = () => closeSheet();
    $("tn").onclick = () => editTag(-1);
    sh.querySelectorAll("[data-te]").forEach(b => b.onclick = () => editTag(+b.dataset.te));
    sh.querySelectorAll("[data-td]").forEach(b => b.onclick = async () => {
      const t = S.tags[+b.dataset.td];
      if (!confirm(`タグ「${t.name}」を消しますか？\n(入れた予定は消えません)`)) return;
      try { await F.saveTags(S.me.mid, S.tags.filter((_, j) => j !== +b.dataset.td)); setTimeout(showTags, 200); }
      catch (x) { $("te").textContent = errMsg(x); }
    });
  });
}

function editTag(i) {
  const child = isChild();
  const t = i >= 0 ? S.tags[i] : { name: "", allDay: false, start: "", end: "", vis: "all", picks: [] };
  const others = Object.entries(members()).filter(([id]) => id !== S.me.mid);
  openSheet(`<h3>${i >= 0 ? "タグを直す" : "タグを作る"}</h3>
<form id="gf">
<label>名前(予定のタイトルになります)<input id="gn" maxlength="30" required value="${esc(t.name)}" placeholder="例: バイト"></label>
<div class="lbl">予定の色(あなたの画面だけ)</div>${evColorPick("gcol", t.color)}
<label class="chk"><input type="checkbox" id="ga" ${t.allDay ? "checked" : ""}> 終日</label>
<div class="row" id="gtime"><label>はじまり<input id="gs" type="time" step="60" value="${esc(t.start)}"></label><label>おわり<input id="ge" type="time" step="60" value="${esc(t.end)}"></label></div>
<p class="small" id="gth">時間を入れなければ「終日」になります。</p>
${bellRow("gb", !!t.allDay, t.remind && remindOk(t.remind, !!t.allDay) ? t.remind : remindDef(!!t.allDay))}
${child ? "" : `<div class="lbl">見せる相手</div>
<div class="seg" id="gv">${Object.entries(VIS).map(([k, x]) => `<button type="button" data-v="${k}" class="${(t.vis || "all") === k ? "on" : ""}">${esc(k === "adults" ? adultsLabel() : x)}</button>`).join("")}</div>
<div class="pick" id="gp" ${t.vis === "pick" ? "" : "hidden"}>${others.map(([id, m]) => `<label class="chk"><input type="checkbox" value="${id}" ${(t.picks || []).includes(id) ? "checked" : ""}><i class="dot" style="background:${m.color}"></i>${esc(m.name)}</label>`).join("")}<p class="small">あなたにはいつも見えます。</p></div>`}
<p class="err" id="gx"></p>
<div class="btns"><button type="button" class="sub" id="gc">やめる</button><button class="main" id="gok">保存</button></div>
</form>`, () => {
    let vis = child ? "all" : (t.vis || "all");
    let bellAll = !!t.allDay;
    const timeOn = () => {
      $("gtime").hidden = $("ga").checked; $("gth").hidden = $("ga").checked;
      if (bellAll !== $("ga").checked) { bellAll = $("ga").checked; $("gb").innerHTML = remindOpts(bellAll, remindDef(bellAll)); }
    };
    $("ga").onchange = timeOn; timeOn();
    if (!child) $("gv").onclick = ev => {
      const b = ev.target.closest("[data-v]"); if (!b) return;
      vis = b.dataset.v;
      $("gv").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
      $("gp").hidden = vis !== "pick";
    };
    $("gc").onclick = showTags;
    $("gf").onsubmit = async ev => {
      ev.preventDefault();
      const name = $("gn").value.trim();
      const start = $("ga").checked ? "" : $("gs").value, end = $("ga").checked ? "" : $("ge").value;
      const allDay = $("ga").checked || !start;
      if (end && start && end < start) { $("gx").textContent = "おわりの時間が、はじまりより前です"; return; }
      const picks = vis === "pick" ? [...$("gp").querySelectorAll("input:checked")].map(x => x.value) : [];
      if (vis === "pick" && !picks.length) { $("gx").textContent = "見せる人を1人以上えらんでください(自分だけなら「自分だけ」)"; return; }
      if (!name) { $("gx").textContent = "名前を入れてください"; return; }
      // 時間を入れずに終日になったときは、終日のほうの「何分前」
      const remind = remindOk($("gb").value, allDay) ? $("gb").value : remindDef(allDay);
      const tag = { id: t.id || Math.random().toString(36).slice(2, 10), name, allDay, start: allDay ? "" : start, end: allDay ? "" : end, vis, picks, remind, color: pickedColor("gcol") };
      const list = [...S.tags]; if (i >= 0) list[i] = tag; else list.push(tag);
      $("gok").disabled = true;
      try { await F.saveTags(S.me.mid, list); toast("保存しました"); setTimeout(showTags, 200); }
      catch (x) { $("gx").textContent = errMsg(x); $("gok").disabled = false; }
    };
  });
}

/* ---------- iPhone から取りこむ(v=7〜) ---------- */
const feedCache = new Map();   // カレンダーごとに読んだ予定 { items, err }(この画面を開いているあいだ使う)
const shortDay = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`; };

/* 取りこむ画面。reuse = さっき読んだものを使う(取りこんだあと) */
async function showIphone(reuse) {
  if (!S.ical.feeds.length) { showFeeds(); return; }
  const rg = I.range();
  openSheet(`<h3>📱 iPhone から取りこむ</h3><p class="loading-s">iPhone のカレンダーを読んでいます…</p>
<div class="btns"><button class="sub" id="ix">閉じる</button></div>`, () => { $("ix").onclick = () => closeSheet(); });
  const sheetNow = $("sheet").firstElementChild;
  let ICAL = null, libErr = null;
  try { ICAL = await I.loadIcal(); } catch (e) { libErr = e; }
  const feeds = await Promise.all(S.ical.feeds.map(async f => {
    if (reuse && feedCache.has(f.id)) return { ...f, ...feedCache.get(f.id) };
    let r;
    if (libErr) r = { items: null, err: errMsg(libErr) };
    else {
      try { r = { items: I.parseIcs(ICAL, await I.fetchIcs(f.url), rg), err: "" }; }
      catch (e) { console.warn(e); r = { items: null, err: errMsg(e) }; }
    }
    feedCache.set(f.id, r);
    return { ...f, ...r };
  }));
  if ($("sheet").firstElementChild !== sheetNow) return;   // 待っているあいだに閉じた
  const mine = new Set(S.events.filter(e => e.author === S.me.mid).map(e => e.id));
  const { fresh, changed, gone } = await I.sortOut(feeds, S.ical.done, mine, rg);
  const child = isChild();
  const many = feeds.length > 1;
  const evOf = id => S.events.find(e => e.id === id);
  // 見せる相手のえらびかた(子どもは「取りこむ」だけ)
  const opts = child
    ? [["", "—"], ["all", "取りこむ"], ["skip", "取りこまない"]]
    : [["", "—"], ["self", "自分だけ"], ["adults", adultsLabel()], ["all", "家族みんな"], ["skip", "取りこまない"]];
  const sel = (name, list, v = "") => `<select data-k="${name}">${list.map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  const when = x => x.endDate ? `${shortDay(x.date)}${x.allDay ? "" : " " + x.start}〜${shortDay(x.endDate)}${x.allDay ? " 終日" : " " + (x.end || "")}`
    : `${shortDay(x.date)} ${x.allDay ? "終日" : x.start + (x.end ? "〜" + x.end : "")}`;
  let html = `<h3>📱 iPhone から取りこむ</h3>
<p class="small">${esc(dayLabel(rg.fromKey))}から${esc(dayLabel(rg.toKey))}までの予定です。${child ? "" : "1つずつ、見せる相手をえらんでください。"}「—」のものは、次にまた出ます。</p>`;
  html += feeds.filter(f => f.err).map(f => `<p class="err">${esc(f.name)}: ${esc(f.err)}</p>`).join("");
  if (changed.length || gone.length) {
    html += `<div class="lbl">⚠ iPhone で変わった予定</div><ul class="imp">`;
    html += changed.map((x, i) => { const o = evOf(x.eid); return `<li><div class="it"><b>${esc(x.title)}</b>
<small>${o ? `<s>${esc(when(o))}${o.title !== x.title ? " " + esc(o.title) : ""}</s> → ` : ""}${esc(when(x))}</small></div>${sel("c" + i, [["", "あとで"], ["fix", "直す"], ["keep", "そのまま"]])}</li>`; }).join("");
    html += gone.map((x, i) => { const o = evOf(x.eid); return `<li><div class="it"><b>${esc(o?.title || "")}</b><small>${o ? esc(when(o)) + "・" : ""}iPhone で消えました</small></div>${sel("g" + i, [["", "あとで"], ["del", "消す"], ["keep", "そのまま"]])}</li>`; }).join("");
    html += `</ul>`;
  }
  if (fresh.length) {
    html += `<div class="lbl row2">新しい予定(${fresh.length}件)<span>まとめて ${sel("all", opts)}</span></div><ul class="imp">`;
    let last = "";
    fresh.forEach((x, i) => {
      if (x.date !== last) { last = x.date; html += `<li class="dh">${esc(dayLabel(x.date))}</li>`; }
      html += `<li><div class="it"><b>${esc(x.title)}</b><small>${esc(x.endDate ? (x.allDay ? "終日〜" + shortDay(x.endDate) : `${x.start}〜${shortDay(x.endDate)} ${x.end || ""}`.trim()) : x.allDay ? "終日" : x.start + (x.end ? "〜" + x.end : ""))}${many ? "・" + esc(x.feed.name) : ""}${x.memo ? "・" + esc(x.memo.split("\n")[0]) : ""}</small></div>${sel("f" + i, opts)}</li>`;
    });
    html += `</ul>`;
  }
  if (!fresh.length && !changed.length && !gone.length && feeds.some(f => f.items)) html += `<p class="empty">新しい予定はありません</p>`;
  html += `<p class="err" id="ie"></p>
<div class="btns"><button class="sub" id="iset">カレンダーの設定</button><button class="sub" id="ix">閉じる</button></div>
${fresh.length || changed.length || gone.length ? `<div class="btns stick"><button class="main" id="iok" disabled>取りこむ</button></div>` : ""}`;
  openSheet(html, sh => {
    $("ix").onclick = () => closeSheet();
    $("iset").onclick = showFeeds;
    const val = k => sh.querySelector(`[data-k="${k}"]`)?.value || "";
    const count = () => {
      const n = sh.querySelectorAll(".imp select").length ? [...sh.querySelectorAll(".imp select")].filter(x => x.value).length : 0;
      if ($("iok")) { $("iok").disabled = !n; $("iok").textContent = n ? `決める(${n}件)` : "取りこむ"; }
    };
    sh.addEventListener("change", e => {
      if (e.target.dataset.k === "all") { const v = e.target.value; sh.querySelectorAll('[data-k^="f"]').forEach(x => x.value = v); }
      count();
    });
    count();
    if ($("iok")) $("iok").onclick = async () => {
      const base = I.prune(S.ical.done), ops = [];
      let nAdd = 0, nFix = 0, nDel = 0;
      fresh.forEach((x, i) => {
        const v = val("f" + i); if (!v) return;
        const rec = { f: x.feed.id, e: "", s: x.sig, d: x.date };
        if (v === "skip") { base[x.h] = rec; return; }
        const id = F.newEventId(), vis = child ? "all" : v;
        const ev = { title: x.title, date: x.date, allDay: x.allDay, start: x.start, end: x.end, endDate: x.endDate || "", memo: x.memo, author: S.me.mid, vis, viewers: viewersFor(vis, []) };
        ops.push({ add: [id, ev], rec: [x.h, { ...rec, e: id }] }); nAdd++;
      });
      changed.forEach((x, i) => {
        const v = val("c" + i); if (!v) return;
        const rec = { ...S.ical.done[x.h], s: x.sig, d: x.date };
        if (v === "keep") { base[x.h] = rec; return; }
        ops.push({ set: [x.eid, { title: x.title, date: x.date, allDay: x.allDay, start: x.start, end: x.end, endDate: x.endDate || "" }], full: evOf(x.eid), rec: [x.h, rec] }); nFix++;
      });
      gone.forEach((x, i) => {
        const v = val("g" + i); if (!v) return;
        const rec = { ...S.ical.done[x.h], s: "gone" };
        if (v === "keep") { base[x.h] = rec; return; }
        ops.push({ del: x.eid, full: evOf(x.eid), rec: [x.h, { ...rec, e: "" }] }); nDel++;
      });
      $("iok").disabled = true; $("ie").textContent = "";
      try {
        await F.importIcal(S.me.mid, ops, S.ical.feeds, base);
        S.ical = { feeds: S.ical.feeds, done: { ...base, ...Object.fromEntries(ops.map(o => o.rec)) } };
        toast([nAdd && `${nAdd}件 取りこみました`, nFix && `${nFix}件 直しました`, nDel && `${nDel}件 消しました`].filter(Boolean).join("・") || "決めました");
        showIphone(true);
      } catch (e) { $("ie").textContent = errMsg(e); count(); }
    };
  });
}

/* iPhone のカレンダーのリンクを足す・外す */
function showFeeds() {
  const feeds = S.ical.feeds;
  openSheet(`<h3>📱 iPhone のカレンダー</h3>
${feeds.length ? `<ul class="fam">${feeds.map((f, i) => `<li><b>${esc(f.name)}</b><span class="fb"><button class="mini del" data-fd="${i}">外す</button></span></li>`).join("")}</ul>` : ""}
<form id="ff" class="card">
<div class="lbl">カレンダーを足す</div>
<ol class="how">
<li>iPhone の「カレンダー」アプリで、下の「カレンダー」を押す</li>
<li>取りこみたいカレンダーの ⓘ を押す</li>
<li>「公開カレンダー」をオンにして、「リンクを共有」→「コピー」</li>
<li>下に貼る</li>
</ol>
<label>名前(自分でわかればOK)<input id="fn" maxlength="20" required placeholder="例: 仕事"></label>
<label>リンク<input id="fu" required inputmode="url" autocomplete="off" placeholder="webcal://p00-caldav.icloud.com/published/..."></label>
<button class="main" id="fok">足す</button>
<p class="small">このリンクを知っている人は、だれでもそのカレンダーを見られます。リンクはあなただけがしまっておきます(家族にも見えません)。</p>
</form>
<p class="err" id="fe"></p>
<div class="btns"><button class="sub" id="fx">閉じる</button>${feeds.length ? `<button class="main" id="fgo">取りこむ画面へ</button>` : ""}</div>`, sh => {
    $("fx").onclick = () => closeSheet();
    if ($("fgo")) $("fgo").onclick = () => showIphone();
    sh.querySelectorAll("[data-fd]").forEach(b => b.onclick = async () => {
      const f = feeds[+b.dataset.fd];
      if (!confirm(`「${f.name}」を外しますか？\n(取りこんだ予定は消えません)`)) return;
      const next = { feeds: feeds.filter(x => x !== f), done: S.ical.done };
      try { await F.saveIcal(S.me.mid, next); S.ical = next; feedCache.delete(f.id); showFeeds(); } catch (x) { $("fe").textContent = errMsg(x); }
    });
    $("ff").onsubmit = async e => {
      e.preventDefault(); $("fe").textContent = "";
      const url = I.cleanUrl($("fu").value), name = $("fn").value.trim();
      if (!url) { $("fe").textContent = "iPhone の公開カレンダーのリンクではないようです(webcal://p00-caldav.icloud.com/published/… の形)"; return; }
      if (feeds.length >= 10) { $("fe").textContent = "カレンダーは10個までです"; return; }
      const id = (await I.hashKey("feed", url)).slice(0, 10);
      if (feeds.some(f => f.id === id)) { $("fe").textContent = "このカレンダーは、もう足してあります"; return; }
      $("fok").disabled = true;
      // 足す前に、ちゃんと読めるか確かめる
      try { const ICAL = await I.loadIcal(); I.parseIcs(ICAL, await I.fetchIcs(url)); }
      catch (x) { console.warn(x); $("fe").textContent = errMsg(x); $("fok").disabled = false; return; }
      const next = { feeds: [...feeds, { id, name, url }], done: S.ical.done };
      try { await F.saveIcal(S.me.mid, next); S.ical = next; toast(`「${name}」を足しました`); showIphone(); }
      catch (x) { $("fe").textContent = errMsg(x); $("fok").disabled = false; }
    };
  });
}


/* ---------- 🔔 通知(v=11〜) ---------- */
async function showNotify() {
  // iPhone は、ホーム画面に追加して、そこから開いたときだけ通知が届く
  if (isIos() && !isStandalone()) {
    openSheet(`<h3>🔔 通知</h3>
<p>iPhone で通知を受けるには、<b>ホーム画面に追加</b>して、そこから開いてね。</p>
<ol class="steps">
<li>Safari の下の <span class="ic">⬆︎</span>(共有)を押す</li>
<li>「<b>ホーム画面に追加</b>」を押す</li>
<li>ホーム画面にできた「カレンダー」から開く</li>
<li>メニュー →「🔔 通知」→「このスマホで通知を受ける」</li>
</ol>
<p class="small">ログインし直す必要があります(名前とパスワード)。</p>
<div class="btns"><button class="sub" id="nx">閉じる</button></div>`, () => { $("nx").onclick = () => closeSheet(); });
    return;
  }
  const ok = await F.pushSupported();
  const perm = window.Notification?.permission;
  const on = ok && perm === "granted" && F.pushMid() === S.me.mid;
  if (!on) {
    const msg = !ok ? `<p class="err">このブラウザでは通知が使えません。${isIos() ? "iOS を 16.4 以降にしてください。" : "Chrome で開いてみてください。"}</p>`
      : perm === "denied" ? `<p class="err">通知がブロックされています。スマホの設定で、このアプリ(またはブラウザ)の通知を「許可」にしてから、もう一度押してください。</p>` : "";
    openSheet(`<h3>🔔 通知</h3>
<p class="small">予定の前や毎朝に、スマホに知らせます。</p>
${msg}
${ok ? `<button class="main wide" id="non">🔔 このスマホで通知を受ける</button>
<p class="small">押すと「通知を許可しますか？」と出るので、「許可」を押してね。</p>` : ""}
<p class="err" id="ne"></p>
<div class="btns"><button class="sub" id="nx">閉じる</button></div>`, () => {
      $("nx").onclick = () => closeSheet();
      if ($("non")) $("non").onclick = () => {
        $("non").disabled = true; $("ne").textContent = "";
        // 許可をたずねるのは、押したすぐあと(iPhone は、ほかのことを待ってからだと出ない)
        Notification.requestPermission().then(async p => {
          if (p !== "granted") { $("ne").textContent = "通知が許可されませんでした。スマホの設定で、通知を「許可」にしてください。"; $("non").disabled = false; return; }
          try {
            await F.pushOn(S.me.mid, deviceName());
            if (F.pushMid() !== S.me.mid) throw new Error("push-no-token");
            await F.saveNotify(S.me.mid, notifyData(S.notify));   // はじめてなら、はじめの値をしまう
            toast("通知をオンにしました");
            showNotify();
          } catch (x) { console.warn(x); $("ne").textContent = "通知をオンにできませんでした。電波のいい所で、もう一度押してください(" + (x?.code || x?.message || "") + ")"; $("non").disabled = false; }
        });
      };
    });
    return;
  }
  const n = S.notify;
  openSheet(`<h3>🔔 通知</h3>
<div class="st">✅ このスマホに通知が届きます</div>
<p class="small">スマホごとにオンにします。ほかのスマホやタブレットでも受けたいときは、そちらでもオンにしてね。</p>
<div class="lbl">知らせること</div>
<div class="nt">
<label class="chk"><input type="checkbox" id="na" ${n.a ? "checked" : ""}><span>予定の前<small>あなたが書いた予定だけ。何分前かは、予定ごとにえらべます</small></span></label>
<label class="chk"><input type="checkbox" id="nb" ${n.b ? "checked" : ""}><span>毎朝のまとめ<small>きょうの予定。予定がない日は送りません</small></span></label>
<label class="chk"><input type="checkbox" id="nc" ${n.c ? "checked" : ""}><span>家族が予定を足した・変えた・消したとき<small>あなたに見える予定だけ</small></span></label>
</div>
<label class="time">毎朝のまとめの時間<input type="time" id="nm" step="60" value="${esc(n.morning)}"></label>
<div class="lbl">新しい予定の「何分前」(はじめの値)</div>
<div class="row"><label>時間がある予定<select id="nt">${remindOpts(false, n.defTimed)}</select></label><label>終日の予定<select id="nd">${remindOpts(true, n.defAllDay)}</select></label></div>
<p class="small">時間は、5分くらいおくれることがあります。</p>
<p class="err" id="ne"></p>
<div class="btns"><button class="del" id="noff">このスマホの通知をオフ</button><button class="main" id="nok">保存</button></div>
<div class="btns"><button class="sub" id="nx">閉じる</button></div>`, () => {
    $("nx").onclick = () => closeSheet();
    $("noff").onclick = async () => {
      if (!confirm("このスマホの通知をオフにしますか？\n(ほかのスマホは、そのままです)")) return;
      $("noff").disabled = true;
      await F.pushOff(); toast("このスマホの通知をオフにしました"); showNotify();
    };
    $("nok").onclick = async () => {
      const morning = $("nm").value || "07:00";
      const next = { ...S.notify, a: $("na").checked, b: $("nb").checked, c: $("nc").checked, morning, defTimed: $("nt").value, defAllDay: $("nd").value };
      $("nok").disabled = true; $("ne").textContent = "";
      try { await F.saveNotify(S.me.mid, notifyData(next)); S.notify = next; toast("保存しました"); closeSheet(); }
      catch (x) { $("ne").textContent = errMsg(x); $("nok").disabled = false; }
    };
  });
}
/* しまう形。ev は、いま見える予定のぶんだけにする(消えた予定の分がたまらないように) */
function notifyData(n) {
  const ids = new Set(S.events.map(e => e.id));
  const ev = Object.fromEntries(Object.entries(n.ev || {}).filter(([id]) => ids.has(id)).slice(0, 2000));
  return { a: !!n.a, b: !!n.b, c: !!n.c, morning: n.morning || "07:00", defTimed: n.defTimed || "30", defAllDay: n.defAllDay || "p21", ev };
}
