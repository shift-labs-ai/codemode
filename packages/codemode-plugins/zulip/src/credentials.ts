import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * The bot's email and API key as a Basic pair, beneath the connection's own
 * Zulip server. The server must be https, or plain http, which the transport
 * sends only to this machine or through a network that secures it.
 */
export const zulipCredential = staticCredential({
  id: "zulip",
  auth: { kind: "basic" },
  local: { username: "email", password: "apiKey" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.url, "api/v1/"),
      methods: ["GET", "POST", "PATCH", "DELETE"],
    },
  }),
});
