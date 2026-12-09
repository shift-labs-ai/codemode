import { configBase, staticCredential } from "@shiftlabs/codemode";

/** An access token, sent as `Authorization: Token token={token}` to the
 *  connection's own Zammad instance beneath /api/v1/. The instance URL is
 *  public config and must be https, or plain http, which the transport
 *  sends only to this machine or through a network that secures it. */
export const zammadCredential = staticCredential({
  id: "zammad",
  auth: { kind: "apiKey", header: "Authorization", prefix: "Token token=" },
  local: { secret: "token" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.url, "api/v1/"),
      methods: ["GET", "POST", "PUT", "DELETE"],
    },
  }),
});
