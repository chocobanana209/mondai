
/* ==========================================
   MONDAI ver5.1
   小テスト作成モジュール
========================================== */

import {
  getApp
} from "https://www.gstatic.com/firebasejs/12.11.0/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.11.0/firebase-auth.js";

import {
  getFirestore,
  collection,
  doc,
  query,
  where,
  getDocFromServer,
  getDocsFromServer
} from "https://www.gstatic.com/firebasejs/12.11.0/firebase-firestore.js";


/* ==========================================
   Firebase

   既存のscript.jsのアプリを再利用する。
========================================== */

const app = getApp();

const auth = getAuth(app);

const db = getFirestore(app);


/* ==========================================
   設定
========================================== */

const VERSION = "5.1";

const QUESTION_COUNT = 20;

const $ = id => document.getElementById(id);

const screen = $("quiz-pdf-screen");

const content = $("quiz-pdf-content");

const printRoot = $("quiz-print-root");

const openButton = $("quiz-pdf-open");

const closeButton = $("quiz-pdf-close");

let currentDeck = null;

let currentQuestions = [];

let currentTest = null;

let previousFocus = null;

let loading = false;

let requestGeneration = 0;

let quizUserId = null;


/* ==========================================
   通信統計
========================================== */

const debug = {
  readRequests: 0,
  readDocuments: 0,
  cacheHits: 0
};

window.MONDAI_QUIZ_DEBUG = {

  stats() {

    console.table(debug);

    return { ...debug };

  },

  reset() {

    debug.readRequests = 0;
    debug.readDocuments = 0;
    debug.cacheHits = 0;

  }

};


async function readDoc(ref, label) {

  debug.readRequests++;

  const snap = await getDocFromServer(ref);

  debug.readDocuments++;

  console.log(

    `[MONDAI QUIZ ${VERSION}] ${label}`,

    1

  );

  return snap;
}


async function readDocs(ref, label) {

  debug.readRequests++;

  const snap = await getDocsFromServer(ref);

  debug.readDocuments += Math.max(1, snap.size);

  console.log(

    `[MONDAI QUIZ ${VERSION}] ${label}`,

    snap.size

  );

  return snap;
}


/* ==========================================
   UI共通処理
========================================== */

function el(tag, className = "", text = "") {

  const node = document.createElement(tag);

  if (className) {
    node.className = className;
  }

  node.textContent = String(text);

  return node;
}


function button(
  text,
  action,
  className = ""
) {

  const node = el(
    "button",
    className,
    text
  );

  node.type = "button";

  node.onclick = async () => {

    if (node.disabled) return;

    node.disabled = true;

    try {

      await action();

    } catch (error) {

      showError(error);

    } finally {

      node.disabled = false;

    }

  };

  return node;
}


function showError(error) {

  console.error(error);

  alert(

    error.code === "permission-denied"

      ? "このデッキを利用する権限がありません。"

      : error.message ||
        "小テストの作成に失敗しました。"

  );
}


function input(
  value = "",
  placeholder = ""
) {

  const node = el("input");

  node.type = "text";

  node.value = value;

  node.placeholder = placeholder;

  return node;
}


function select(options, value) {

  const node = el("select");

  for (const [key, title] of options) {

    const option = el(
      "option",
      "",
      title
    );

    option.value = key;

    node.append(option);

  }

  node.value = value;

  return node;
}


function field(title, control) {

  const label = el(
    "label",
    "qp-field",
    title
  );

  label.append(control);

  return label;
}


function checkItem(
  title,
  value,
  checked = true
) {

  const label = el(
    "label",
    "qp-check"
  );

  const check = el("input");

  check.type = "checkbox";

  check.value = value;

  check.checked = checked;

  label.append(

    check,

    el("span", "", title)

  );

  return label;
}


function checkedValues(container) {

  return new Set(

    [...container.querySelectorAll(
      "input:checked"
    )].map(node => node.value)

  );
}


function panel(title) {

  const node = el(
    "section",
    "qp-panel"
  );

  node.append(
    el("h2", "", title)
  );

  return node;
}


function uid() {

  const user = auth.currentUser;

  if (!user) {

    throw new Error(
      "ログインしてください。"
    );

  }

  return user.uid;
}


