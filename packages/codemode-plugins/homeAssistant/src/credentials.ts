import { configBase, configFlag, staticCredential } from "@shiftlabs/codemode";

/**
 * A long-lived access token, sent as a bearer to the instance's own /api/
 * base, over the scheme `ssl` selects. The plain http that `ssl: false`
 * (the default) selects is sent only to this machine or through a network
 * that secures it, and refused as insecure_transport otherwise.
 */
export const homeAssistantCredential = staticCredential({
  id: "homeAssistant",
  auth: { kind: "bearer" },
  local: { secret: "accessToken" },
  targets: (config) => {
    const scheme = configFlag(config.ssl) ? "https" : "http";
    return {
      api: {
        baseUrl: configBase(
          `${scheme}://${String(config.host)}:${config.port ?? 8123}`,
          "api/",
        ),
        methods: ["GET", "POST"],
      },
    };
  },
  probe: {
    target: "api",
    path: "config",
    method: "GET",
    acceptedStatuses: [200],
  },
});
