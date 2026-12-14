// Public seller settings. These ship with the server. They are not secrets.
// The checkout URL is the public landing page. The key below is the Ed25519
// public key only. Do not replace it with a newly generated key, and do not
// put the private key in this file.
export const sellerConfig = {
  paddleCheckoutUrl: "https://seanxin126.github.io/signalradar/#pro",

  licensePublicKeyPem: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAY5nK9aRTawMDqfgxrfZ1N7HfrGHa/oPIpe2Brr48hL4=
-----END PUBLIC KEY-----`,
};