function assertUser(expected) {

  if (auth.currentUser?.uid !== expected) {

    throw new Error(
      "アカウントが変更されました。"
    );

  }
}


/* ==========================================
   IndexedDB

   ver5.0と同一の保存領域を利用する。
   未同期記録や成績は変更しない。
========================================== */

let localDBPromise = null;


function getLocalDB() {

  if (localDBPromise) {

    return localDBPromise;

  }

  localDBPromise = new Promise(

    (resolve, reject) => {

      const request = indexedDB.open(

        "MONDAI_LOCAL",

        1

      );

      request.onupgradeneeded = () => {

        if (

          !request.result.objectStoreNames
            .contains("kv")

        ) {

          request.result.createObjectStore(

            "kv",

            {
              keyPath: "key"
            }

          );

        }

      };

      request.onsuccess = () => {

        resolve(request.result);

      };

      request.onerror = () => {

        reject(request.error);

      };

    }

  );

  return localDBPromise;
}


async function localGet(key) {

  const database = await getLocalDB();

  return new Promise(

    (resolve, reject) => {

      const tx = database.transaction(

        "kv",

        "readonly"

      );

      const request = tx

        .objectStore("kv")

        .get(key);

      request.onsuccess = () => {

        resolve(request.result?.value);

      };

      request.onerror = () => {

        reject(request.error);

      };

    }

  );
}


async function localPut(key, value) {

  const database = await getLocalDB();

  return new Promise(

    (resolve, reject) => {

      const tx = database.transaction(

        "kv",

        "readwrite"

      );

      tx.objectStore("kv").put({

        key,

        value

      });

      tx.oncomplete = () => resolve();

      tx.onerror = () => reject(tx.error);

      tx.onabort = () => reject(

        tx.error ||

        new Error("端末内保存に失敗しました。")

      );

    }

  );
}


async function localPrefix(prefix) {

  const database = await getLocalDB();

  return new Promise(

    (resolve, reject) => {

      const tx = database.transaction(

        "kv",

        "readonly"

      );

      const range = IDBKeyRange.bound(

        prefix,

        prefix + "\uffff"

      );

      const request = tx

        .objectStore("kv")

        .getAll(range);

      request.onsuccess = () => {

        resolve(request.result);

      };

      request.onerror = () => {

        reject(request.error);

      };

    }

  );
}


/* ==========================================
   デッキの取得
========================================== */

function canOffline(deck, userId) {

  return (

    !deck.deleted &&

    deck.ownerId === userId &&

    deck.visibility === "private"

  );
}


async function fetchDecks() {

  const userId = uid();

  if (!navigator.onLine) {

    const records = await localPrefix(

      `deck:${userId}:`

    );

    assertUser(userId);

    return records

      .map(row => row.value)

      .filter(deck =>

        canOffline(deck, userId)

      );

  }

  const col = collection(

    db,

    "decks"

  );

  const queries = [

    query(

      col,

      where(
        "ownerId",
        "==",
        userId
      )

    ),

    query(

      col,

      where(
        "visibility",
        "==",
        "public"
      )

    ),

    query(

      col,

      where(
        "editorIds",
        "array-contains",
        userId
      )

    ),

    query(

      col,

      where(
        "viewerIds",
        "array-contains",
        userId
      )

    )

  ];

  const snapshots = await Promise.all(

    queries.map(q =>

      readDocs(q, "デッキ一覧取得")

    )

  );

  assertUser(userId);

  const unique = new Map();

  for (const snapshot of snapshots) {

    for (const item of snapshot.docs) {

      const deck = {

        ...item.data(),

        id: item.id

      };

      if (!deck.deleted) {

        unique.set(

          deck.id,

          deck

        );

      }

    }

  }

  return [...unique.values()].sort(

    (a, b) =>

      Number(b.ownerId === userId) -

      Number(a.ownerId === userId) ||

      a.name.localeCompare(
        b.name,
        "ja"
      )

  );
}


/* ==========================================
   デッキ情報
========================================== */

