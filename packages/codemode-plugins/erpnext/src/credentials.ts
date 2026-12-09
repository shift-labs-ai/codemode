import { configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * The API key and secret joined as `token {apiKey}:{apiSecret}` in the
 * Authorization header, on the configured instance's own /api/ base. The
 * host is public config and must be https, or plain http, which the
 * transport sends only to this machine or through a network that secures it.
 */
export const erpnextCredential = staticCredential({
  id: "erpnext",
  auth: { kind: "apiKey", header: "Authorization", prefix: "token " },
  local: {
    secret: {
      concat: [{ field: "apiKey" }, { value: ":" }, { field: "apiSecret" }],
    },
  },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.host, "api/"),
      methods: ["GET", "POST", "PUT", "DELETE"],
    },
  }),
  probe: {
    target: "api",
    path: "method/frappe.auth.get_logged_user",
    method: "GET",
    acceptedStatuses: [200],
  },
});
