import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * The Nitro admin password, sent as the X-NITRO-PASS header to the
 * appliance's /nitro/v1/ base. The username is public config and rides as
 * the X-NITRO-USER companion header. The appliance URL must be https, or
 * plain http, which the transport sends only to this machine or through a
 * network that secures it.
 */
export const netscalerAdcCredential = staticCredential({
  id: "netscalerAdc",
  auth: { kind: "apiKey", header: "X-NITRO-PASS" },
  local: { secret: "password" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.url, "nitro/v1/"),
      methods: ["POST", "DELETE"],
      allowedHeaders: ["X-NITRO-USER"],
    },
  }),
});
