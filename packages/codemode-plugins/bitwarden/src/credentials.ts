import {
  type CredentialDeclaration,
  type CredentialTarget,
  configChoice,
  grantSchema,
  configBase,
} from "@shiftlabs/codemode";

/**
 * An organization API key (client id and secret), exchanged for a bearer
 * token via the client-credentials grant against Bitwarden's identity
 * service — the cloud one, or the self-hosted instance's own. Requests go
 * to the matching Public API beneath /public/. A self-hosted connection
 * must name its domain; it is never sent to the cloud instead. Its token
 * endpoint must be https, or http on this machine; its API may also be
 * plain http through a network that secures it. The device fields are the
 * fixed client registration Bitwarden's token endpoint requires.
 */
export const bitwardenCredential: CredentialDeclaration = (config) => {
  const selfHosted =
    configChoice(
      config.environment,
      ["cloudHosted", "selfHosted"],
      "cloudHosted",
    ) === "selfHosted";
  const api: CredentialTarget = {
    baseUrl: selfHosted
      ? configBase(config.domain, "api/public/")
      : "https://api.bitwarden.com/public/",
    methods: ["GET", "POST", "PUT", "DELETE"],
  };
  return {
    type: {
      id: "bitwarden",
      methods: {
        oauth2: {
          schema: grantSchema,
          authentication: {
            kind: "oauth2",
            field: "grant",
            definition: {
              id: "bitwarden.oauth2",
              provider: "bitwarden",
              clientCredentials: {
                url: selfHosted
                  ? configBase(config.domain, "identity/connect/token")
                  : "https://identity.bitwarden.com/connect/token",
                clientAuthentication: "client_secret_post",
                parameters: {
                  deviceName: "codemode",
                  deviceType: "2",
                  deviceIdentifier: "codemode",
                },
              },
            },
            renewal: "clientCredentials",
            scopes: ["api.organization"],
          },
          targets: { api },
          probe: {
            target: "api",
            path: "collections",
            method: "GET",
            acceptedStatuses: [200],
          },
        },
      },
    },
    method: "oauth2",
    application: {
      clientId: config.clientId as string,
      clientSecret: config.clientSecret as string | undefined,
    },
  };
};
