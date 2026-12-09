import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * The bot token, which Telegram takes as the path segment bot<token> on the
 * Bot API: api.telegram.org, or the connection's own Bot API server, by
 * https or by plain http, which the transport sends only to this machine
 * or through a network that secures it.
 */
export const telegramCredential = staticCredential({
  id: "telegram",
  auth: {
    kind: "static",
    parts: ["token"],
    placements: [{ in: "path", part: "token", prefix: "bot" }],
  },
  local: { token: "accessToken" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.baseUrl || "https://api.telegram.org", ""),
      methods: ["POST"],
    },
  }),
});