async function loadDeck(id) {

  const userId = uid();

  const key = `deck:${userId}:${id}`;

  if (!navigator.onLine) {

    const deck = await localGet(key);

    assertUser(userId);

    if (

      !deck ||

      !canOffline(deck, userId)

    ) {

      throw new Error(

        "オフラインでは保存済みの" +

        "非公開デッキのみ利用できます。"

      );

    }

    return deck;

  }

  const snapshot = await readDoc(

    doc(
      db,
      "decks",
      id
    ),

    "デッキ情報"

  );

  assertUser(userId);

  if (

    !snapshot.exists() ||

    snapshot.data().deleted

  ) {

    throw new Error(

      "デッキを利用できません。"

    );

  }

  const deck = {

    ...snapshot.data(),

    id: snapshot.id

  };

  if (canOffline(deck, userId)) {

    await localPut(

      key,

      deck

    );

  }

  return deck;
}


/* ==========================================
   問題データ取得
========================================== */

function sortQuestions(items) {

  return [...items]

    .filter(q => !q.deleted)

    .sort((a, b) =>

      a.position - b.position ||

      a.id.localeCompare(b.id)

    );

}


async function loadQuestions(deck) {

  const userId = uid();

  const key =

    `questions:${userId}:${deck.id}`;

  const revision =

    deck.contentVersion || "";

  /*
    ver5.0で保存されたキャッシュを再利用。

    最新のcontentVersionと一致する場合のみ
    問題データを使用する。
  */

  if (canOffline(deck, userId)) {

    const stored = await localGet(key);

    assertUser(userId);

    if (

      stored &&

      stored.revision === revision &&

      Array.isArray(stored.items)

    ) {

      debug.cacheHits++;

      return sortQuestions(

        stored.items

      );

    }

  }

  if (!navigator.onLine) {

    throw new Error(

      "問題データが端末に保存されていません。"

    );

  }

  let items = null;

  /*
    集約済みデータを優先する。
  */

  if (

    deck.packGeneration &&

    deck.packCount > 0

  ) {

    try {

      items = [];

      for (

        let start = 0;

        start < deck.packCount;

        start += 8

      ) {

        const refs = [];

        for (

          let i = start;

          i < Math.min(

            start + 8,

            deck.packCount

          );

          i++

        ) {

          refs.push(

            doc(

              db,

              "decks",

              deck.id,

              "packs",

              `${deck.packGeneration}_${i}`

            )

          );

        }

        const snapshots = await Promise.all(

          refs.map(ref =>

            readDoc(
              ref,
              "集約問題取得"
            )

          )

        );

        assertUser(userId);

        for (const snapshot of snapshots) {

          if (

            !snapshot.exists() ||

            !Array.isArray(
              snapshot.data().items
            )

          ) {

            throw new Error(

              "集約データが不完全です。"

            );

          }

          items.push(

            ...snapshot.data().items

          );

        }

      }

      if (

        new Set(
          items.map(q => q.id)
        ).size !== items.length

      ) {

        throw new Error(

          "問題IDが重複しています。"

        );

      }

    } catch (error) {

      console.warn(

        "通常形式で再取得します。",

        error

      );

      items = null;

    }

  }

  /*
    旧形式のデッキにも対応。
  */

  if (items === null) {

    const snapshot = await readDocs(

      collection(

        db,

        "decks",

        deck.id,

        "questions"

      ),

      "通常問題取得"

    );

    assertUser(userId);

    items = snapshot.docs.map(item => ({

      ...item.data(),

      id: item.id

    }));

  }

  items = sortQuestions(items);

  if (canOffline(deck, userId)) {

    await localPut(

      key,

      {

        revision,

        items

      }

    );

  }

  return items;
}


/* ==========================================
   小テスト画面の開閉
========================================== */

async function openQuizScreen() {

  if (loading) return;

  if (!auth.currentUser) {

    alert("ログインしてください。");

    return;

  }

  /*
    演習画面が表示されている間は開かない。
    既存の演習セッションを破壊しないため。
  */

  if (!$("quiz-footer").hidden) {

    alert(

      "演習を終了または中断してから" +

      "小テストモードを開いてください。"

    );

    return;

  }

  previousFocus = document.activeElement;

  quizUserId = uid();

  screen.hidden = false;

  $("app-screen").inert = true;

  closeButton.focus();

  await renderDeckSelection();
}


