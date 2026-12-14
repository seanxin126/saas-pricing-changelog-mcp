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
| License key | Not required | `SIGNALRADAR_PRO_KEY` |

Checkout:

https://seanxin126.github.io/signalradar/#pro

Paddle takes the payment. Paddle Billing does not create or validate license keys, and new sellers cannot use Paddle Classic (the old product that emailed keys). This server checks an Ed25519 signature locally, so it does not need a license server. **Issuing keys is manual:** after Paddle shows a paid transaction, the publisher runs `issue-license.js` and emails the key.

A missing key, a random string, a bad signature, or an expired key stays on the free tier. The tool reply includes the checkout link and how to set the key.

### Customer setup

1. Pay through the Paddle checkout link above.
2. Wait for the publisher to email a key that starts with `SRPRO1.`.
3. Set that whole string as `SIGNALRADAR_PRO_KEY` in the MCP client environment.

```json
{
  "mcpServers": {
    "saas-pricing-changelog": {
      "command": "node",
      "args": ["/path/to/saas-pricing-changelog-mcp/index.js"],
      "env": {
        "SIGNALRADAR_PRO_KEY": "SRPRO1...."
      }
    }
  }
}
```

The same key is meant for [competitor-pain-mcp](https://github.com/seanxin126/competitor-pain-mcp) as well. One SignalRadar Pro purchase unlocks both servers when that repo's public key is the matching Ed25519 key and it verifies the shared format below. Do not put a Paddle API key in the MCP config.

## Key format (shared)

New keys use the format competitor-pain-mcp verifies. This server also still accepts an older key whose signature covers the raw JSON bytes `{exp, product, sub, v}`.

| Field | Value |
| :--- | :--- |
| Token | `SRPRO1.<base64url payload>.<base64url signature>` |
| Signature | Ed25519 over the base64url payload text |
| Payload | JSON keys in order `v`, `product`, `plan`, `email`, `iat`, `exp` |
| `product` | `signalradar-pro` |
| `plan` | `pro` |
| `email` | Buyer email from the Paddle transaction |
| `v` | `1` |
| `iat` | Unix seconds when the key was signed. A clock more than 5 minutes ahead is rejected. |
| `exp` | Unix seconds. The key stops working at this time. |
| Customer env | `SIGNALRADAR_PRO_KEY` |

## What the publisher must do before money can arrive

`seller.config.js` already has the public checkout URL and the Ed25519 public key. Do not generate a new keypair, and do not commit `signalradar-pro-private.pem`. Issuing a key still requires the private key that matches the published public key, on your machine only.

### Paddle (payment and CNY payout)

Paddle is the merchant of record. Its help center lists **CNY** as a payout currency when the payout method is **Bank/Wire Transfer**. Payouts are monthly: if the balance is over the threshold (minimum $100), Paddle creates the payout on the 1st and sends it by the 15th. A $15 SWIFT fee can apply, and the receiving bank can charge its own fee. Confirm with your bank which documents it wants for an incoming wire. Currency support does not guarantee every mainland account is accepted.

1. Create a **Paddle Billing** seller account as an individual (not Paddle Classic; Classic is closed to new sellers).
2. Finish identity verification (government ID, and proof of address if Paddle asks). Individuals are not asked for a company registration.
3. In payout / transfer settings, choose **Bank/Wire Transfer** and transfer currency **CNY**. The account name must match the verified legal name. Avoid special characters in bank fields.
4. The buyer URL is `https://seanxin126.github.io/signalradar/#pro`. That live page still has no `#pro` checkout and does not load Paddle.js. It has to show SignalRadar Pro at **$10/month**, your legal name, terms, a refund policy, and a privacy policy, and it has to open Paddle Checkout for price `pri_01m9tjm4enjy1318m6t366rv39` with client token `live_5b12e94dfba4a69d6c66fd02ad7`. Both of those values are public and are already in `checkout.html`.
5. Submit that site under **Paddle → My account → Settings → Website approval**.
6. Set **Checkout → Checkout configuration → Default payment link** to that approved page. Sandbox and live are separate; set the one you are using.
7. Use one product, SignalRadar Pro, at **$10 USD per month**, for both MCP servers. The price id above is the one this repo expects.

### License keys (manual, on your machine)

Paddle will email you when a transaction completes. It will not email the buyer a Pro key. There is no public Paddle endpoint this program can call to check a purchase without a server and an API secret, so this repo does not do that.

1. Keep the private key that matches the public key in `seller.config.js` offline. Do not run `keygen` again. A new keypair would not match the key buyers' servers already trust.
2. competitor-pain-mcp must use the same key. Its verifier expects the raw Ed25519 JWK `x` value, not the PEM. For this public key that value is `Y5nK9aRTawMDqfgxrfZ1N7HfrGHa_oPIpe2Brr48hL4`.
3. Ship this build to customers yourself. This change does not publish to npm or any marketplace.
4. When Paddle shows a completed transaction, issue a key with that existing private key and email it to the buyer address on that transaction:

```bash
node issue-license.js issue --email buyer@example.com --days 35
```

`--days 35` covers one paid month plus a few days. The command prints one `SRPRO1.` line. That line is the whole `SIGNALRADAR_PRO_KEY`.

5. On each renewal, Paddle records another completed transaction. Issue a new key and email it again. If the buyer cancels, is refunded, or does not renew, do not send a replacement. The old key stops working when `exp` passes. That revocation is manual and delayed until expiry. Say that in the email you send with the key.

Customers run this program on their own machine. The signature stops a random string from unlocking Pro. It does not stop someone who edits their local copy of the server. Do not put the private key in the copy they run.
