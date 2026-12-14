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
  assert.match(missing, /https:\/\/pay\.paddle\.io\/checkout\/REPLACE_WITH_PADDLE_HOSTED_CHECKOUT_ID/);
  assert.match(missing, /placeholder/i);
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