function closeQuizScreen() {

  requestGeneration++;

  screen.hidden = true;

  $("app-screen").inert = false;

  content.replaceChildren();

  printRoot.replaceChildren();

  currentDeck = null;

  currentQuestions = [];

  currentTest = null;

  quizUserId = null;

  loading = false;

  if (previousFocus?.isConnected) {

    previousFocus.focus();

  }

}


openButton.onclick = () => {

  openQuizScreen().catch(showError);

};


closeButton.onclick = closeQuizScreen;


screen.addEventListener("keydown", event => {

  if (event.key === "Escape") {

    closeQuizScreen();

  }

});


onAuthStateChanged(auth, user => {

  if (

    !screen.hidden &&

    user?.uid !== quizUserId

  ) {

    closeQuizScreen();

  }

});


/* ==========================================
   デッキ選択画面
========================================== */

async function renderDeckSelection() {

  const generation = ++requestGeneration;

  const userId = uid();

  loading = true;

  content.replaceChildren();

  const wrap = el(

    "div",

    "qp-content"

  );

  const selection = panel(

    "出題するデッキ"

  );

  selection.append(

    el(

      "p",

      "qp-description",

      "利用可能なデッキを選択してください。"

    )

  );

  const status = el(

    "p",

    "muted",

    "デッキを読み込んでいます…"

  );

  selection.append(status);

  wrap.append(selection);

  content.append(wrap);

  try {

    const decks = await fetchDecks();

    if (

      generation !== requestGeneration ||

      screen.hidden

    ) return;

    assertUser(userId);

    status.remove();

    if (!decks.length) {

      selection.append(

        el(

          "p",

          "muted",

          "利用可能なデッキがありません。"

        )

      );

      return;

    }

    const options = [

      ["", "デッキを選択"]

    ];

    for (const deck of decks) {

      const category =

        deck.ownerId === userId

          ? "マイデッキ"

          : deck.visibility === "public"

            ? "公開"

            : "共有";

      options.push([

        deck.id,

        `【${category}】${deck.name}`

      ]);

    }

    const deckSelect = select(

      options,

      ""

    );

    selection.append(

      field(

        "フラッシュカード",

        deckSelect

      ),

      button("次へ", async () => {

        if (!deckSelect.value) {

          throw new Error(

            "デッキを選択してください。"

          );

        }

        await selectDeck(

          deckSelect.value

        );

      })

    );

  } finally {

    if (

      generation === requestGeneration

    ) {

      loading = false;

    }

  }
}


async function selectDeck(id) {

  const generation = ++requestGeneration;

  const userId = uid();

  loading = true;

  content.replaceChildren(

    el(

      "p",

      "muted",

      "問題データを読み込んでいます…"

    )

  );

  try {

    const deck = await loadDeck(id);

    const questions = await loadQuestions(

      deck

    );

    assertUser(userId);

    if (

      generation !== requestGeneration ||

      screen.hidden

    ) return;

    currentDeck = deck;

    currentQuestions = questions;

    currentTest = null;

    renderSetup();

  } catch (error) {

    if (

      generation === requestGeneration &&

      !screen.hidden

    ) {

      await renderDeckSelection();

      throw error;

    }

  } finally {

    if (

      generation === requestGeneration

    ) {

      loading = false;

    }

  }
}


/* ==========================================
   問題番号の範囲解析

   対応例
   1-100
   1,3,5
   1-50,101-200
   １〜５０、６０
========================================== */

function parseNumberRange(
  value,
  max
) {

  const text = String(value)

    .normalize("NFKC")

    .replace(/[〜～–—−]/g, "-")

    .replace(/[、，;]/g, ",")

    .replace(/\s+/g, "");

  if (!text) {

    throw new Error(

      "問題番号を入力してください。"

    );

  }

  const result = new Set();

  const tokens = text.split(",");

  for (const token of tokens) {

    if (!token) {

      throw new Error(

        "空の番号指定があります。"

      );

    }

    const match = token.match(

      /^(\d+)(?:-(\d+))?$/

    );

    if (!match) {

      throw new Error(

        `番号指定「${token}」が不正です。`

      );

    }

    const start = Number(match[1]);

    const end = match[2]

      ? Number(match[2])

      : start;

    if (

      !Number.isSafeInteger(start) ||

      !Number.isSafeInteger(end) ||

      start < 1 ||

      end < start ||

      end > max

    ) {

      throw new Error(

        `問題番号は1〜${max}で指定してください。`

      );

    }

    for (

      let n = start;

      n <= end;

      n++

    ) {

      result.add(n);

    }

  }

  return result;
}


