import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Constant-time check of a presented token against the allowed ones. */
export function tokenMatches(given: string, allowed: readonly string[]): boolean {
  const g = digest(given);
  let ok = false;
  for (const t of allowed) ok = timingSafeEqual(g, digest(t)) || ok;
  return ok;
}

/**
 * Checks a webhook body's HMAC-SHA256. Gitea sends the hex digest in `X-Gitea-Signature`;
 * GitHub-style `X-Hub-Signature-256: sha256=<hex>` is accepted too.
 */
export function webhookSignatureOk(secret: string, body: string, signature: string | undefined): boolean {
  if (!secret || !signature) return false;
  const hex = signature
    .replace(/^sha256=/, "")
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hex)) return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  return timingSafeEqual(expected, Buffer.from(hex, "hex"));
}
