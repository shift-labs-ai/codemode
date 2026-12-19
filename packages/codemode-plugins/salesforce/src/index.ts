import type { CodemodePluginAPI } from "@shiftlabs/codemode";
import * as t from "typebox";
import {
  SALESFORCE_OAUTH,
  SCOPES,
  salesforceCredential,
} from "./credentials.js";
import { registerMetadataActions } from "./metadata.js";
import { registerQueryActions } from "./query.js";
import {
  registerGenericSObjectActions,
  registerStandardSObjectActions,
} from "./sobjects.js";

export default function salesforce(rl: CodemodePluginAPI) {
  rl.setName("salesforce");
  rl.setVersion("0.3.0");
  rl.setCredential(salesforceCredential);
  rl.setOAuth({
    protocol: SALESFORCE_OAUTH,
    scopes: SCOPES,
    setupHelp: [
      "You need a Salesforce Connected App (or External Client App).",
      "One-time, ~5 minutes.",
      "",
      "PRODUCTION ORGS ONLY. The login host is login.salesforce.com, and",
      "it is pinned: a sandbox's test.salesforce.com login is refused",
      "there, and the failure reads like a bad client id rather than a",
      "wrong host. Connect a sandbox with accessToken or",
      "clientCredentials instead.",
      "",
      "1. Setup → App Manager → New Connected App (classic) — or a New",
      "   External Client App, whose OAuth settings are the same.",
      "2. Tick 'Enable OAuth Settings'.",
      "3. Callback URL — paste exactly:",
      "     {{redirectUri}}",
      `4. Selected OAuth Scopes — add exactly: ${SCOPES.join(", ")}`,
      "     • 'Manage user data via APIs (api)'",
      "     • 'Perform requests at any time (refresh_token,",
      "       offline_access)'",
      "     • 'Access the identity URL service (id, profile, email, …)'",
      "   Without refresh_token the login returns no refresh token and",
      "   the connection dies with its first access token.",
      "5. Leave 'Require Secret for Web Server Flow' ON (the secret is",
      "   sent), and leave 'Require Proof Key for Code Exchange (PKCE)'",
      "   ON — every login here is PKCE S256.",
      "6. Save, then Manage → Edit Policies:",
      "     • Refresh Token Policy: 'Refresh token is valid until",
      "       revoked'. 'Immediately expire refresh token' leaves",
      "       nothing to renew with.",
      "     • Permitted Users / IP Relaxation as your org requires.",
      "   A new app takes a few minutes before its credentials work.",
      "7. Copy the Consumer Key (client ID) and Consumer Secret below.",
      "",
      "The login stores a refresh token and the org's instance URL,",
      "which the token response names — you never type your My Domain.",
      "Access tokens renew themselves from the refresh token.",
    ],
  });
  rl.setConnectionSchema(
    t.Object({
      instanceUrl: t.Optional(
        t.String({
          description:
            "Salesforce API instance URL, e.g. https://your-domain.my.salesforce.com. With oauth2 it is captured from the token response at login; required for static accessToken auth, optional for client credentials when loginUrl is set.",
          env: "SALESFORCE_INSTANCE_URL",
        }),
      ),
      authMethod: t.Optional(
        t.String({
          description:
            "accessToken, clientCredentials or oauth2. Default: oauth2 when refreshToken is set, else clientCredentials when clientId is set, else accessToken.",
          env: "SALESFORCE_AUTH_METHOD",
        }),
      ),
      accessToken: t.Optional(
        t.String({
          description:
            "Salesforce OAuth2 access token. Use for static-token auth; with the OAuth methods this holds the current renewed token.",
          env: "SALESFORCE_ACCESS_TOKEN",
        }),
      ),
      refreshToken: t.Optional(
        t.String({
          description:
            "Salesforce OAuth refresh token (set by `codemode auth salesforce`). Its presence selects the oauth2 method.",
          env: "SALESFORCE_REFRESH_TOKEN",
        }),
      ),
      loginUrl: t.Optional(
        t.String({
          description:
            "Salesforce OAuth token host for client credentials, usually your My Domain URL such as https://your-domain.my.salesforce.com.",
          env: "SALESFORCE_LOGIN_URL",
        }),
      ),
      clientId: t.Optional(
        t.String({
          description:
            "Salesforce Connected App consumer key, for the oauth2 and client credentials flows.",
          env: "SALESFORCE_CLIENT_ID",
        }),
      ),
      clientSecret: t.Optional(
        t.String({
          description:
            "Salesforce Connected App consumer secret, for the oauth2 and client credentials flows.",
          env: "SALESFORCE_CLIENT_SECRET",
        }),
      ),
      apiVersion: t.Optional(
        t.String({
          description:
            "Salesforce REST API version (default v59.0). Accepts vXX.0 or XX.0.",
          env: "SALESFORCE_API_VERSION",
        }),
      ),
    }),
  );

  registerMetadataActions(rl);
  registerQueryActions(rl);
  registerStandardSObjectActions(rl);
  registerGenericSObjectActions(rl);
}