/* ==========================================
   ランダム抽出

   Fisher-Yates shuffle
========================================== */

function shuffle(items) {

  const result = [...items];

  for (

    let i = result.length - 1;

    i > 0;

    i--

  ) {

    const j = Math.floor(

      Math.random() * (i + 1)

    );

    [result[i], result[j]] = [

      result[j],

      result[i]

    ];

  }

  return result;
}


function generateQuestions(
  candidates,
  order
) {

  if (candidates.length < QUESTION_COUNT) {

    throw new Error(

      `出題対象を${QUESTION_COUNT}問以上` +

      "選択してください。"

    );

  }

  /*
    同一IDを重複出題しない。
  */

  const unique = [

    ...new Map(

      candidates.map(q => [

        q.id,

        q

      ])

    ).values()

  ];

  if (unique.length < QUESTION_COUNT) {

    throw new Error(

      "出題可能な問題が不足しています。"

    );

  }

  const result = shuffle(unique).slice(

    0,

    QUESTION_COUNT

  );

  if (order === "ordered") {

    result.sort(

      (a, b) => a.number - b.number

    );

  }

  return result;
}


/* ==========================================
   一括チェック操作
========================================== */

function checkActions(
  container,
  onChange
) {

  const actions = el(

    "div",

    "qp-actions"

  );

  actions.append(

    button("全選択", () => {

      container.querySelectorAll(

        'input[type="checkbox"]'

      ).forEach(node => {

        node.checked = true;

      });

      onChange();

    }, "secondary small"),

    button("全解除", () => {

      container.querySelectorAll(

        'input[type="checkbox"]'

      ).forEach(node => {

        node.checked = false;

      });

      onChange();

    }, "secondary small")

  );

  return actions;
}


/* ==========================================
   小テスト設定画面
========================================== */

