/**
 * SignalRadar Pro license keys.
 *
 * Shared by saas-pricing-changelog-mcp and competitor-pain-mcp.
 * One Paddle purchase, one key, product id "signalradar-pro".
 *
 * Token: SRPRO1.<base64url(payload)>.<base64url(ed25519 signature)>
 *
 * New keys match competitor-pain-mcp: the signature covers the base64url
 * payload text, and the JSON includes v, product, plan "pro", email, iat,
 * and exp. This server also still accepts an older key whose signature
 * covers the raw JSON bytes and whose buyer field is sub. Either signature
 * has to match. A random string, a bad plan, a future iat, or an expired
 * exp stays on the free tier.
 *
 * Paddle Billing does not issue or validate license keys. The publisher
 * signs a key locally after a paid transaction and emails it to the buyer.
 */
import crypto from "node:crypto";
import { sellerConfig } from "./seller.config.js";

export const PRODUCT_ID = "signalradar-pro";
export const TOKEN_PREFIX = "SRPRO1";
const MAX_FUTURE_IAT_MS = 5 * 60 * 1000;

function normalizePem(value) {
  return String(value || "")
    .trim()
    .replace(/\\n/g, "\n");
}

function httpsUrl(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return "";
    return text;
  } catch {
    return "";
  }
}

export function loadSellerSettings(env = process.env) {
  const paddleCheckoutUrl =
    httpsUrl(env.PADDLE_CHECKOUT_URL) || httpsUrl(sellerConfig.paddleCheckoutUrl);
  const licensePublicKeyPem = normalizePem(
    env.SIGNALRADAR_LICENSE_PUBLIC_KEY || sellerConfig.licensePublicKeyPem || "",
  );
  return {
    paddleCheckoutUrl,
    licensePublicKeyPem,
    placeholderCheckout: paddleCheckoutUrl.includes("REPLACE_WITH"),
  };
}

function unconfiguredPublicKey(pem) {
  const text = String(pem || "").trim();
  return !text || /REPLACE_WITH/i.test(text);
}

export function issueLicense({ privateKeyPem, sub, email, exp, product = PRODUCT_ID, iat, txn } = {}) {
  const buyer = String(email || sub || "").trim();
  if (!buyer || !buyer.includes("@")) throw new Error("buyer email required");
  if (!Number.isInteger(exp)) throw new Error("exp must be an integer unix timestamp");
  const issuedAt = Number.isInteger(iat) ? iat : Math.floor(Date.now() / 1000);
  const payload = { v: 1, product, plan: "pro", email: buyer, iat: issuedAt, exp };
  if (txn !== undefined && txn !== null && String(txn).trim()) payload.txn = String(txn).trim();
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const key = crypto.createPrivateKey(privateKeyPem);
  const signature = crypto.sign(null, Buffer.from(payloadB64), key);
  return `${TOKEN_PREFIX}.${payloadB64}.${signature.toString("base64url")}`;
}

function assessPayload(payload, now) {
  if (!payload || payload.v !== 1 || payload.product !== PRODUCT_ID) {
    return { ok: false, reason: "invalid_key" };
  }
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return { ok: false, reason: "invalid_key" };
  }
  const shared = "email" in payload || "plan" in payload || "iat" in payload;
  let subject = "";
  if (shared) {
    if (payload.plan !== "pro") return { ok: false, reason: "invalid_key" };
    if (typeof payload.email !== "string" || !payload.email.includes("@")) {
      return { ok: false, reason: "invalid_key" };
    }
    if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat)) {
      return { ok: false, reason: "invalid_key" };
    }
    subject = payload.email.trim();
  } else if (typeof payload.sub === "string" && payload.sub.trim()) {
    subject = payload.sub.trim();
  } else {
    return { ok: false, reason: "invalid_key" };
  }
  if (payload.exp * 1000 <= now) return { ok: false, reason: "expired" };
  if (shared && payload.iat * 1000 > now + MAX_FUTURE_IAT_MS) {
    return { ok: false, reason: "invalid_key" };
  }
  return { ok: true, subject, exp: payload.exp };
}

export function verifyProLicense(token, publicKeyPem, options = {}) {
  const now = options.now ?? Date.now();
  const presented = String(token || "").trim();
  if (!presented) return { pro: false, reason: "missing_key" };
  if (unconfiguredPublicKey(publicKeyPem)) {
    return { pro: false, reason: "seller_not_configured" };
  }

  const parts = presented.split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX || !parts[1] || !parts[2]) {
    return { pro: false, reason: "invalid_key" };
  }

  let payloadBytes;
  let signature;
  try {
    payloadBytes = Buffer.from(parts[1], "base64url");
    signature = Buffer.from(parts[2], "base64url");
  } catch {
    return { pro: false, reason: "invalid_key" };
  }

  let signatureOk = false;
  try {
    const publicKey = crypto.createPublicKey(normalizePem(publicKeyPem));
    const overPayloadBytes = crypto.verify(null, payloadBytes, publicKey, signature);
    const overPayloadText = crypto.verify(null, Buffer.from(parts[1]), publicKey, signature);
    signatureOk = overPayloadBytes || overPayloadText;
  } catch {
    return { pro: false, reason: "seller_not_configured" };
  }
  if (!signatureOk) return { pro: false, reason: "invalid_key" };

  let payload;
  try {
    payload = JSON.parse(payloadBytes.toString("utf8"));
  } catch {
    return { pro: false, reason: "invalid_key" };
  }
  const claims = assessPayload(payload, now);
  if (!claims.ok) return { pro: false, reason: claims.reason };
  return { pro: true, reason: "valid", subject: claims.subject, exp: claims.exp };
}
