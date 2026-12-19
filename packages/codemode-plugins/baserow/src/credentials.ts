import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * A database token, sent as `Authorization: Token {token}` to the
 * configured host's /api/ base — Baserow's cloud unless the connection
 * names a self-hosted one: https, or plain http, which the transport
 * sends only to this machine or through a network that secures it.
 */
export const baserowCredential = staticCredential({
  id: "baserow",
  auth: { kind: "apiKey", header: "Authorization", prefix: "Token " },
  local: { secret: "token" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.host ?? "https://api.baserow.io", "api/"),
      methods: ["GET", "POST", "PATCH", "DELETE"],
    },
  }),
});