function renderSetup(savedSettings = null) {

  if (!currentDeck) return;

  content.replaceChildren();

  content.scrollTop = 0;

  const questions = currentQuestions.map(

    (q, index) => ({

      ...q,

      number: index + 1

    })

  );

  const wrap = el(

    "div",

    "qp-content"

  );

  const settings = panel(

    "小テスト設定"

  );

  settings.append(

    el(

      "p",

      "muted",

      `デッキ：${currentDeck.name}`

    ),

    el(

      "p",

      "muted",

      `登録問題数：${questions.length}問`

    ),

    button(

      "デッキを変更",

      renderDeckSelection,

      "secondary"

    )

  );

  /*
    タイトル
  */

  const title = input(

    savedSettings?.title ??

    `${currentDeck.name} 小テスト`

  );

  title.maxLength = 200;

  settings.append(

    field(

      "小テストのタイトル",

      title

    )

  );

  /*
    範囲指定方式
  */

  const mode = select([

    ["all", "デッキ全体"],

    ["filter", "単元・重要度で指定"],

    ["number", "問題番号で指定"],

    ["custom", "問題を個別に選択"]

  ], savedSettings?.mode || "all");

  settings.append(

    field(

      "出題範囲の指定方法",

      mode

    )

  );

  /*
    単元・重要度
  */

  const filterArea = el("div");

  const unitGroup = el(

    "div",

    "qp-check-group"

  );

  const importanceGroup = el(

    "div",

    "qp-check-group"

  );

  const units = [...new Set(

    questions.map(

      q => String(
        q.unit || "未分類"
      )

    )

  )];

  const importance = [...new Set(

    questions.map(

      q => String(

        q.importance || "未設定"

      )

    )

  )].sort((a, b) =>

    a.localeCompare(

      b,

      "ja",

      {
        numeric: true
      }

    )

  );

  for (const unit of units) {

    unitGroup.append(

      checkItem(

        unit,

        unit,

        savedSettings

          ? savedSettings.units.includes(unit)

          : true

      )

    );

  }

  for (const value of importance) {

    importanceGroup.append(

      checkItem(

        value,

        value,

        savedSettings

          ? savedSettings.importance.includes(value)

          : true

      )

    );

  }

  filterArea.append(

    el("h3", "", "単元"),

    checkActions(

      unitGroup,

      updateCount

    ),

    unitGroup,

    el("h3", "", "重要度"),

    checkActions(

      importanceGroup,

      updateCount

    ),

    importanceGroup

  );

  /*
    番号による指定
  */

  const numberArea = el("div");

  const numberRange = input(

    savedSettings?.range ||

    `1-${Math.max(1, questions.length)}`,

    "例：1-50, 62, 70-100"

  );

  numberArea.append(

    field(

      "出題対象の問題番号",

      numberRange

    ),

    el(

      "p",

      "qp-description",

      "範囲や個別番号をカンマで区切って指定できます。" +

      "番号は現在のデッキ内の並び順です。"

    )

  );

  /*
    個別選択
  */

  const customArea = el("div");

  const search = input(

    "",

    "問題・解答・単元を検索"

  );

  const customList = el(

    "div",

    "qp-custom-list"

  );

  for (const q of questions) {

    const row = el(

      "label",

      "qp-check"

    );

    row.dataset.search =

      `${q.number} ${q.question} ${q.answer} ${q.unit}`

        .toLowerCase();

    const check = el("input");

    check.type = "checkbox";

    check.value = q.id;

    check.checked =

      savedSettings?.customIds.includes(q.id) ||

      false;

    row.append(

      check,

      el(

        "span",

        "qp-question-number",

        q.number

      ),

      el(

        "span",

        "qp-question-text",

        q.question

      )

    );

    customList.append(row);

  }

  search.oninput = () => {

    const keyword =

      search.value.trim().toLowerCase();

    for (const row of customList.children) {

      row.hidden =

        !row.dataset.search.includes(keyword);

    }

  };

  customArea.append(

    search,

    checkActions(

      customList,

      updateCount

    ),

    el(

      "p",

      "qp-description",

      "検索は表示の絞り込みのみです。" +

      "全選択・全解除は一覧全体に適用します。"

    ),

    customList

  );

  settings.append(

    filterArea,

    numberArea,

    customArea

  );

  /*
    出題順序
  */

  const order = select([

    ["random", "ランダム順"],

    ["ordered", "元の問題番号順"]

  ], savedSettings?.order || "random");

  settings.append(

    field(

      "出題順序（抽出は常にランダム）",

      order

    )

  );

  /*
    解答用紙
  */

  const answerOption = checkItem(

    "解答用紙も作成する",

    "answers",

    savedSettings?.answers ?? true

  );

  settings.append(answerOption);

  /*
    出題数表示
  */

  const count = el(

    "div",

    "qp-count"

  );

  function candidates() {

    if (mode.value === "all") {

      return questions;

    }

    if (mode.value === "number") {

      const numbers = parseNumberRange(

        numberRange.value,

        questions.length

      );

      return questions.filter(

        q => numbers.has(q.number)

      );

    }

    if (mode.value === "custom") {

      const selected = checkedValues(

        customList

      );

      return questions.filter(

        q => selected.has(q.id)

      );

    }

    const selectedUnits =

      checkedValues(unitGroup);

    const selectedImportance =

      checkedValues(importanceGroup);

    return questions.filter(q =>

      selectedUnits.has(

        String(q.unit || "未分類")

      ) &&

      selectedImportance.has(

        String(q.importance || "未設定")

      )

    );

  }


  function getSettings() {

    return {

      title:

        title.value.trim() ||

        `${currentDeck.name} 小テスト`,

      mode: mode.value,

      range: numberRange.value,

      units: [

        ...checkedValues(unitGroup)

      ],

      importance: [

        ...checkedValues(importanceGroup)

      ],

      customIds: [

        ...checkedValues(customList)

      ],

      order: order.value,

      answers:

        answerOption

          .querySelector("input")

          .checked

    };

  }


  const generate = button(

    "小テストを作成（20問）",

    async () => {

      assertUser(quizUserId);

      const selected = candidates();

      const options = getSettings();

      /*
        抽選結果を保存するため、
        問題用紙と解答用紙は必ず一致する。
      */

      currentTest = {

        deckId: currentDeck.id,

        title: options.title,

        settings: options,

        candidates: selected,

        questions: generateQuestions(

          selected,

          options.order

        )

      };

      renderPreview();

    },

    "qp-generate"

  );


  function updateCount() {

    filterArea.hidden =

      mode.value !== "filter";

    numberArea.hidden =

      mode.value !== "number";

    customArea.hidden =

      mode.value !== "custom";

    try {

      const amount = candidates().length;

      count.textContent =

        `出題対象：${amount}問 ／ ` +

        `出題数：${QUESTION_COUNT}問`;

      generate.disabled =

        amount < QUESTION_COUNT;

      count.classList.toggle(

        "invalid",

        amount < QUESTION_COUNT

      );

      if (amount < QUESTION_COUNT) {

        count.textContent +=

          `（あと${QUESTION_COUNT - amount}問必要）`;

      }

    } catch (error) {

      generate.disabled = true;

      count.classList.add("invalid");

      count.textContent = error.message;

    }

  }

  mode.onchange = updateCount;

  numberRange.oninput = updateCount;

  filterArea.onchange = updateCount;

  customList.onchange = updateCount;

  settings.append(

    count,

    generate

  );

  wrap.append(settings);

  /*
    印刷設定の表示
  */

  const spec = panel(

    "用紙・書式"

  );

  const table = el(

    "table",

    "qp-spec-table"

  );

  for (const [name, value] of [

    ["用紙", "JIS B5 縦"],

    ["寸法", "182 × 257mm"],

    ["余白", "上下左右12.7mm"],

    ["問題数", "20問"],

    ["配点", "各1点・20点満点"],

    ["本文", "明朝体 10.5pt"],

    ["タイトル", "ゴシック体 14pt"],

    ["解答欄", "42mm・下罫線のみ"]

  ]) {

    const row = el("tr");

    row.append(

      el("td", "", name),

      el("td", "", value)

    );

    table.append(row);

  }

  spec.append(

    table,

    el(

      "p",

      "qp-description",

      "問題文が長い場合は複数ページになることがあります。"

    )

  );

  wrap.append(spec);

  content.append(wrap);

  updateCount();

}


