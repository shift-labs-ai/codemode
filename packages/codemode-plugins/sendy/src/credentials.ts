import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * An API key, added by the transport as the api_key field of every form call
 * to the connection's own Sendy installation. The installation URL is public
 * config and must be https, or plain http, which the transport sends only to
 * this machine or through a network that secures it.
 */
export const sendyCredential = staticCredential({
  id: "sendy",
  auth: {
    kind: "static",
    parts: ["key"],
    placements: [{ in: "body", part: "key", name: "api_key" }],
  },
  local: { key: "apiKey" },
  targets: (config) => ({
    api: { baseUrl: configBase(config.url, ""), methods: ["POST"] },
  }),
});
