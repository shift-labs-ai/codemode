import { type CredentialDeclaration, grantSchema } from "@shiftlabs/codemode";

/**
 * A Tailscale OAuth client, by client credentials: the token is the
 * client's, with the scopes the tailnet's admin gave it, and reaches the
 * tailnet the client belongs to. Token and API both stay on
 * api.tailscale.com.
 */
export const tailscaleCredential: CredentialDeclaration = (config) => ({
  type: {
    id: "tailscale",
    methods: {
      oauth2: {
        schema: grantSchema,
        authentication: {
          kind: "oauth2",
          field: "grant",
          renewal: "clientCredentials",
          definition: {
            id: "tailscale.oauth2",
            provider: "tailscale",
            clientCredentials: {
              url: "https://api.tailscale.com/api/v2/oauth/token",
              clientAuthentication: "client_secret_post",
            },
          },
        },
        targets: {
          api: {
            baseUrl: "https://api.tailscale.com/api/v2/",
            methods: ["GET", "POST", "PATCH", "DELETE"],
          },
        },
      },
    },
  },
  method: "oauth2",
  application: {
    clientId: config.clientId as string,
    ...(typeof config.clientSecret === "string"
      ? { clientSecret: config.clientSecret }
      : {}),
  },
});