/* ==========================================
   問題用紙の生成
========================================== */

function createQuestionPaper(test) {

  const paper = el(

    "article",

    "qp-paper"

  );

  const heading = el(

    "div",

    "qp-paper-heading"

  );

  const title = el(

    "h1",

    "qp-paper-title",

    test.title

  );

  const score = el(

    "div",

    "qp-score-box",

    `/ ${test.questions.length}`

  );

  heading.append(

    title,

    score

  );

  const table = el(

    "table",

    "qp-exam-table"

  );

  /*
    3列の枠線なし表。

    1列目：問題番号
    2列目：問題文
    3列目：解答欄42mm
  */

  const colgroup = el("colgroup");

  const numberCol = el(

    "col",

    "qp-number-col"

  );

  const questionCol = el("col");

  const answerCol = el(

    "col",

    "qp-answer-col"

  );

  colgroup.append(

    numberCol,

    questionCol,

    answerCol

  );

  table.append(colgroup);

  const body = el("tbody");

  test.questions.forEach(

    (q, index) => {

      const row = el("tr");

      const number = el(

        "td",

        "qp-exam-number",

        `(${index + 1})`

      );

      const question = el(

        "td",

        "qp-exam-question",

        q.question

      );

      const answer = el(

        "td",

        "qp-exam-answer"

      );

      answer.append(

        el(

          "div",

          "qp-answer-line"

        )

      );

      row.append(

        number,

        question,

        answer

      );

      body.append(row);

    }

  );

  table.append(body);

  paper.append(

    heading,

    table

  );

  return paper;
}


/* ==========================================
   解答用紙の生成
========================================== */

function createAnswerPaper(test) {

  const paper = el(

    "article",

    "qp-paper"

  );

  const heading = el(

    "div",

    "qp-paper-heading"

  );

  heading.append(

    el(

      "h1",

      "qp-paper-title",

      `${test.title} 解答`

    )

  );

  const table = el(

    "table",

    "qp-key-table"

  );

  const body = el("tbody");

  test.questions.forEach(

    (q, index) => {

      const row = el("tr");

      row.append(

        el(

          "td",

          "qp-key-number",

          `(${index + 1})`

        ),

        el(

          "td",

          "qp-key-answer",

          q.answer

        )

      );

      body.append(row);

    }

  );

  table.append(body);

  paper.append(

    heading,

    table

  );

  return paper;
}


