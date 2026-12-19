import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * An optional access token, sent as a bearer to the registry; without one,
 * public reads go unsigned. The registry URL is public config and must be
 * https, or plain http, which the transport sends only to this machine or
 * through a network that secures it. A scoped package name travels as one
 * encoded segment.
 */
export const npmCredential = staticCredential({
  id: "npm",
  auth: { kind: "bearer" },
  local: { secret: "token" },
  optional: true,
  targets: (config) => ({
    registry: {
      baseUrl: configBase(
        config.registryUrl ?? "https://registry.npmjs.org",
        "",
      ),
      methods: ["GET", "PUT"],
      encodedSlashes: true,
    },
  }),
});
