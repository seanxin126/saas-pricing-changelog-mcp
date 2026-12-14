import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { formatUpgrade, resolveAccess } from "../index.js";
import {
  PRODUCT_ID,
  issueLicense,
  verifyProLicense,
} from "../license.js";
import { sellerConfig } from "../seller.config.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function keyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  return {
    publicPem: publicKey.export({ type: "spki", format: "pem" }),
    privatePem: privateKey.export({ type: "pkcs8", format: "pem" }),
  };
}

test("empty key is free and does not read the public key", () => {
  const access = verifyProLicense("  ", "not-a-pem");
  assert.equal(access.pro, false);
  assert.equal(access.reason, "missing_key");
});

test("random non-empty key is free when the public key is real", () => {
  const { publicPem } = keyPair();
  const access = verifyProLicense("pro_live_not_a_real_license", publicPem);
  assert.equal(access.pro, false);
  assert.equal(access.reason, "invalid_key");
});

test("random non-empty key is free when the publisher key is still a placeholder", () => {
  const access = verifyProLicense(
    "anything",
    "REPLACE_WITH_ED25519_PUBLIC_KEY_PEM",
  );
  assert.equal(access.pro, false);
  assert.equal(access.reason, "seller_not_configured");
});

test("a key signed for SignalRadar Pro is accepted before exp", () => {
  const { publicPem, privatePem } = keyPair();
  const exp = 1_800_000_000;
  const token = issueLicense({
    privateKeyPem: privatePem,
    sub: "buyer@example.com",
    exp,
  });
  assert.equal(token.split(".").length, 3);
  assert.equal(token.startsWith("SRPRO1."), true);
  const access = verifyProLicense(token, publicPem, { now: (exp - 10) * 1000 });
  assert.equal(access.pro, true);
  assert.equal(access.reason, "valid");
  assert.equal(access.subject, "buyer@example.com");
});

test("a flipped signature is free", () => {
  const { publicPem, privatePem } = keyPair();
  const token = issueLicense({
    privateKeyPem: privatePem,
    sub: "buyer@example.com",
    exp: 1_800_000_000,
  });
  const parts = token.split(".");
  const sig = Buffer.from(parts[2], "base64url");
  sig[0] ^= 0xff;
  parts[2] = sig.toString("base64url");
  const access = verifyProLicense(parts.join("."), publicPem, { now: 0 });
  assert.equal(access.pro, false);
  assert.equal(access.reason, "invalid_key");
});

test("a signature over a different product does not unlock this server", () => {
  const { publicPem, privatePem } = keyPair();
  const token = issueLicense({
    privateKeyPem: privatePem,
    sub: "buyer@example.com",
    exp: 1_800_000_000,
    product: "some-other-product",
  });
  const access = verifyProLicense(token, publicPem, { now: 0 });
  assert.equal(access.pro, false);
  assert.equal(access.reason, "invalid_key");
  assert.equal(PRODUCT_ID, "signalradar-pro");
});

test("an expired key is free", () => {
  const { publicPem, privatePem } = keyPair();
  const exp = 1_700_000_000;
  const token = issueLicense({
    privateKeyPem: privatePem,
    sub: "buyer@example.com",
    exp,
  });
  const access = verifyProLicense(token, publicPem, { now: exp * 1000 });
  assert.equal(access.pro, false);
  assert.equal(access.reason, "expired");
});

test("resolveAccess: empty env is free with a 3 target cap", () => {
  const access = resolveAccess({});
  assert.equal(access.pro, false);
  assert.equal(access.reason, "missing_key");
  assert.equal(access.maxTargets, 3);
});

test("resolveAccess: random key is not Pro", () => {
  const { publicPem } = keyPair();
  const access = resolveAccess({
    SIGNALRADAR_PRO_KEY: "not-a-license",
    SIGNALRADAR_LICENSE_PUBLIC_KEY: publicPem,
  });
  assert.equal(access.pro, false);
  assert.equal(access.maxTargets, 3);
});

