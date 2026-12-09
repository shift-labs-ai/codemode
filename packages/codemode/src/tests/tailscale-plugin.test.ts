/**
 * The tailscale plugin: Tailscale's API v2, as the OAuth client's own
 * tailnet ("-"), signed with the client's token.
 *
 * Pinned here: where each kind of call goes and what it sends — the
 * devices with every field, the policy as JSON, an auth key with the
 * tags, flags and expiry asked for, skipping the tailnet's device
 * approval only when asked — that the token is requested from
 * api.tailscale.com with the client's id and secret in the form, and
 * that every action changing the tailnet is a write.
 */

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import tailscale from "../../../codemode-plugins/tailscale/src/index.js";
import { createPluginAPI } from "../plugin/api.js";
import type { ActionContext } from "../plugin/types.js";
import { stubFetch } from "./helpers/plugin.js";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function plugin() {
  const { api, resolve } = createPluginAPI("tailscale");
  tailscale(api);
  return resolve();
}

function context(): ActionContext {
  const connection = {
    name: "tailscale",
    plugin: "tailscale",
    config: { clientId: "kClient", clientSecret: "tskey-client-secret" },
  };
  return {
    connection,
    log: { info() {}, warn() {}, error() {} },
    async updateConnection(change) {
      connection.config = {
        ...connection.config,
        ...(typeof change === "function"
          ? await change(connection.config)
          : change),
      };
    },
  };
}

function record() {
  const seen: Array<{
    method: string;
    url: string;
    accept: string | null;
    body: string;
  }> = [];
  const tokens: URLSearchParams[] = [];
  stubFetch(async (url, init) => {
    if (String(url) === "https://api.tailscale.com/api/v2/oauth/token") {
      tokens.push(new URLSearchParams(String(init?.body)));
      return Response.json({ access_token: "tok", expires_in: 3600 });
    }
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), "Bearer tok");
    seen.push({
      method: init?.method ?? "GET",
      url: String(url),
      accept: headers.get("accept"),
      body: init?.body ? Buffer.from(init.body as Uint8Array).toString() : "",
    });
    return Response.json({ ok: true });
  });
  return { seen, tokens };
}

const run = (name: string, input: unknown, ctx = context()) => {
  const action = plugin().actions.find((a) => a.name === name);
  assert.ok(action, name);
  return action.execute(input, ctx);
};

describe("tailscale", () => {
  it("signs in as the OAuth client, against api.tailscale.com", async () => {
    const { tokens } = record();
    await run("device.list", {});
    assert.equal(tokens.length, 1);
    assert.equal(tokens[0].get("grant_type"), "client_credentials");
    assert.equal(tokens[0].get("client_id"), "kClient");
    assert.equal(tokens[0].get("client_secret"), "tskey-client-secret");
  });

  it("lists the client's own tailnet's devices with every field", async () => {
    const { seen } = record();
    await run("device.list", {});
    assert.deepEqual(
      seen.map((s) => `${s.method} ${s.url}`),
      ["GET https://api.tailscale.com/api/v2/tailnet/-/devices?fields=all"],
    );
  });

  it("reads the policy as JSON", async () => {
    const { seen } = record();
    await run("policy.get", {});
    assert.equal(seen[0].url, "https://api.tailscale.com/api/v2/tailnet/-/acl");
    assert.equal(seen[0].accept, "application/json");
  });

  it("creates an auth key with the tags, flags and expiry asked for", async () => {
    const { seen } = record();
    await run("key.create", {
      tags: ["tag:server"],
      ephemeral: true,
      expirySeconds: 3600,
      description: "new db",
    });
    assert.equal(seen[0].method, "POST");
    assert.deepEqual(JSON.parse(seen[0].body), {
      capabilities: {
        devices: {
          create: {
            reusable: false,
            ephemeral: true,
            preauthorized: false,
            tags: ["tag:server"],
          },
        },
      },
      expirySeconds: 3600,
      description: "new db",
    });
  });

  it("skips the tailnet's device approval only when asked", async () => {
    const { seen } = record();
    await run("key.create", { tags: ["tag:server"], preauthorized: true });
    assert.equal(
      JSON.parse(seen[0].body).capabilities.devices.create.preauthorized,
      true,
    );
  });

  it("refuses a device id that would leave its path", async () => {
    const { seen } = record();
    await assert.rejects(
      async () => run("device.delete", { deviceId: "../tailnet/-/acl" }),
      { code: "request_not_allowed" },
    );
    assert.deepEqual(seen, []);
  });

  it("declares every action that changes the tailnet a write", () => {
    const writes = plugin()
      .actions.filter((a) => a.access === "write")
      .map((a) => a.name)
      .sort();
    assert.deepEqual(writes, [
      "device.authorize",
      "device.delete",
      "device.tags.set",
      "key.create",
      "key.delete",
      "policy.set",
    ]);
  });
});
