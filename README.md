# saas-pricing-changelog-mcp

Zero-dependency MCP server that monitors SaaS competitor **Pricing Pages**, **Changelogs**, and **GitHub Releases** directly from Claude Desktop, Cursor, or any MCP client.

## Tools
- `check_competitor_releases`: Fetch recent GitHub Releases for competitor repositories.
- `scan_pricing_changes`: Scan public pricing or changelog URLs and extract detected price tiers & snippets.

## Free vs Pro ($10/mo)
| Feature | Free Tier | Pro Tier ($10/mo) |
| :--- | :--- | :--- |
| Max targets per call | 3 | 50 |
| GitHub Releases & Pricing scan | Included | Included |
| Upgrade | — | [Get Pro Key](https://seanxin126.github.io/signalradar/) |

Set `SIGNALRADAR_PRO_KEY` in your MCP client env to unlock Pro limits.
