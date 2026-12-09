import {
  AuthError,
  type CredentialDeclaration,
  type CredentialType,
  configBase,
  configChoice,
  grantSchema,
} from "@shiftlabs/codemode";

/**
 * A client-credentials OAuth grant: the token comes from the configured
 * auth server (cloud, optionally tenant-qualified) or the on-premise app's
 * /auth/token, and signs as a bearer against the configured resource API
 * base. Every URL is public config. A token URL must be https, or http
 * on this machine; the resource API may also be plain http through a
 * network that secures it.
 */
export const halopsaCredential: CredentialDeclaration = (config) => {
  let tokenUrl =
    configChoice(config.hostingType, ["cloud", "on-premise"], "cloud") ===
    "on-premise"
      ? configBase(config.appUrl, "auth/token")
      : configBase(config.authUrl, "token");
  if (config.tenant !== undefined) {
    if (typeof config.tenant !== "string" || !config.tenant)
      throw new AuthError("invalid_credentials");
    tokenUrl += `?tenant=${encodeURIComponent(config.tenant)}`;
  }
  const scope =
    typeof config.scope === "string" && config.scope ? config.scope : "all";
  const type: CredentialType = {
    id: "halopsa",
    methods: {
      oauth2: {
        schema: grantSchema,
        authentication: {
          kind: "oauth2",
          field: "grant",
          renewal: "clientCredentials",
          definition: {
            id: "halopsa.oauth2",
            provider: "halopsa",
            clientCredentials: {
              url: tokenUrl,
              clientAuthentication: "client_secret_post",
            },
          },
          scopes: [scope],
        },
        targets: {
          api: {
            baseUrl: configBase(config.resourceApiUrl, ""),
            methods: ["GET", "POST", "PUT", "DELETE"],
          },
        },
      },
    },
  };
  return {
    type,
    method: "oauth2",
    application: {
      clientId: config.clientId as string,
      clientSecret: config.clientSecret as string | undefined,
    },
  };
};
