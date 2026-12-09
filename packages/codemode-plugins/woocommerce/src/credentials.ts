import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * The store's consumer key and secret as a Basic pair, beneath the
 * connection's own store URL. The store must be https, or plain http, which
 * the transport sends only to this machine or through a network that secures
 * it.
 */
export const woocommerceCredential = staticCredential({
  id: "woocommerce",
  auth: { kind: "basic" },
  local: { username: "consumerKey", password: "consumerSecret" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.url, "wp-json/wc/v3/"),
      methods: ["GET", "POST", "PUT", "DELETE"],
    },
  }),
});
