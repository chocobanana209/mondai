
/* ==========================================
   MONDAI ver5.1
   Service Worker
========================================== */

const CACHE_NAME = "mondai-app-v51";

const BASE = self.registration.scope;

const INDEX_URL = new URL(

  "./index.html",

  BASE

).href;


const ASSETS = [

  INDEX_URL,

  new URL(

    "./style.css?v=5.0",

    BASE

  ).href,

  new URL(

    "./script.js?v=5.0",

    BASE

  ).href,

  new URL(

    "./quiz-pdf.css?v=5.1",

    BASE

  ).href,

  new URL(

    "./quiz-pdf.js?v=5.1",

    BASE

  ).href

];


const FIREBASE_ASSETS = [

  "https://www.gstatic.com/firebasejs/12.11.0/firebase-app.js",

  "https://www.gstatic.com/firebasejs/12.11.0/firebase-auth.js",

  "https://www.gstatic.com/firebasejs/12.11.0/firebase-firestore.js"

];


/* ==========================================
   インストール
========================================== */

self.addEventListener(

  "install",

  event => {

    event.waitUntil(

      (async () => {

        const cache = await caches.open(

          CACHE_NAME

        );

        /*
          アプリの必須ファイルを保存する。
        */

        await cache.addAll(ASSETS);

        /*
          Firebase SDKの保存。
        */

        await Promise.allSettled(

          FIREBASE_ASSETS.map(

            url => cache.add(url)

          )

        );

        await self.skipWaiting();

      })()

    );

  }

);


/* ==========================================
   旧バージョン整理
========================================== */

self.addEventListener(

  "activate",

  event => {

    event.waitUntil(

      (async () => {

        const keys = await caches.keys();

        await Promise.all(

          keys

            .filter(key =>

              key.startsWith("mondai-app-") &&

              key !== CACHE_NAME

            )

            .map(key =>

              caches.delete(key)

            )

        );

        /*
          IndexedDBの問題・成績・未同期記録には
          一切アクセスしない。
        */

        await self.clients.claim();

      })()

    );

  }

);


/* ==========================================
   ネットワーク優先
========================================== */

async function networkFirst(

  request,

  fallbackKey = request

) {

  const cache = await caches.open(

    CACHE_NAME

  );

  try {

    const response = await fetch(request);

    if (response.ok) {

      await cache.put(

        fallbackKey,

        response.clone()

      );

    }

    return response;

  } catch {

    const cached = await cache.match(

      fallbackKey

    );

    return cached || Response.error();

  }

}


/* ==========================================
   キャッシュ優先
========================================== */

async function cacheFirst(request) {

  const cache = await caches.open(

    CACHE_NAME

  );

  const cached = await cache.match(

    request

  );

  if (cached) {

    return cached;

  }

  const response = await fetch(request);

  if (response.ok) {

    await cache.put(

      request,

      response.clone()

    );

  }

  return response;

}


/* ==========================================
   通信処理
========================================== */

self.addEventListener(

  "fetch",

  event => {

    const request = event.request;

    if (request.method !== "GET") return;

    const url = new URL(request.url);

    const sameOrigin =

      url.origin === self.location.origin;

    const insideApp =

      request.url.startsWith(BASE);

    const firebaseModule =

      url.origin === "https://www.gstatic.com" &&

      url.pathname.startsWith(

        "/firebasejs/12.11.0/"

      );

    /*
      HTMLは最新版を優先する。
    */

    if (

      sameOrigin &&

      insideApp &&

      request.mode === "navigate"

    ) {

      event.respondWith(

        networkFirst(

          request,

          INDEX_URL

        )

      );

      return;

    }

    /*
      アプリ本体と小テスト用モジュール。
    */

    if (

      sameOrigin &&

      insideApp &&

      ASSETS.includes(request.url)

    ) {

      event.respondWith(

        networkFirst(request)

      );

      return;

    }

    /*
      バージョン固定のFirebase SDKのみ
      キャッシュ優先にする。

      Firestoreのデータ通信や認証通信は
      キャッシュしない。
    */

    if (firebaseModule) {

      event.respondWith(

        cacheFirst(request)

      );

    }

  }

);

/* END */

