import assert from "node:assert/strict";
import { Webhook } from "standardwebhooks";
import { createSendSmsHook } from "./send-sms.ts";

const secret = btoa("local-test-hook-secret-with-32-bytes");
const config = {
  hookSecret: `v1,whsec_${secret}`,
  apiKey: "test-api-key",
  deviceId: "test-device",
};
const body = JSON.stringify({
  user: { phone: "12025550123" },
  sms: { otp: "012345" },
});

function signedRequest(payload: string, timestamp = new Date()): Request {
  const id = "msg_test";
  return new Request("https://example.test/functions/v1/send-sms-simgate", {
    method: "POST",
    body: payload,
    headers: {
      "webhook-id": id,
      "webhook-timestamp": String(Math.floor(timestamp.getTime() / 1000)),
      "webhook-signature": new Webhook(secret).sign(id, timestamp, payload),
    },
  });
}

Deno.test("a signed Supabase request sends the OTP to the configured gateway", async () => {
  let calls = 0;
  const hook = createSendSmsHook(config, (url, request) => {
    calls++;
    assert.equal(url, "https://api.simgate.app/v1/sms/send");
    assert.equal(request?.method, "POST");
    assert.equal(
      new Headers(request?.headers).get("x-api-key"),
      "test-api-key",
    );
    assert.equal(request?.redirect, "error");
    assert.deepEqual(JSON.parse(String(request?.body)), {
      deviceId: "test-device",
      phoneNumber: "+12025550123",
      message: "Your Katalist sign-in code is 012345.",
    });
    return Promise.resolve(Response.json({ success: true, queued: false }));
  });

  const result = await hook(signedRequest(body));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {});
  assert.equal(calls, 1);
});

Deno.test("unsigned, altered, and expired requests never call SimGate", async () => {
  const hook = createSendSmsHook(config, () => assert.fail("unexpected send"));
  const signed = signedRequest(body);
  const invalid = [
    new Request(signed.url, { method: "POST", body }),
    new Request(signed.url, {
      method: "POST",
      headers: signed.headers,
      body: body.replace("012345", "999999"),
    }),
    signedRequest(body, new Date(Date.now() - 10 * 60 * 1000)),
  ];
  for (const request of invalid) {
    assert.equal((await hook(request)).status, 401);
  }
});

Deno.test("invalid signed payloads and missing configuration never call SimGate", async () => {
  const unexpectedSend = () => assert.fail("unexpected send");
  const hook = createSendSmsHook(config, unexpectedSend);
  for (
    const payload of [
      "null",
      body.replace("12025550123", "555-CALL"),
      body.replace("012345", "oops"),
    ]
  ) {
    assert.equal((await hook(signedRequest(payload))).status, 400);
  }

  const unconfigured = createSendSmsHook(
    { ...config, deviceId: undefined },
    unexpectedSend,
  );
  assert.equal((await unconfigured(signedRequest(body))).status, 500);
});

Deno.test("queued, rejected, and malformed gateway replies return a generic failure", async () => {
  const replies = [
    Response.json({ success: true, queued: true }, { status: 202 }),
    Response.json({ error: "private provider detail" }, { status: 403 }),
    Response.json({ success: false, queued: false }),
    new Response("invalid JSON"),
  ];

  for (const reply of replies) {
    const hook = createSendSmsHook(config, () => Promise.resolve(reply));
    const result = await hook(signedRequest(body));
    assert.equal(result.status, 502);
    assert.deepEqual(await result.json(), {
      error: {
        http_code: 502,
        message: "SMS delivery is unavailable. Try again shortly.",
      },
    });
  }
});

Deno.test("transport failures return a generic response without retrying", async () => {
  let calls = 0;
  const hook = createSendSmsHook(config, (_url, request) => {
    calls++;
    assert.ok(request?.signal);
    return Promise.reject(new Error("private transport detail"));
  });
  const result = await hook(signedRequest(body));

  assert.equal(result.status, 502);
  assert.doesNotMatch(await result.text(), /private transport detail/);
  assert.equal(calls, 1);
});
