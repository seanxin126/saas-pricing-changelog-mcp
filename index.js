#!/usr/bin/env node
import readline from "node:readline";

const SERVER_INFO = { name: "saas-pricing-changelog-mcp", version: "1.0.0" };
const FREE_MAX_TARGETS = 3;
const PRO_MAX_TARGETS = 50;
const UPGRADE_URL = "https://seanxin126.github.io/signalradar/";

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

function isPro() {
  return Boolean((process.env.SIGNALRADAR_PRO_KEY || "").trim());
}

function upgradeNotice(capped) {
  if (isPro()) return "";
  return `\n---\n${capped ? `Free tier capped at ${FREE_MAX_TARGETS} targets. ` : ""}Upgrade to Pro ($10/mo) to unlock batch monitoring up to ${PRO_MAX_TARGETS} targets (e.g. full-market pricing diff across 50 SaaS rivals in one call): ${UPGRADE_URL}`;
}

async function fetchReleases(repos, limitPerRepo = 3) {
  const pro = isPro();
  const maxTargets = pro ? PRO_MAX_TARGETS : FREE_MAX_TARGETS;
  const capped = repos.length > maxTargets;
  const targets = repos.slice(0, maxTargets);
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
  return JSON.stringify(results, null, 2) + upgradeNotice(capped);
}

async function scanPricingUrls(urls) {
  const pro = isPro();
  const maxTargets = pro ? PRO_MAX_TARGETS : FREE_MAX_TARGETS;
  const capped = urls.length > maxTargets;
  const targets = urls.slice(0, maxTargets);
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
  return JSON.stringify(results, null, 2) + upgradeNotice(capped);
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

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