test("resolveAccess: valid key raises the cap to 50", () => {
  const { publicPem, privatePem } = keyPair();
  const exp = 1_800_000_000;
  const token = issueLicense({
    privateKeyPem: privatePem,
    sub: "buyer@example.com",
    exp,
  });
  const access = resolveAccess(
    {
      SIGNALRADAR_PRO_KEY: token,
      SIGNALRADAR_LICENSE_PUBLIC_KEY: publicPem.replaceAll("\n", "\\n"),
    },
    exp * 1000 - 1000,
  );
  assert.equal(access.pro, true);
  assert.equal(access.maxTargets, 50);
});

test("upgrade message contains the checkout link", () => {
  const missing = formatUpgrade(resolveAccess({}), true);
  assert.match(missing, /https:\/\/seanxin126\.github\.io\/signalradar\/#pro/);
  assert.doesNotMatch(missing, /placeholder/i);
  assert.match(missing, /Free tier capped/);

  const { publicPem } = keyPair();
  const rejected = formatUpgrade(
    resolveAccess({
      SIGNALRADAR_PRO_KEY: "nope",
      SIGNALRADAR_LICENSE_PUBLIC_KEY: publicPem,
      PADDLE_CHECKOUT_URL: "https://pay.paddle.io/checkout/hsc_example_only",
    }),
    false,
  );
  assert.match(rejected, /not a valid SignalRadar Pro license/);
  assert.match(rejected, /https:\/\/pay\.paddle\.io\/checkout\/hsc_example_only/);
  assert.doesNotMatch(rejected, /placeholder/i);
});

function issueLikeCompetitorPain(privatePem, { email, exp, iat, plan = "pro", product = PRODUCT_ID }) {
  const payload = { v: 1, product, plan, email, iat, exp };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.sign(null, Buffer.from(payloadB64), crypto.createPrivateKey(privatePem));
  return `SRPRO1.${payloadB64}.${signature.toString("base64url")}`;
}

function issueLegacyRaw(privatePem, { sub, exp, product = PRODUCT_ID }) {
  const payload = JSON.stringify({ exp, product, sub, v: 1 });
  const signature = crypto.sign(null, Buffer.from(payload), crypto.createPrivateKey(privatePem));
  return `SRPRO1.${Buffer.from(payload).toString("base64url")}.${signature.toString("base64url")}`;
}

function verifyLikeCompetitorPain(token, publicPem, now = Date.now()) {
  const key = String(token || "").trim();
  if (!key) return { pro: false, reason: "missing" };
  if (key.length > 4000) return { pro: false, reason: "invalid" };
  const publicKey = crypto.createPublicKey(publicPem);
  const parts = key.split(".");
  if (parts.length !== 3 || parts[0] !== "SRPRO1" || !parts[1] || !parts[2]) {
    return { pro: false, reason: "invalid" };
  }
  let payload;
  try {
    const signature = Buffer.from(parts[2], "base64url");
    const ok = crypto.verify(null, Buffer.from(parts[1]), publicKey, signature);
    if (!ok) return { pro: false, reason: "invalid" };
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return { pro: false, reason: "invalid" };
  }
  if (!payload || payload.v !== 1 || payload.product !== PRODUCT_ID || payload.plan !== "pro") {
    return { pro: false, reason: "invalid" };
  }
  if (typeof payload.email !== "string" || !payload.email.includes("@")) {
    return { pro: false, reason: "invalid" };
  }
  if (!Number.isFinite(payload.iat) || !Number.isFinite(payload.exp)) {
    return { pro: false, reason: "invalid" };
  }
  if (payload.iat * 1000 > now + 5 * 60 * 1000) return { pro: false, reason: "invalid" };
  if (payload.exp * 1000 <= now) return { pro: false, reason: "expired" };
  return { pro: true, reason: "ok", email: payload.email };
}

test("configured seller settings are the public checkout URL and public key", () => {
  assert.equal(sellerConfig.paddleCheckoutUrl, "https://seanxin126.github.io/signalradar/#pro");
  assert.match(sellerConfig.licensePublicKeyPem, /BEGIN PUBLIC KEY/);
  assert.doesNotMatch(sellerConfig.licensePublicKeyPem, /PRIVATE KEY/);
  const access = verifyProLicense("not-a-real-key", sellerConfig.licensePublicKeyPem);
  assert.equal(access.pro, false);
  assert.equal(access.reason, "invalid_key");
});

test("a key signed like competitor-pain-mcp unlocks this server", () => {
  const { publicPem, privatePem } = keyPair();
  const exp = 1_800_000_000;
  const iat = 1_700_000_000;
  const token = issueLikeCompetitorPain(privatePem, {
    email: "buyer@example.com",
    exp,
    iat,
  });
  const access = verifyProLicense(token, publicPem, { now: (exp - 10) * 1000 });
  assert.equal(access.pro, true);
  assert.equal(access.subject, "buyer@example.com");
  assert.equal(verifyLikeCompetitorPain(token, publicPem, (exp - 10) * 1000).pro, true);
});

test("a key issued here verifies on the competitor-pain-mcp rules", () => {
  const { publicPem, privatePem } = keyPair();
  const exp = 1_800_000_000;
  const token = issueLicense({
    privateKeyPem: privatePem,
    sub: "buyer@example.com",
    exp,
    iat: 1_790_000_000,
  });
  const here = verifyProLicense(token, publicPem, { now: (exp - 10) * 1000 });
  const there = verifyLikeCompetitorPain(token, publicPem, (exp - 10) * 1000);
  assert.equal(here.pro, true);
  assert.equal(there.pro, true);
  assert.equal(there.email, "buyer@example.com");
});

test("an older raw-JSON key still unlocks this server and does not pass the other verifier", () => {
  const { publicPem, privatePem } = keyPair();
  const exp = 1_800_000_000;
  const token = issueLegacyRaw(privatePem, { sub: "buyer@example.com", exp });
  const here = verifyProLicense(token, publicPem, { now: (exp - 10) * 1000 });
  const there = verifyLikeCompetitorPain(token, publicPem, (exp - 10) * 1000);
  assert.equal(here.pro, true);
  assert.equal(here.subject, "buyer@example.com");
  assert.equal(there.pro, false);
});

test("shared-format keys with a bad plan, a future iat, or an expired exp stay free", () => {
  const { publicPem, privatePem } = keyPair();
  const now = 1_750_000_000_000;
  const badPlan = issueLikeCompetitorPain(privatePem, {
    email: "buyer@example.com",
    plan: "free",
    iat: 1_740_000_000,
    exp: 1_800_000_000,
  });
  assert.equal(verifyProLicense(badPlan, publicPem, { now }).pro, false);
  assert.equal(verifyProLicense(badPlan, publicPem, { now }).reason, "invalid_key");

  const future = issueLikeCompetitorPain(privatePem, {
    email: "buyer@example.com",
    iat: Math.floor(now / 1000) + 3600,
    exp: Math.floor(now / 1000) + 86400,
  });
  assert.equal(verifyProLicense(future, publicPem, { now }).reason, "invalid_key");

  const expired = issueLikeCompetitorPain(privatePem, {
    email: "buyer@example.com",
    iat: 1_700_000_000,
    exp: Math.floor(now / 1000) - 10,
  });
  assert.equal(verifyProLicense(expired, publicPem, { now }).pro, false);
  assert.equal(verifyProLicense(expired, publicPem, { now }).reason, "expired");
});

test("issue-license.js prints a key the server accepts", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "srpro-"));
  try {
    const keygen = spawnSync(process.execPath, ["issue-license.js", "keygen", "--out", dir], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(keygen.status, 0, keygen.stderr);
    const publicPem = keygen.stdout.trim();
    assert.match(publicPem, /BEGIN PUBLIC KEY/);
    const issued = spawnSync(
      process.execPath,
      [
        "issue-license.js",
        "issue",
        "--email",
        "buyer@example.com",
        "--days",
        "35",
        "--private-key",
        path.join(dir, "signalradar-pro-private.pem"),
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(issued.status, 0, issued.stderr);
    const token = issued.stdout.trim();
    const access = verifyProLicense(token, publicPem);
    assert.equal(access.pro, true);
    assert.equal(access.subject, "buyer@example.com");
    const privatePem = readFileSync(path.join(dir, "signalradar-pro-private.pem"), "utf8");
    assert.match(privatePem, /BEGIN PRIVATE KEY/);
    assert.equal(issued.stdout.includes(privatePem), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
