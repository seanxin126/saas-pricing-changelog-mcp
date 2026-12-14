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

Checkout (placeholder until the publisher pastes the real Paddle link):

https://pay.paddle.io/checkout/REPLACE_WITH_PADDLE_HOSTED_CHECKOUT_ID

Paddle takes the payment. Paddle Billing does not create or validate license keys, and new sellers cannot use Paddle Classic (the old product that emailed keys). This server checks an Ed25519 signature locally, so it does not need a license server. **Issuing keys is manual:** after Paddle shows a paid transaction, the publisher runs `issue-license.js` and emails the key.

A missing key, a random string, a bad signature, or an expired key stays on the free tier. The tool reply includes the checkout link and how to set the key.

### Customer setup

1. Pay through the Paddle checkout link above once the publisher has replaced the placeholder.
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

The same key and the same checkout are meant for [competitor-pain-mcp](https://github.com/seanxin126/competitor-pain-mcp) as well. One SignalRadar Pro purchase unlocks both servers when that repo verifies the same key format (below). Do not put a Paddle API key in the MCP config.

## Key format (shared)

| Field | Value |
| :--- | :--- |
| Token | `SRPRO1.<base64url payload>.<base64url signature>` |
| Signature | Ed25519 over the exact payload bytes |
| Payload | JSON keys in order `exp`, `product`, `sub`, `v` |
| `product` | `signalradar-pro` |
| `sub` | Buyer email from the Paddle transaction |
| `v` | `1` |
| `exp` | Unix seconds. The key stops working at this time. |
| Customer env | `SIGNALRADAR_PRO_KEY` |

`license.js` is the verifier. competitor-pain-mcp can copy `license.js` and `seller.config.js` and use the same public key.

## What the publisher must do before money can arrive

Nothing in this repository charges a card yet. The checkout URL and the license public key are placeholders. Fill them in after creating the Paddle account. Do not commit `signalradar-pro-private.pem`.

### Paddle (payment and CNY payout)

Paddle is the merchant of record. Its help center lists **CNY** as a payout currency when the payout method is **Bank/Wire Transfer**. Payouts are monthly: if the balance is over the threshold (minimum $100), Paddle creates the payout on the 1st and sends it by the 15th. A $15 SWIFT fee can apply, and the receiving bank can charge its own fee. Confirm with your bank which documents it wants for an incoming wire. Currency support does not guarantee every mainland account is accepted.

1. Create a **Paddle Billing** seller account as an individual (not Paddle Classic; Classic is closed to new sellers).
2. Finish identity verification (government ID, and proof of address if Paddle asks). Individuals are not asked for a company registration.
3. In payout / transfer settings, choose **Bank/Wire Transfer** and transfer currency **CNY**. The account name must match the verified legal name. Avoid special characters in bank fields.
4. Publish an HTTPS page that Paddle can review. It must show SignalRadar Pro at **$10/month**, what free vs Pro includes, your legal name, terms, a refund policy, and a privacy policy. `checkout.html` in this repo is a starter for that page. Replace every `REPLACE_WITH_` value on it, including `REPLACE_WITH_YOUR_LEGAL_NAME`, terms, refund, privacy, `REPLACE_WITH_PADDLE_CLIENT_TOKEN`, and `REPLACE_WITH_PADDLE_PRICE_ID`. The current GitHub Pages site is not a checkout.
5. Submit that site under **Paddle → My account → Settings → Website approval**.
6. Set **Checkout → Checkout configuration → Default payment link** to that approved page. Sandbox and live are separate; set the one you are using.
7. Create one product, for example **SignalRadar Pro**, and one recurring price of **$10 USD per month**. Use this single price for both MCP servers. Do not add a second product if one purchase should unlock both.
8. Create a client-side token under **Paddle → My account → Settings → Authentication → Client-side tokens**. Live tokens start with `live_`. Sandbox tokens start with `test_`. Put it only in the hosted `checkout.html`. It is public. Do not put a secret API key in this repo or in the HTML file.
9. Copy the price id (`pri_...`) into `checkout.html`.
10. Put the customer-facing checkout URL into `seller.config.js` as `paddleCheckoutUrl`, or set `PADDLE_CHECKOUT_URL` in the environment you ship:
    - If the live account offers **Hosted checkout**, create one and paste the URL Paddle shows. Live URLs look like `https://pay.paddle.io/checkout/hsc_...`. Sandbox URLs use `https://sandbox-pay.paddle.io/checkout/hsc_...`. Do not invent the id.
    - If live hosted checkout is not available on the account, use the `https://` URL of the approved page that hosts `checkout.html`.
    - Leave the `REPLACE_WITH_PADDLE_HOSTED_CHECKOUT_ID` placeholder in place until that URL exists. While it is still there, the server tells buyers the link is not live.

### License keys (manual, on your machine)

Paddle will email you when a transaction completes. It will not email the buyer a Pro key. There is no public Paddle endpoint this program can call to check a purchase without a server and an API secret, so this repo does not do that.

1. On your own computer, run `node issue-license.js keygen`. It writes `signalradar-pro-private.pem` and prints the public key. Keep the private key offline. Never commit it, never paste it into the MCP, and never put it on a webhook host.
2. Paste the printed public key into `seller.config.js` as `licensePublicKeyPem`, or set `SIGNALRADAR_LICENSE_PUBLIC_KEY` where the server runs. This value is public. Until it replaces `REPLACE_WITH_ED25519_PUBLIC_KEY_PEM`, every key stays on the free tier.
3. Ship that build to customers yourself. This change does not publish to npm or any marketplace.
4. When Paddle shows a completed transaction, issue a key and email it to the buyer address on that transaction:

```bash
node issue-license.js issue --email buyer@example.com --days 35
```

`--days 35` covers one paid month plus a few days. The command prints one `SRPRO1.` line. That line is the whole `SIGNALRADAR_PRO_KEY`.

5. On each renewal, Paddle records another completed transaction. Issue a new key and email it again. If the buyer cancels, is refunded, or does not renew, do not send a replacement. The old key stops working when `exp` passes. That revocation is manual and delayed until expiry. Say that in the email you send with the key.

Customers run this program on their own machine. The signature stops a random string from unlocking Pro. It does not stop someone who edits their local copy of the server. Do not put the private key in the copy they run.
