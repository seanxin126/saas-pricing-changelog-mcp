#!/usr/bin/env node
/**
 * Offline issuer for SignalRadar Pro keys.
 * Run this on the publisher's machine after Paddle reports a paid transaction.
 * The private key stays in signalradar-pro-private.pem and is never committed.
 */
import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { issueLicense } from "./license.js";

function arg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return "";
  return process.argv[index + 1] || "";
}

const command = process.argv[2];

if (command === "keygen") {
  const out = path.resolve(arg("--out") || process.cwd());
  mkdirSync(out, { recursive: true });
  const file = path.join(out, "signalradar-pro-private.pem");
  if (existsSync(file) && !process.argv.includes("--force")) {
    process.stderr.write(`Refusing to overwrite ${file}. Pass --force to replace it.\n`);
    process.exit(1);
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  process.stderr.write(`Private key written to ${file}. Do not commit it or paste it into the server.\n`);
  process.stdout.write(publicKey.export({ type: "spki", format: "pem" }));
  process.exit(0);
}

if (command === "issue") {
  const email = (arg("--email") || "").trim();
  const days = Number(arg("--days"));
  const keyPath = path.resolve(arg("--private-key") || "signalradar-pro-private.pem");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    process.stderr.write("Pass --email with the buyer address shown on the Paddle transaction.\n");
    process.exit(1);
  }
  if (!Number.isInteger(days) || days < 1 || days > 3660) {
    process.stderr.write("Pass --days as an integer from 1 to 3660. Use 35 for one paid month plus a few days.\n");
    process.exit(1);
  }
  if (!existsSync(keyPath)) {
    process.stderr.write(`Private key not found: ${keyPath}\n`);
    process.exit(1);
  }
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + days * 24 * 60 * 60;
  const token = issueLicense({
    privateKeyPem: readFileSync(keyPath, "utf8"),
    email,
    exp,
    iat,
  });
  process.stdout.write(`${token}\n`);
  process.exit(0);
}

process.stderr.write(`Usage:
  node issue-license.js keygen [--out dir]
  node issue-license.js issue --email buyer@example.com --days 35 [--private-key path]
`);
process.exit(1);
