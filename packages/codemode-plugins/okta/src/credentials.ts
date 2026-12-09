import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * An SSWS API token, sent as `Authorization: SSWS {token}` to the
 * configured org's /api/v1/ base. The org URL is public config and must
 * be https, or plain http, which the transport sends only to this machine
 * or through a network that secures it.
 */
export const oktaCredential = staticCredential({
  id: "okta",
  auth: { kind: "apiKey", header: "Authorization", prefix: "SSWS " },
  local: { secret: "apiToken" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.url, "api/v1/"),
      methods: ["GET", "POST", "DELETE"],
    },
  }),
  probe: {
    target: "api",
    path: "users/me",
    method: "GET",
    acceptedStatuses: [200],
  },
});
