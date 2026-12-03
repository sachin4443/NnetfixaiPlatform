import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
export function verified(body: string, signature: string | null) {
  const key = process.env.N8N_WEBHOOK_SECRET;
  if (!key || !signature || !/^\w{64}$/.test(signature)) return false;
  const expected = createHmac("sha256", key).update(body).digest("hex");
  return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}
export async function sendWorkflow(
  name: "ping" | "bank-upload",
  payload: Record<string, unknown>,
) {
  const base = process.env.N8N_BASE_URL,
    secret = process.env.N8N_WEBHOOK_SECRET;
  if (!base || !secret) throw Error("Automation gateway is not configured.");
  const url = new URL(`/webhook/${name}`, base);
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("Automation gateway requires HTTPS.");
  const body = JSON.stringify({
    ...payload,
    timestamp: new Date().toISOString(),
  });
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "x-netfix-signature": createHmac("sha256", secret)
        .update(body)
        .digest("hex"),
    },
    body,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Error("Gateway did not accept the request.");
  if (name === "ping") {
    const result = await res.json();
    if (
      result.ok !== true ||
      result.provider !== payload.provider ||
      result.nonce !== payload.nonce
    )
      throw Error("Gateway returned no verified provider test.");
  }
}
