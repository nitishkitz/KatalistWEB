/* Firebase Cloud Messaging service worker — handles background push. */
// Register before Firebase so Katalist handles clicks on its FCM alerts.
self.addEventListener("notificationclick", (event) => {
  const stored = event.notification.data || {};
  const data = stored.FCM_MSG?.data || stored;
  if (stored.FCM_MSG && !data.url) return;
  event.stopImmediatePropagation?.();
  event.notification.close();

  const origin = self.location.origin;
  let target = new URL("/", origin);
  if (typeof data.url === "string" && data.url.startsWith("/")) {
    try {
      const candidate = new URL(data.url, origin);
      if (candidate.origin === origin) target = candidate;
    } catch {
      // An invalid target opens the app home.
    }
  }
  if (data.kind === "incoming_call" && target.pathname !== "/") {
    target.searchParams.set("call", "1");
  }
  const path = target.pathname + target.search + target.hash;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((client) => client.url === target.href);
    if (existing) return existing.focus();
    return self.clients.openWindow(path);
  })());
});

importScripts("https://www.gstatic.com/firebasejs/10.13.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.13.2/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyBYdtG1ezZ4XEjGhhdaFVsYF7jHmMQOUeU",
  authDomain: "katalist-d2f9e.firebaseapp.com",
  projectId: "katalist-d2f9e",
  storageBucket: "katalist-d2f9e.firebasestorage.app",
  messagingSenderId: "485296168291",
  appId: "1:485296168291:web:9d8e2b1d50e55841974756",
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  // FCM already displays notification payloads in the background.
  if (payload.notification) return;
  return self.registration.showNotification(payload.data?.title || "Katalist", {
    body: payload.data?.body || "",
    icon: "/katalist-mark-app.png",
    badge: "/katalist-mark-app.png",
    data: payload.data || {},
  });
});
