// Public seller settings. These ship with the server. They are not secrets.
// Replace every REPLACE_WITH value after the Paddle account exists.
// Leave them as written until then: Pro stays off, and the free tier still runs.
export const sellerConfig = {
  // Paste the checkout URL Paddle gives you. Do not invent an id.
  // Hosted checkout (if your live account has it) looks like:
  //   https://pay.paddle.io/checkout/hsc_...
  // Sandbox hosted checkout uses https://sandbox-pay.paddle.io/checkout/hsc_...
  // If live hosted checkout is not available, use the https URL of the approved
  // page that opens Paddle Checkout (checkout.html in this repo).
  paddleCheckoutUrl: "https://pay.paddle.io/checkout/REPLACE_WITH_PADDLE_HOSTED_CHECKOUT_ID",

  // Ed25519 SPKI public key from `node issue-license.js keygen`.
  // Paste the public key only. Keep signalradar-pro-private.pem offline.
  licensePublicKeyPem: "REPLACE_WITH_ED25519_PUBLIC_KEY_PEM",
};
