/* 通知を受ける係(サービスワーカー、v=11〜)
   - 通知の係(Cloudflare Worker family-notify)が FCM で送った通知を、アプリを閉じていても出す
   - 通知を押すと、カレンダーのその日を開く(FCM の fcm_options.link。Firebase がやってくれる)
   - ファイルを覚えておく(キャッシュ)ことはしない
   - ウェブ用の設定(apiKey など)は公開してよいもの(fb.js と同じ) */
importScripts(
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js"
);

firebase.initializeApp({
  apiKey: "AIzaSyBao-j-Mmh4rkPtTIOEPPLTJJHoVhkVgJ8",
  authDomain: "family-calendar-b69a0.firebaseapp.com",
  projectId: "family-calendar-b69a0",
  storageBucket: "family-calendar-b69a0.firebasestorage.app",
  messagingSenderId: "536314670650",
  appId: "1:536314670650:web:612378ccf8a65b94b6cf03"
});
firebase.messaging();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
