import { configBase, staticCredential } from "@shiftlabs/codemode";

const DEFAULT_BASE = "https://api.typesafe.ai";

/**
 * A TypeSafe API key, sent as a bearer to the configured base's /v1/
 * endpoints. The base URL is public config, defaults to the hosted API, and
 * must be https, or plain http, which the transport sends only to this
 * machine or through a network that secures it.
 */
export const typesafeCredential = staticCredential({
  id: "typesafe",
  auth: { kind: "bearer" },
  local: { secret: "apiKey" },
  targets: (config) => {
    const raw = config.baseUrl;
    const base =
      typeof raw === "string" && raw.trim() ? raw.trim() : DEFAULT_BASE;
    return {
      api: {
        baseUrl: configBase(base, "v1/"),
        methods: ["GET", "POST"],
      },
    };
  },
  probe: {
    target: "api",
    path: "models",
    method: "GET",
    acceptedStatuses: [200],
  },
});
