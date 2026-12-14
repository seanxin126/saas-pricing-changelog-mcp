#!/usr/bin/env node
import readline from "node:readline";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadSellerSettings, verifyProLicense } from "./license.js";

const SERVER_INFO = { name: "saas-pricing-changelog-mcp", version: "1.0.0" };
const FREE_MAX_TARGETS = 3;
const PRO_MAX_TARGETS = 50;

const TOOLS = [
  {
    name: "check_competitor_releases",
    description:
      "Fetch recent GitHub Releases / Atom feeds for competitor SaaS repositories to track feature launches and breaking changes.",
    inputSchema: {
      type: "object",
      properties: {
        repos: {
          type: "array",
          items: { type: "string" },
          description: "List of GitHub owner/repo strings (e.g. ['n8n-io/n8n', 'posthog/posthog']). Free tier: max 3.",
        },
        limitPerRepo: { type: "integer", minimum: 1, maximum: 10, default: 3 },
      },
      required: ["repos"],
      additionalProperties: false,
    },
  },
  {
    name: "scan_pricing_changes",
    description:
      "Scan public SaaS pricing or changelog URLs and extract current plan/price mentions and recent update signals.",
    inputSchema: {
      type: "object",
      properties: {
        urls: {
          type: "array",
          items: { type: "string" },
          description: "List of public pricing or changelog URLs. Free tier: max 3.",
        },
      },
      required: ["urls"],
      additionalProperties: false,
    },
  },
];

export function resolveAccess(env = process.env, now = Date.now()) {
  const settings = loadSellerSettings(env);
  const presented = (env.SIGNALRADAR_PRO_KEY || "").trim();
  const access = verifyProLicense(presented, settings.licensePublicKeyPem, { now });
  return {
    ...access,
    checkoutUrl: settings.paddleCheckoutUrl,
    placeholderCheckout: settings.placeholderCheckout,
    maxTargets: access.pro ? PRO_MAX_TARGETS : FREE_MAX_TARGETS,
  };
}

export function formatUpgrade(access, capped) {
  if (access.pro) return "";
  const buy = `Upgrade to Pro ($10/mo, up to ${PRO_MAX_TARGETS} targets): ${access.checkoutUrl}`;
  const how = "After you pay, the seller emails a SignalRadar Pro license key. Set SIGNALRADAR_PRO_KEY to that key.";
  const placeholder = access.placeholderCheckout
    ? "This checkout link is a placeholder until the publisher pastes the real Paddle checkout URL."
    : "";
  let lead;
  if (access.reason === "missing_key") {
    lead = capped
      ? `Free tier capped this call at ${FREE_MAX_TARGETS} targets.`
      : `Free tier allows ${FREE_MAX_TARGETS} targets per call.`;
  } else if (access.reason === "seller_not_configured") {
    lead = "A SIGNALRADAR_PRO_KEY is set, but this copy of the server has no license public key yet, so Pro stays off.";
  } else if (access.reason === "expired") {
    lead = `The SIGNALRADAR_PRO_KEY is expired, so this call stayed on the free tier.${capped ? ` Free tier capped this call at ${FREE_MAX_TARGETS} targets.` : ""}`;
  } else {
    lead = `The SIGNALRADAR_PRO_KEY is not a valid SignalRadar Pro license, so this call stayed on the free tier.${capped ? ` Free tier capped this call at ${FREE_MAX_TARGETS} targets.` : ""}`;
  }
  return `\n---\n${[lead, buy, placeholder, how].filter(Boolean).join("\n")}`;
}

async function fetchReleases(repos, limitPerRepo = 3) {
  const access = resolveAccess();
  const capped = repos.length > access.maxTargets;
  const targets = repos.slice(0, access.maxTargets);
  const results = [];

  for (const repo of targets) {
    try {
      const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=${limitPerRepo}`, {
        headers: { "User-Agent": "saas-pricing-changelog-mcp/1.0", Accept: "application/vnd.github+json" },
      });
      if (!res.ok) {
        results.push({ repo, error: `HTTP ${res.status}` });
        continue;
      }
      const data = await res.json();
      results.push({
        repo,
        releases: (Array.isArray(data) ? data : []).map((r) => ({
          tag: r.tag_name,
          name: r.name,
          published_at: r.published_at,
          url: r.html_url,
        })),
      });
    } catch (err) {
      results.push({ repo, error: err.message });
    }
  }
  return JSON.stringify(results, null, 2) + formatUpgrade(access, capped);
}

async function scanPricingUrls(urls) {
  const access = resolveAccess();
  const capped = urls.length > access.maxTargets;
  const targets = urls.slice(0, access.maxTargets);
  const results = [];

  for (const url of targets) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "saas-pricing-changelog-mcp/1.0" } });
      if (!res.ok) {
        results.push({ url, error: `HTTP ${res.status}` });
        continue;
      }
      const html = await res.text();
      const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      const prices = Array.from(new Set(text.match(/\$\d+(?:,\d{3})*(?:\.\d{2})?(?:\s*\/\s*(?:mo|month|yr|year|user|seat))?/gi) || [])).slice(0, 15);
      const summary = prices.length ? `Detected ${prices.length} price points (${prices.slice(0, 3).join(", ")})` : "No explicit price tags detected; see snippet";
      results.push({ url, status: res.status, summary, detected_prices: prices, snippet: text.slice(0, 300) });
    } catch (err) {
      results.push({ url, error: err.message });
    }
  }
  return JSON.stringify(results, null, 2) + formatUpgrade(access, capped);
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isMainModule()) {
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (method === "initialize") {
    return send({ jsonrpc: "2.0", id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: SERVER_INFO } });
  }
  if (method === "notifications/initialized") return;
  if (method === "tools/list") {
    return send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  }
  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments || {};
    try {
      let text = "";
      if (name === "check_competitor_releases") text = await fetchReleases(args.repos || [], args.limitPerRepo || 3);
      else if (name === "scan_pricing_changes") text = await scanPricingUrls(args.urls || []);
      else return send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } });
      return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
    } catch (err) {
      return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: `Error: ${err.message}` }], isError: true } });
    }
  }
  if (id !== undefined) {
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});
}
