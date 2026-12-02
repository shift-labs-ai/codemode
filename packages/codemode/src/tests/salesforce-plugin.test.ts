import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import salesforce from "../../../codemode-plugins/salesforce/src/index.js";
import { buildAuthUrl, OAUTH_CALLBACK_URI } from "../core/oauth.js";
import { CredentialRegistry } from "../credentials/registry.js";
import { createPluginAPI } from "../plugin/api.js";
import type { ActionContext, PluginDef } from "../plugin/types.js";
import { getAction, stubFetch } from "./helpers/plugin.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function makeSalesforce(): PluginDef {
  const { api, resolve } = createPluginAPI("salesforce");
  salesforce(api);
  return resolve();
}

/** A connection whose updates land in its config, as the CLI stores them. */
function ctx(config: Record<string, unknown> = {}): ActionContext {
  return {
    connection: {
      name: "salesforce",
      plugin: "salesforce",
      config,
    },
    log: { info() {}, warn() {}, error() {} },
    async updateConnection(change) {
      const patch =
        typeof change === "function" ? await change(config) : change;
      if (patch) Object.assign(config, patch);
    },
  };
}

describe("salesforce plugin", () => {
  it("registers existing actions plus refreshed metadata actions", () => {
    const plugin = makeSalesforce();
    const names = plugin.actions.map((a) => a.name);
    for (const name of [
      "connection.test",
      "auth.identity",
      "limits.get",
      "metadata.objects",
      "soql.query",
      "soql.queryAll",
      "soql.queryPage",
      "soql.queryAllPage",
      "soql.nextPage",
      "account.create",
      "account.get",
      "account.update",
      "account.delete",
      "account.query",
      "account.queryPage",
      "account.upsert",
      "sobject.describe",
    ]) {
      assert.ok(names.includes(name), name);
    }
  });

  it("exchanges client credentials at the My Domain token endpoint once, and signs with the kept token", async () => {
    const plugin = makeSalesforce();
    const seen: Array<{ url: string; method?: string; auth: string | null }> =
      [];
    stubFetch(async (url, init) => {
      seen.push({
        url: String(url),
        method: init?.method,
        auth: new Headers(init?.headers).get("authorization"),
      });
      if (String(url).endsWith("/services/oauth2/token")) {
        const fields = new URLSearchParams(String(init?.body));
        assert.equal(fields.get("grant_type"), "client_credentials");
        assert.equal(fields.get("client_id"), "client");
        assert.equal(fields.get("client_secret"), "secret");
        return Response.json({
          access_token: "tok_test",
          instance_url: "https://example.my.salesforce.com",
          token_type: "Bearer",
        });
      }
      return Response.json({ records: [{ Id: "001", Name: "Acme" }] });
    });

    const context = ctx({
      loginUrl: "https://example.my.salesforce.com",
      clientId: "client",
      clientSecret: "secret",
    });
    const query = { query: "SELECT Id,Name FROM Account LIMIT 1" };
    const result = await getAction(plugin, "soql.query").execute(
      query,
      context,
    );
    await getAction(plugin, "soql.query").execute(query, context);

    assert.deepEqual(result, [{ Id: "001", Name: "Acme" }]);
    assert.deepEqual(seen, [
      {
        url: "https://example.my.salesforce.com/services/oauth2/token",
        method: "POST",
        auth: null,
      },
      {
        url: "https://example.my.salesforce.com/services/data/v59.0/query?q=SELECT+Id%2CName+FROM+Account+LIMIT+1",
        method: "GET",
        auth: "Bearer tok_test",
      },
      {
        url: "https://example.my.salesforce.com/services/data/v59.0/query?q=SELECT+Id%2CName+FROM+Account+LIMIT+1",
        method: "GET",
        auth: "Bearer tok_test",
      },
    ]);
  });

  it("returns Salesforce pagination metadata and fetches next pages on the instance alone", async () => {
    const plugin = makeSalesforce();
    const urls: string[] = [];
    stubFetch(async (url) => {
      urls.push(String(url));
      if (String(url).includes("/query?q=")) {
        return Response.json({
          totalSize: 3,
          done: false,
          nextRecordsUrl: "/services/data/v60.0/query/01g-next",
          records: [{ Id: "001" }],
        });
      }
      return Response.json({
        totalSize: 3,
        done: true,
        records: [{ Id: "002" }, { Id: "003" }],
      });
    });

    const context = ctx({
      instanceUrl: "https://example.my.salesforce.com",
      accessToken: "tok",
      apiVersion: "60.0",
    });
    const page = await getAction(plugin, "soql.queryPage").execute(
      { query: "SELECT Id FROM Account" },
      context,
    );
    const next = await getAction(plugin, "soql.nextPage").execute(
      { nextRecordsUrl: (page as { nextRecordsUrl: string }).nextRecordsUrl },
      context,
    );

    assert.deepEqual((next as { records: unknown[] }).records, [
      { Id: "002" },
      { Id: "003" },
    ]);
    assert.deepEqual(urls, [
      "https://example.my.salesforce.com/services/data/v60.0/query?q=SELECT+Id+FROM+Account",
      "https://example.my.salesforce.com/services/data/v60.0/query/01g-next",
    ]);
    await assert.rejects(
      getAction(plugin, "soql.nextPage").execute(
        { nextRecordsUrl: "https://evil.example/services/data/v60.0/query/x" },
        context,
      ),
      { code: "request_not_allowed" },
    );
    assert.equal(urls.length, 2);
  });

  it("builds write requests with static access token auth, IDs as one segment", async () => {
    const plugin = makeSalesforce();
    const seen: Array<{
      url: string;
      method?: string;
      auth: string | null;
      body: string;
    }> = [];
    stubFetch(async (url, init) => {
      seen.push({
        url: String(url),
        method: init?.method,
        auth: new Headers(init?.headers).get("authorization"),
        body: new TextDecoder().decode(init?.body as Uint8Array),
      });
      return new Response(null, { status: 204 });
    });

    const result = await getAction(plugin, "account.update").execute(
      { id: "001 x", data: { Name: "Acme" } },
      ctx({
        instanceUrl: "https://example.my.salesforce.com",
        accessToken: "tok",
      }),
    );
    assert.deepEqual(result, { success: true, id: "001 x" });
    assert.deepEqual(seen, [
      {
        url: "https://example.my.salesforce.com/services/data/v59.0/sobjects/Account/001%20x",
        method: "PATCH",
        auth: "Bearer tok",
        body: JSON.stringify({ Name: "Acme" }),
      },
    ]);
  });

  it("reads the OAuth identity from the instance's userinfo endpoint", async () => {
    const plugin = makeSalesforce();
    const urls: string[] = [];
    stubFetch(async (url) => {
      urls.push(String(url));
      return Response.json({ user_id: "005" });
    });
    const result = await getAction(plugin, "auth.identity").execute(
      {},
      ctx({
        instanceUrl: "https://example.my.salesforce.com",
        accessToken: "tok",
      }),
    );
    assert.deepEqual(result, { user_id: "005" });
    assert.deepEqual(urls, [
      "https://example.my.salesforce.com/services/oauth2/userinfo",
    ]);
  });

  it("refuses a Lightning UI URL, which serves no API", async () => {
    const plugin = makeSalesforce();
    await assert.rejects(
      getAction(plugin, "account.query").execute(
        { limit: 1 },
        ctx({
          instanceUrl: "https://example.lightning.force.com",
          accessToken: "tok",
        }),
      ),
      { code: "invalid_credentials" },
    );
  });

  it("picks the owner's grant only when the connection holds a refresh token", () => {
    const plugin = makeSalesforce();
    const credential = plugin.credential;
    assert.ok(credential);
    const declare = (config: Record<string, unknown>) => credential(config);
    assert.equal(
      declare({ instanceUrl: "https://x.my.salesforce.com", accessToken: "t" })
        .method,
      "bearer",
    );
    assert.equal(
      declare({
        loginUrl: "https://x.my.salesforce.com",
        clientId: "c",
        clientSecret: "s",
      }).method,
      "clientCredentials",
    );
    // An account carries the app's client beside the grant, so the
    // client ID cannot decide first.
    assert.equal(
      declare({ clientId: "c", clientSecret: "s", refreshToken: "r" }).method,
      "oauth2",
    );
    assert.equal(
      declare({
        authMethod: "clientCredentials",
        loginUrl: "https://x.my.salesforce.com",
        clientId: "c",
        refreshToken: "r",
      }).method,
      "clientCredentials",
    );
    assert.throws(() => declare({ authMethod: "nope", accessToken: "t" }), {
      code: "invalid_credentials",
    });
  });

  it("declares one consent host and captures the instance from the token response", () => {
    const plugin = makeSalesforce();
    const oauth = plugin.oauth;
    assert.ok(oauth);
    assert.equal(oauth.authUrl, undefined);
    assert.equal(oauth.tokenUrl, undefined);
    assert.equal(oauth.authParams, undefined);
    const protocol = oauth.protocol;
    assert.ok(protocol);
    assert.equal(
      protocol.authorization?.url,
      "https://login.salesforce.com/services/oauth2/authorize",
    );
    assert.equal(
      protocol.exchange?.url,
      "https://login.salesforce.com/services/oauth2/token",
    );
    assert.equal(protocol.refresh?.url, protocol.exchange?.url);
    assert.deepEqual(protocol.exchange?.response?.metadata, {
      instanceUrl: "instance_url",
    });
    assert.deepEqual(protocol.refresh?.response?.metadata, {
      instanceUrl: "instance_url",
    });
    assert.deepEqual(oauth.scopes, ["api", "refresh_token", "id"]);
    const credential = plugin.credential;
    assert.ok(credential);
    const selection = credential({ clientId: "c", refreshToken: "r" });
    const method = selection.type.methods.oauth2;
    assert.ok(method.authentication.kind === "oauth2");
    assert.deepEqual(method.authentication.scopes, oauth.scopes);
    // The registry's validation is what checks every endpoint's shape.
    new CredentialRegistry().register(selection.type);
    const url = new URL(
      buildAuthUrl(oauth, {
        clientId: "c",
        redirectUri: OAUTH_CALLBACK_URI,
        state: "s",
        pkceChallenge: "x",
      }),
    );
    assert.equal(url.host, "login.salesforce.com");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("scope"), "api refresh_token id");
  });

  it("renews at the login host and signs the instance with the kept token", async () => {
    const plugin = makeSalesforce();
    const seen: Array<{ url: string; method?: string; auth: string | null }> =
      [];
    stubFetch(async (url, init) => {
      seen.push({
        url: String(url),
        method: init?.method,
        auth: new Headers(init?.headers).get("authorization"),
      });
      if (String(url).endsWith("/services/oauth2/token")) {
        const fields = new URLSearchParams(String(init?.body));
        assert.equal(fields.get("grant_type"), "refresh_token");
        assert.equal(fields.get("refresh_token"), "r1");
        assert.equal(fields.get("client_id"), "client");
        assert.equal(fields.get("client_secret"), "secret");
        return Response.json({
          access_token: "tok_user",
          instance_url: "https://example.my.salesforce.com",
          token_type: "Bearer",
        });
      }
      return Response.json({ records: [{ Id: "001" }] });
    });

    const config: Record<string, unknown> = {
      clientId: "client",
      clientSecret: "secret",
      refreshToken: "r1",
      instanceUrl: "https://example.my.salesforce.com",
    };
    const context = ctx(config);
    const query = { query: "SELECT Id FROM Account LIMIT 1" };
    const result = await getAction(plugin, "soql.query").execute(
      query,
      context,
    );
    await getAction(plugin, "soql.query").execute(query, context);

    assert.deepEqual(result, [{ Id: "001" }]);
    assert.deepEqual(seen, [
      {
        url: "https://login.salesforce.com/services/oauth2/token",
        method: "POST",
        auth: null,
      },
      {
        url: "https://example.my.salesforce.com/services/data/v59.0/query?q=SELECT+Id+FROM+Account+LIMIT+1",
        method: "GET",
        auth: "Bearer tok_user",
      },
      {
        url: "https://example.my.salesforce.com/services/data/v59.0/query?q=SELECT+Id+FROM+Account+LIMIT+1",
        method: "GET",
        auth: "Bearer tok_user",
      },
    ]);
    assert.equal(config.accessToken, "tok_user");
    assert.equal(typeof config.authTokenRevision, "string");
    assert.equal(config.instanceUrl, "https://example.my.salesforce.com");
  });

  it("waits at the login host until the token response names the instance", async () => {
    const plugin = makeSalesforce();
    const seen: string[] = [];
    stubFetch(async (url) => {
      seen.push(String(url));
      assert.equal(new URL(String(url)).host, "login.salesforce.com");
      if (String(url).endsWith("/services/oauth2/token")) {
        return Response.json({
          access_token: "tok_user",
          instance_url: "https://example.my.salesforce.com",
          token_type: "Bearer",
        });
      }
      return Response.json({ records: [] });
    });

    // A consent stores the refresh token alone: no instance yet. The
    // target is fixed before the renewal answers, so the first call
    // stays whole on the login host — and the renewal's instance lands
    // in the connection for every call after it.
    const config: Record<string, unknown> = {
      clientId: "client",
      clientSecret: "secret",
      refreshToken: "r1",
    };
    const context = ctx(config);
    await getAction(plugin, "soql.query").execute(
      { query: "SELECT Id FROM Account" },
      context,
    );
    assert.deepEqual(seen, [
      "https://login.salesforce.com/services/oauth2/token",
      "https://login.salesforce.com/services/data/v59.0/query?q=SELECT+Id+FROM+Account",
    ]);
    assert.equal(config.instanceUrl, "https://example.my.salesforce.com");

    const urls: string[] = [];
    stubFetch(async (url) => {
      urls.push(String(url));
      return Response.json({ records: [] });
    });
    await getAction(plugin, "soql.query").execute(
      { query: "SELECT Id FROM Account" },
      context,
    );
    assert.deepEqual(urls, [
      "https://example.my.salesforce.com/services/data/v59.0/query?q=SELECT+Id+FROM+Account",
    ]);
  });

  it("keeps the Lightning refusal and target enforcement under the owner's grant", async () => {
    const plugin = makeSalesforce();
    await assert.rejects(
      getAction(plugin, "account.query").execute(
        { limit: 1 },
        ctx({
          instanceUrl: "https://example.lightning.force.com",
          refreshToken: "r1",
          clientId: "c",
          clientSecret: "s",
        }),
      ),
      { code: "invalid_credentials" },
    );
    const urls: string[] = [];
    stubFetch(async (url) => {
      urls.push(String(url));
      return Response.json({ records: [] });
    });
    await assert.rejects(
      getAction(plugin, "soql.nextPage").execute(
        { nextRecordsUrl: "https://evil.example/services/data/v59.0/query/x" },
        ctx({
          instanceUrl: "https://example.my.salesforce.com",
          refreshToken: "r1",
          clientId: "c",
          clientSecret: "s",
          accessToken: "tok",
        }),
      ),
      { code: "request_not_allowed" },
    );
    assert.equal(urls.length, 0);
  });
});
