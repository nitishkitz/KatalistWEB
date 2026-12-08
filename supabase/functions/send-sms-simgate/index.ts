import { createSendSmsHook } from "./send-sms.ts";

Deno.serve(createSendSmsHook({
  hookSecret: Deno.env.get("SEND_SMS_HOOK_SECRET"),
  apiKey: Deno.env.get("SIMGATE_API_KEY"),
  deviceId: Deno.env.get("SIMGATE_DEVICE_ID"),
}));
