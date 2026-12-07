import assert from "node:assert/strict";
import dns from "node:dns";
import { EventEmitter } from "node:events";
import http from "node:http";
import https from "node:https";
import { test, mock, afterEach } from "node:test";

/**
 * Catalogue 05, API-073 and API-074: server-side link preview fetches (server/lib/website-preview.ts).
 * `dns.lookup`, `http.request` and `https.request` are replaced, so nothing resolves or connects. The fake request
 * calls the `lookup` option exactly as a real socket would, which is where the preview code refuses private answers.
 */
const { getWebsitePreview } = await import("../../server/lib/website-preview.ts");

let requests;
let script;
const PUBLIC_IP = "93.184.216.34";

function fakeRequest(url, options, onResponse) {
  const target = new URL(url);
  const request = new EventEmitter();
  request.destroy = (error) => {
    if (error) request.emit("error", error);
  };
  request.end = () => {
    requests.push(target.toString());
    options.lookup(target.hostname, {}, (error) => {
      if (error) return request.emit("error", error);
      const step = script(target);
      const response = new EventEmitter();
      response.statusCode = step.status ?? 200;
      response.headers = step.headers ?? { "content-type": "text/html" };
      response.resume = () => {};
      response.destroy = () => response.emit("close");
      onResponse(response);
      step.body?.(response);
    });
  };
  return request;
}

function install(resolve) {
  requests = [];
  mock.method(dns, "lookup", (host, opts, cb) => {
    const address = resolve(host);
    const list = [{ address, family: address.includes(":") ? 6 : 4 }];
    return (opts?.all ? cb(null, list) : cb(null, address, list[0].family));
  });
  mock.method(http, "request", fakeRequest);
  mock.method(https, "request", fakeRequest);
}
afterEach(() => {
  mock.restoreAll();
  mock.timers.reset();
});

const html = (title) => (res) => {
  res.emit("data", Buffer.from(`<html><head><title>${title}</title></head></html>`));
  res.emit("end");
};

test("API-073: a public hostname whose DNS answer is a private address is refused at socket lookup", async () => {
  install((host) => (host === "rebind.example.test" ? "10.0.0.7" : PUBLIC_IP));
  script = () => ({ body: html("should never be read") });
  const result = await getWebsitePreview("https://rebind.example.test/page-a");
  assert.equal(result.preview, null);
  assert.equal(result.failureCode, "EBLOCKED");
});

test("API-073: a redirect to a private host is never followed", async () => {
  install(() => PUBLIC_IP);
  script = (url) => (url.hostname === "start.example.test" ? { status: 302, headers: { location: "http://10.0.0.1/admin" } } : { body: html("internal") });
  const result = await getWebsitePreview("https://start.example.test/page-b");
  assert.equal(result.preview, null);
  assert.deepEqual(requests, ["https://start.example.test/page-b"]);
});

test("API-073: a redirect to a public name that resolves to a private address is refused at lookup", async () => {
  install((host) => (host === "inner.example.test" ? "192.168.1.10" : PUBLIC_IP));
  script = (url) => (url.hostname === "outer.example.test" ? { status: 301, headers: { location: "https://inner.example.test/" } } : { body: html("internal") });
  const result = await getWebsitePreview("https://outer.example.test/page-c");
  assert.equal(result.preview, null);
  assert.equal(result.failureCode, "EBLOCKED");
});

test("API-073: a redirect chain longer than 3 hops yields no preview and stops after the limit", async () => {
  install(() => PUBLIC_IP);
  script = (url) => {
    const n = Number(url.hostname.match(/^hop(\d+)\./)[1]);
    return n >= 10 ? { body: html("far away") } : { status: 302, headers: { location: `https://hop${n + 1}.example.test/` } };
  };
  const result = await getWebsitePreview("https://hop0.example.test/page-d");
  assert.equal(result.preview, null);
  assert.ok(requests.length <= 4, `followed ${requests.length} requests`);
});

test("API-074: an upstream that drips bytes slowly ends within a fixed total deadline (30 s simulated)", async () => {
  install(() => PUBLIC_IP);
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  let response;
  let interval;
  script = () => ({
    body: (res) => {
      response = res;
      // One byte per second, forever: each byte resets a socket idle timer, so only a total deadline can stop it.
      interval = setInterval(() => res.emit("data", Buffer.from(" ")), 1000);
    },
  });
  let settled = false;
  const pending = getWebsitePreview("https://slow.example.test/page-e").then(
    () => (settled = true),
    () => (settled = true),
  );
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  await flush();
  for (let second = 0; second < 30 && !settled; second++) {
    mock.timers.tick(1000);
    await flush();
  }
  const settledInTime = settled;
  clearInterval(interval);
  response?.emit("end");
  await pending;
  assert.equal(settledInTime, true, "the preview is still waiting after 30 s of slow drip (B-29)");
});
