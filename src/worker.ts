import { applyMerchantRules } from "./classifyTransaction";
import { getMerchantRules, invalidateMerchantRules } from "./merchantRules";
import { createTransaction } from "./notionClient";
import { parseBankSms } from "./parseBankSms";
import type { Env, SmsWebhookPayload } from "./types";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const requestId = crypto.randomUUID();

    if (request.method !== "POST") {
      console.log("request rejected", { requestId, path: url.pathname, reason: "method_not_allowed" });
      return json({ ok: false, error: "not_found" }, 404);
    }

    try {
      if (url.pathname === "/webhook/sms") return handleSmsWebhook(request, env, requestId);
      if (url.pathname === "/webhook/notion") return handleNotionWebhook(request, env, requestId);
      console.log("request rejected", { requestId, path: url.pathname, reason: "unknown_path" });
      return json({ ok: false, error: "not_found" }, 404);
    } catch (error) {
      console.error("request failed", {
        requestId,
        path: url.pathname,
        error: error instanceof Error ? error.message : "unknown_error"
      });
      return json({ ok: false, error: "internal_error" }, 500);
    }
  }
};

async function handleSmsWebhook(request: Request, env: Env, requestId: string): Promise<Response> {
  if (request.headers.get("X-Webhook-Secret") !== env.WEBHOOK_SECRET) {
    console.log("sms webhook rejected", { requestId, reason: "unauthorized" });
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  const payload = await readJson(request);
  if (!isSmsWebhookPayload(payload)) {
    console.log("sms webhook rejected", { requestId, reason: "bad_request" });
    return json({ ok: false, error: "bad_request" }, 400);
  }

  console.log("sms webhook received", {
    requestId,
    sender: payload.sender,
    messageLength: payload.message.length
  });

  const parsed = parseBankSms(payload);
  if (parsed.ignored) {
    console.log("sms webhook ignored", { requestId, reason: parsed.reason });
    return json({ ok: true });
  }

  const rules = await getMerchantRules(env);
  const transaction = applyMerchantRules(parsed, rules);
  await createTransaction(env, transaction);
  console.log("transaction created", {
    requestId,
    type: transaction.type,
    amount: transaction.amount,
    paymentSource: transaction.paymentSource,
    category: transaction.category,
    budgetCategory: transaction.budgetCategory,
    ambiguous: transaction.ambiguous,
    ambiguityReasons: transaction.ambiguityReasons
  });

  return json({ ok: true });
}

async function handleNotionWebhook(request: Request, env: Env, requestId: string): Promise<Response> {
  const rawBody = await request.text();
  const payload = safeJsonParse(rawBody);

  if (isVerificationPayload(payload)) {
    console.log("notion webhook verification received", { requestId });
    return json({ ok: true });
  }

  if (env.NOTION_WEBHOOK_VERIFICATION_TOKEN) {
    const signature = request.headers.get("X-Notion-Signature");
    const verified = signature
      ? await verifyNotionSignature(rawBody, signature, env.NOTION_WEBHOOK_VERIFICATION_TOKEN)
      : false;
    if (!verified) {
      console.log("notion webhook rejected", { requestId, reason: "invalid_signature" });
      return json({ ok: false, error: "unauthorized" }, 401);
    }
  }

  await invalidateMerchantRules(env);
  console.log("merchant rules cache invalidated", { requestId });
  return json({ ok: true });
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function isSmsWebhookPayload(value: unknown): value is SmsWebhookPayload {
  if (typeof value !== "object" || value === null) return false;
  const payload = value as Record<string, unknown>;
  return (
    payload.source === "macrodroid" &&
    typeof payload.receivedAt === "string" &&
    typeof payload.sender === "string" &&
    typeof payload.message === "string" &&
    payload.message.length <= 4000
  );
}

function isVerificationPayload(value: unknown): value is { verification_token: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { verification_token?: unknown }).verification_token === "string"
  );
}

async function verifyNotionSignature(rawBody: string, signature: string, token: string): Promise<boolean> {
  const expected = `sha256=${await hmacSha256Hex(token, rawBody)}`;
  return timingSafeEqual(expected, signature);
}

async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let result = 0;
  for (let index = 0; index < left.length; index += 1) {
    result |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return result === 0;
}

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}
