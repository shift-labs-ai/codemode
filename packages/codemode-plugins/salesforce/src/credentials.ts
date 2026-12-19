import {
  AuthError,
  type CredentialDeclaration,
  type CredentialTarget,
  type CredentialType,
  configChoice,
  grantSchema,
  httpsBase,
  type OAuth2Definition,
  staticCredential,
} from "@shiftlabs/codemode";

/**
 * Salesforce's production login host: one consent endpoint, one token
 * endpoint, for the code exchange and every renewal after it. Sandbox
 * orgs (test.salesforce.com) are refused by this host and are out of
 * scope — a sandbox connects with accessToken or clientCredentials
 * instead.
 */
const LOGIN_HOST = "https://login.salesforce.com";
export const SALESFORCE_AUTH_URL = `${LOGIN_HOST}/services/oauth2/authorize`;
export const SALESFORCE_TOKEN_URL = `${LOGIN_HOST}/services/oauth2/token`;

/**
 * What an owner's consent asks for. `refresh_token` is what yields a
 * refresh token at all — a grant without one dies with its first access
 * token — and `id` is what the userinfo endpoint answers for.
 */
export const SCOPES = ["api", "refresh_token", "id"];

/**
 * The org's API instance, which the token response names and a person
 * never types: Salesforce issues tokens at one host and serves the REST
 * API at another, and only the response says which. Kept as the
 * connection's `instanceUrl`, the field both other methods read.
 */
const INSTANCE = { metadata: { instanceUrl: "instance_url" } } as const;

/**
 * One definition for the consent, the code exchange and the renewal. The
 * consent host is pinned: the authorization endpoint is the only one a
 * person's browser reaches, and it cannot be derived from a connection
 * that does not exist yet. Not `salesforce.oauth2` — that id is the
 * client-credentials definition's, and taking it would re-bind existing
 * connections' authority for no reason.
 */
export const SALESFORCE_OAUTH: OAuth2Definition = {
  id: "salesforce.user",
  provider: "salesforce",
  authorization: { url: SALESFORCE_AUTH_URL },
  exchange: {
    url: SALESFORCE_TOKEN_URL,
    clientAuthentication: "client_secret_post",
    response: INSTANCE,
  },
  refresh: {
    url: SALESFORCE_TOKEN_URL,
    clientAuthentication: "client_secret_post",
    response: INSTANCE,
  },
};

/**
 * A path beneath the org's My Domain URL. A Lightning UI host serves no
 * API, and is refused as invalid_credentials.
 */
function myDomain(value: unknown, path: string): string {
  const url = httpsBase(value, path);
  if (/\.lightning\.force\.com$/i.test(new URL(url).hostname))
    throw new AuthError("invalid_credentials");
  return url;
}

/** The REST API on the org's My Domain instance. */
function api(config: Readonly<Record<string, unknown>>): CredentialTarget {
  return {
    baseUrl: myDomain(config.instanceUrl ?? config.loginUrl, ""),
    methods: ["GET", "POST", "PATCH", "DELETE"],
  };
}

const accessToken = staticCredential({
  id: "salesforce",
  auth: { kind: "bearer" },
  local: { secret: "accessToken" },
  targets: (config) => ({ api: api(config) }),
});

/**
 * A static access token as a bearer, a Connected App's client
 * credentials exchanged at the My Domain token endpoint, or an owner's
 * grant: a refresh token from the hosted consent, renewed at the login
 * host; each signs the REST API on the org's My Domain instance.
 * `authMethod` picks one; without it, a connection holding a refresh
 * token uses the owner's grant — an account carries the app's client ID
 * beside it, so the client ID cannot decide first — else one naming a
 * client ID uses client credentials, and any other uses its token. The
 * renewed access token is stored as `accessToken` under both OAuth
 * methods, so a token alone does not decide.
 */
export const salesforceCredential: CredentialDeclaration = (config) => {
  const method = configChoice(
    config.authMethod ??
      (config.refreshToken
        ? "oauth2"
        : config.clientId
          ? "clientCredentials"
          : "accessToken"),
    ["accessToken", "clientCredentials", "oauth2"],
    "accessToken",
  );
  // The grant's instance is known only after its first token response
  // (`instance_url`, kept by the definition above), and a target is fixed
  // before any renewal runs. Until the connection carries it, the owner's
  // grant stays whole on the login host — a Salesforce host, never a
  // third party — rather than refusing to declare; the other methods
  // still require their instance up front.
  const cfg =
    method === "oauth2" && !config.instanceUrl && !config.loginUrl
      ? { ...config, instanceUrl: LOGIN_HOST }
      : config;
  const token = accessToken(cfg);
  const type: CredentialType = {
    id: "salesforce",
    methods: {
      ...token.type.methods,
      clientCredentials: {
        schema: grantSchema,
        authentication: {
          kind: "oauth2",
          field: "grant",
          renewal: "clientCredentials",
          definition: {
            id: "salesforce.oauth2",
            provider: "salesforce",
            clientCredentials: {
              url: myDomain(
                cfg.loginUrl ?? cfg.instanceUrl,
                "services/oauth2/token",
              ),
              clientAuthentication: "client_secret_post",
            },
          },
        },
        targets: { api: api(cfg) },
      },
      oauth2: {
        schema: grantSchema,
        authentication: {
          kind: "oauth2",
          field: "grant",
          // The token is the grant's — issued by the login host for the
          // Connected App — not the instance target's. Hashing the
          // authority on the grant keeps it stable when the renewal
          // itself writes `instanceUrl` into the connection, which
          // would otherwise re-bind the selection out from under the
          // token it just minted.
          grant: "salesforce",
          renewal: "refresh",
          scopes: SCOPES,
          definition: SALESFORCE_OAUTH,
        },
        // No probe: the cheapest GET needs an API version, and
        // connection.test already is the check.
        targets: { api: api(cfg) },
      },
    },
  };
  if (method === "accessToken") return { ...token, type };
  return {
    type,
    method,
    application: {
      clientId: config.clientId as string,
      ...(typeof config.clientSecret === "string"
        ? { clientSecret: config.clientSecret }
        : {}),
    },
  };
};