/* ==========================================
   プレビュー
========================================== */

function renderPreview() {

  if (!currentTest) return;

  content.replaceChildren();

  content.scrollTop = 0;

  const wrap = el(

    "div",

    "qp-content"

  );

  const controls = panel(

    "小テスト出力"

  );

  controls.append(

    el(

      "p",

      "",

      currentTest.title

    ),

    el(

      "p",

      "muted",

      "20問・20点満点"

    ),

    el(

      "p",

      "qp-description",

      "PDF出力時は印刷画面でPDFとして保存を選択してください。"

    )

  );

  const actions = el(

    "div",

    "qp-actions"

  );

  actions.append(

    button(

      "問題PDFを出力",

      () => printTest("question")

    )

  );

  if (currentTest.settings.answers) {

    actions.append(

      button(

        "解答PDFを出力",

        () => printTest("answer"),

        "secondary"

      )

    );

  }

  actions.append(

    button("再抽選", () => {

      if (!confirm(

        "別の20問をランダムに抽出しますか？"

      )) return;

      currentTest.questions =

        generateQuestions(

          currentTest.candidates,

          currentTest.settings.order

        );

      renderPreview();

    }, "secondary"),

    button("設定に戻る", () => {

      renderSetup(

        currentTest.settings

      );

    }, "secondary")

  );

  controls.append(actions);

  wrap.append(controls);

  /*
    問題用紙のプレビュー
  */

  const questionPanel = panel(

    "問題用紙プレビュー"

  );

  const questionPreview = el(

    "div",

    "qp-preview-wrap"

  );

  questionPreview.append(

    createQuestionPaper(currentTest)

  );

  questionPanel.append(questionPreview);

  wrap.append(questionPanel);

  /*
    解答用紙のプレビュー
  */

  if (currentTest.settings.answers) {

    const answerPanel = panel(

      "解答用紙プレビュー"

    );

    const answerPreview = el(

      "div",

      "qp-preview-wrap"

    );

    answerPreview.append(

      createAnswerPaper(currentTest)

    );

    answerPanel.append(

      answerPreview

    );

    wrap.append(answerPanel);

  }

  /*
    元の問題番号
  */

  const source = panel(

    "抽出された問題番号"

  );

  source.append(

    el(

      "p",

      "",

      currentTest.questions

        .map(q => q.number)

        .join(", ")

    ),

    el(

      "p",

      "qp-description",

      "ここに表示される番号は" +

      "PDFには印刷されません。"

    )

  );

  wrap.append(source);

  content.append(wrap);

}


/* ==========================================
   PDF出力（ブラウザ印刷）
========================================== */

let printing = false;

let originalTitle = document.title;


function cleanPrint() {

  if (!printing) return;

  document.body.classList.remove(

    "qp-printing"

  );

  printRoot.hidden = true;

  printRoot.replaceChildren();

  document.title = originalTitle;

  printing = false;

}


window.addEventListener(

  "afterprint",

  cleanPrint

);


function printTest(type) {

  if (!currentTest || printing) return;

  assertUser(quizUserId);

  printing = true;

  originalTitle = document.title;

  const test = currentTest;

  const paper = type === "answer"

    ? createAnswerPaper(test)

    : createQuestionPaper(test);

  printRoot.replaceChildren(paper);

  printRoot.hidden = false;

  document.body.classList.add(

    "qp-printing"

  );

  document.title =

    type === "answer"

      ? `${test.title} 解答`

      : test.title;

  try {

    /*
      印刷CSSを反映させる。
    */

    void printRoot.offsetHeight;

    window.print();

  } catch (error) {

    cleanPrint();

    throw error;

  }

}


/* ==========================================
   初期化
========================================== */

console.log(

  `MONDAI 小テストモード ver${VERSION}`

);

console.log(

  "小テスト通信統計：" +

  "MONDAI_QUIZ_DEBUG.stats()"

);

/* END */
