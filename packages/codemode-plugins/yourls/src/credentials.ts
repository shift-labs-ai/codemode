import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * A signature token, appended by the transport as the signature query
 * parameter on the installation's own yourls-api.php. The installation URL
 * is public config and must be https, or plain http, which the transport
 * sends only to this machine or through a network that secures it.
 */
export const yourlsCredential = staticCredential({
  id: "yourls",
  auth: { kind: "queryKey", param: "signature" },
  local: { secret: "signature" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.url, ""),
      methods: ["GET"],
    },
  }),
});
