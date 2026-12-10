// Catalogue 07 §6 (INJ-009 to 011): the web push service worker (public/firebase-messaging-sw.js)
// shows user text as plain strings and opens only in-app paths. The worker runs in a vm sandbox
// with fake `self`, `clients` and Firebase globals; nothing touches the network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../../public/firebase-messaging-sw.js", import.meta.url), "utf8");
const ORIGIN = "https://katalist.app";

function loadWorker({ windows = [] } = {}) {
  const shown = [];
  const opened = [];
  const focused = [];
  const navigated = [];
  const listeners = {};
  let background = null;
  const clientsList = windows.map((url) => ({
    url,
    focus() {
      focused.push(url);
      return Promise.resolve(this);
    },
    navigate(to) {
      navigated.push({ from: url, to });
      return Promise.resolve(this);
    },
  }));
  const self = {
    location: new URL(`${ORIGIN}/firebase-messaging-sw.js`),
    registration: { showNotification: (title, options) => shown.push({ title, options }) },
    clients: {
      matchAll: async () => clientsList,
      openWindow: async (url) => {
        opened.push(url);
        return null;
      },
    },
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
  };
  const firebase = {
    initializeApp: () => {},
    messaging: () => ({ onBackgroundMessage: (fn) => (background = fn) }),
  };
  const context = vm.createContext({ self, firebase, importScripts: () => {}, URL, console });
  vm.runInContext(source, context);
  async function click(data) {
    let wait = Promise.resolve();
    listeners.notificationclick({ notification: { data, close() {} }, waitUntil: (p) => (wait = p) });
    await wait;
  }
  return { shown, opened, focused, navigated, background: (p) => background(p), click };
}

test("XC-INJ-009: a background push shows the title and body exactly as plain strings", () => {
  const w = loadWorker();
  const title = "<img src=x onerror=alert(1)> Priya";
  const body = "<script>alert(1)</script> देखो 👩🏽‍💻";
  w.background({ data: { title, body, url: "/lists/abc" } });
  assert.equal(w.shown.length, 1);
  assert.equal(w.shown[0].title, title);
  assert.equal(w.shown[0].options.body, body);
  assert.equal(typeof w.shown[0].options.body, "string");
});

test("XC-INJ-010: a click on a push whose url is another site opens the app home, not that site", async () => {
  for (const url of ["https://evil.example/", "//evil.example/path", "javascript:alert(1)"]) {
    const w = loadWorker();
    await w.click({ url });
    assert.equal(w.opened.length, 1, url);
    const target = new URL(w.opened[0], ORIGIN);
    assert.equal(target.origin, ORIGIN, `${url} opened ${w.opened[0]}`);
  }
});

test("XC-INJ-010: a click on an in-app path opens that path (control)", async () => {
  const w = loadWorker();
  await w.click({ url: "/lists/abc" });
  assert.deepEqual(w.opened, ["/lists/abc"]);
});

test("XC-INJ-011: with a Katalist tab open on another List, the click navigates that tab to the right List", async () => {
  const w = loadWorker({ windows: [`${ORIGIN}/lists/abcdef`] });
  await w.click({ url: "/lists/abc" });
  const landed = w.navigated.map((n) => n.to).concat(w.opened);
  assert.ok(
    landed.some((u) => new URL(u, ORIGIN).pathname === "/lists/abc"),
    `the person stays on /lists/abcdef (focused: ${JSON.stringify(w.focused)}, opened: ${JSON.stringify(w.opened)})`,
  );
});

test("an FCM background alert is displayed only by Firebase", () => {
  const w = loadWorker();
  w.background({ notification: { title: "New message" }, data: { url: "/team/abc" } });
  assert.deepEqual(w.shown, []);
});

test("an FCM call click preserves the destination query while opening the call", async () => {
  const w = loadWorker();
  await w.click({ FCM_MSG: { data: { kind: "incoming_call", url: "/team/abc?source=push" } } });
  assert.deepEqual(w.opened, ["/team/abc?source=push&call=1"]);
});
