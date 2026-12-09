import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * An API key, sent as the Api-Key header beneath /api/ of the configured
 * region base (US default, EU override). The base is public config and must
 * be https, or plain http, which the transport sends only to this machine or
 * through a network that secures it.
 */
export const iterableCredential = staticCredential({
  id: "iterable",
  auth: { kind: "apiKey", header: "Api-Key" },
  local: { secret: "apiKey" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.region ?? "https://api.iterable.com", "api/"),
      methods: ["GET", "POST", "DELETE"],
    },
  }),
});
