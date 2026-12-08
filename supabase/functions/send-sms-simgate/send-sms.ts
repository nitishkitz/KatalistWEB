import { Webhook } from "standardwebhooks";

type HookConfig = {
  hookSecret?: string;
  apiKey?: string;
  deviceId?: string;
};

function hookError(status: number, message: string): Response {
  return Response.json({ error: { http_code: status, message } }, { status });
}

export function createSendSmsHook(
  config: HookConfig,
  send: typeof fetch = fetch,
): (request: Request) => Promise<Response> {
  const apiKey = config.apiKey?.trim();
  const deviceId = config.deviceId?.trim();
  const hookSecret = config.hookSecret?.trim().replace(/^v1,whsec_/, "");
  const verifier = hookSecret ? new Webhook(hookSecret) : null;

  return async (request) => {
    if (request.method !== "POST") {
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    }
    if (!verifier || !apiKey || !deviceId) {
      return hookError(500, "SMS delivery is not configured.");
    }

    let payload: { user?: { phone?: unknown }; sms?: { otp?: unknown } } | null;
    try {
      payload = verifier.verify(
        await request.text(),
        Object.fromEntries(request.headers),
      ) as typeof payload;
    } catch {
      return hookError(401, "Invalid SMS hook request.");
    }

    const phone = payload?.user?.phone;
    const otp = payload?.sms?.otp;
    if (
      typeof phone !== "string" || !/^\+?[1-9]\d{1,14}$/.test(phone) ||
      typeof otp !== "string" || !/^\d{4,10}$/.test(otp)
    ) {
      return hookError(400, "Invalid phone number or verification code.");
    }

    let providerStatus: number | undefined;
    try {
      // Supabase gives HTTP Auth hooks five seconds. Leave time for the response.
      const result = await send("https://api.simgate.app/v1/sms/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": apiKey },
        body: JSON.stringify({
          deviceId,
          phoneNumber: phone.startsWith("+") ? phone : `+${phone}`,
          message: `Your Katalist sign-in code is ${otp}.`,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(3500),
      });
      providerStatus = result.status;

      if (result.status === 200) {
        const accepted = await result.json();
        if (accepted?.success === true && accepted.queued === false) {
          return Response.json({});
        }
      } else {
        await result.body?.cancel();
      }
    } catch {
      // Provider errors may contain credentials, a destination, or an OTP.
    }

    if (providerStatus !== undefined) console.warn(providerStatus);
    return hookError(502, "SMS delivery is unavailable. Try again shortly.");
  };
}
