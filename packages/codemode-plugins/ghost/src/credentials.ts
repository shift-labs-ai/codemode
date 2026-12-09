import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * An Admin API key (`<id>:<hex secret>`), from which the transport signs a
 * fresh five-minute JWT for every request, sent as `Authorization: Ghost
 * <token>` to the site's unversioned Admin API base. The site URL is public
 * config and must be https, or plain http, which the transport sends only to
 * this machine or through a network that secures it.
 */
export const ghostCredential = staticCredential({
  id: "ghost",
  auth: {
    kind: "static",
    parts: ["adminKey"],
    placements: [
      {
        in: "jwt",
        part: "adminKey",
        name: "Authorization",
        prefix: "Ghost ",
        audience: "/admin/",
      },
    ],
  },
  local: { adminKey: "adminApiKey" },
  targets: (config) => ({
    admin: {
      baseUrl: configBase(config.url, "ghost/api/admin/"),
      methods: ["GET", "POST", "PUT", "DELETE"],
    },
  }),
  probe: {
    target: "admin",
    path: "site/",
    method: "GET",
    acceptedStatuses: [200],
  },
});
