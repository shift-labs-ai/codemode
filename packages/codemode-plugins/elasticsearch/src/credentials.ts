import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * An optional username and password, sent as HTTP Basic to the cluster;
 * without them, requests go unsigned. The cluster URL is public config and
 * must be https, or plain http, which the transport sends only to this
 * machine or through a network that secures it.
 */
export const elasticsearchCredential = staticCredential({
  id: "elasticsearch",
  auth: { kind: "basic" },
  local: { username: "username", password: "password" },
  optional: true,
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.baseUrl, ""),
      methods: ["GET", "POST", "PUT", "DELETE"],
    },
  }),
});
