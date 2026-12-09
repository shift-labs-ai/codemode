import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * An API token, appended by the transport as the token query parameter on
 * the connection's own Cockpit instance beneath /api/. The instance URL is
 * public config and must be https, or plain http, which the transport sends
 * only to this machine or through a network that secures it.
 */
export const cockpitCredential = staticCredential({
  id: "cockpit",
  auth: { kind: "queryKey", param: "token" },
  local: { secret: "accessToken" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.url, "api/"),
      methods: ["GET", "POST"],
    },
  }),
});
