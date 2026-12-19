import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * An API key, sent as a bearer to the connection's own TheHive instance
 * beneath /api/. The instance URL is public config and must be https, or
 * plain http, which the transport sends only to this machine or through a
 * network that secures it.
 */
export const thehiveProjectCredential = staticCredential({
  id: "thehiveProject",
  auth: { kind: "bearer" },
  local: { secret: "apiKey" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.url, "api/"),
      methods: ["GET", "POST", "PATCH", "DELETE"],
    },
  }),
});
