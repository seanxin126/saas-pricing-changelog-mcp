/**
 * SignalRadar Pro license keys.
 *
 * Shared by saas-pricing-changelog-mcp and competitor-pain-mcp.
 * One Paddle purchase, one key, product id "signalradar-pro".
 *
 * Token: SRPRO1.<base64url(payload)>.<base64url(ed25519 signature)>
 * Payload is UTF-8 JSON with keys in this order: exp, product, sub, v.
 * The signature covers those exact payload bytes. Verification uses the
 * publisher's Ed25519 public key. The private key never ships in this program.
 *
 * Paddle Billing does not issue or validate license keys. The publisher
 * signs a key locally after a paid transaction and emails it to the buyer.
 */
import crypto from "node:crypto";
import { sellerConfig } from "./seller.config.js";

export const PRODUCT_ID = "signalradar-pro";
export const TOKEN_PREFIX = "SRPRO1";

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

export function canonicalPayload({ v = 1, product = PRODUCT_ID, sub, exp }) {
  return JSON.stringify({ exp, product, sub, v });
}

export function issueLicense({ privateKeyPem, sub, exp, product = PRODUCT_ID }) {
  const subject = String(sub || "").trim();
  if (!subject) throw new Error("sub required");
  if (!Number.isInteger(exp)) throw new Error("exp must be an integer unix timestamp");
  const payload = canonicalPayload({ sub: subject, exp, product });
  const key = crypto.createPrivateKey(privateKeyPem);
  const signature = crypto.sign(null, Buffer.from(payload), key);
  return `${TOKEN_PREFIX}.${Buffer.from(payload).toString("base64url")}.${signature.toString("base64url")}`;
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
    signatureOk = crypto.verify(null, payloadBytes, publicKey, signature);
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
  if (!payload || payload.v !== 1 || payload.product !== PRODUCT_ID) {
    return { pro: false, reason: "invalid_key" };
  }
  if (typeof payload.sub !== "string" || !payload.sub.trim()) {
    return { pro: false, reason: "invalid_key" };
  }
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return { pro: false, reason: "invalid_key" };
  }
  if (payload.exp * 1000 <= now) return { pro: false, reason: "expired" };
  return { pro: true, reason: "valid", subject: payload.sub.trim(), exp: payload.exp };
}
