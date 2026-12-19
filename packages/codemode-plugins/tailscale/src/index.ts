import {
  type ActionContext,
  type CodemodePluginAPI,
  credentialJson,
  type HttpMethod,
  pathSegment,
} from "@shiftlabs/codemode";
import * as t from "typebox";
import { tailscaleCredential } from "./credentials.js";

/** The tailnet the OAuth client belongs to, as Tailscale's API names it. */
const TAILNET = "tailnet/-";

function api(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  extra: { json?: unknown; query?: Record<string, unknown> } = {},
): Promise<unknown> {
  return credentialJson(ctx, tailscaleCredential, "tailscale", {
    target: "api",
    path,
    method,
    ...extra,
  });
}

const deviceId = t.String({
  description: "The device's id (nodeId or id from device.list)",
});
const DeviceId = t.Object({ deviceId }, { additionalProperties: false });
const Empty = t.Object({}, { additionalProperties: false });

/**
 * Tailscale's API: the tailnet's devices, auth keys, access policy, users
 * and DNS. What a call may do is what the OAuth client's scopes allow;
 * every action that changes the tailnet is a write. An agent that may
 * write the policy may widen its own reach: grant that scope on purpose.
 */
export default function tailscale(rl: CodemodePluginAPI) {
  rl.setName("tailscale");
  rl.setVersion("0.1.0");
  rl.setCredential(tailscaleCredential);
  rl.setConnectionSchema({
    clientId: {
      type: "string",
      required: true,
      description: "Tailscale OAuth client ID",
      env: "TAILSCALE_CLIENT_ID",
    },
    clientSecret: {
      type: "string",
      required: true,
      description:
        "Tailscale OAuth client secret. Its scopes decide what the agent may read and change.",
      env: "TAILSCALE_CLIENT_SECRET",
    },
  });

  // ── Devices ──
  rl.registerAction("device.list", {
    access: "read",
    description:
      "List the tailnet's devices: name, addresses, tags, OS, whether online and when last seen.",
    inputSchema: Empty,
    execute: (_input, ctx) =>
      api(ctx, "GET", `${TAILNET}/devices`, { query: { fields: "all" } }),
  });
  rl.registerAction("device.get", {
    access: "read",
    description: "One device, with its routes and tags.",
    inputSchema: DeviceId,
    execute: (input, ctx) =>
      api(ctx, "GET", `device/${pathSegment(input.deviceId)}`, {
        query: { fields: "all" },
      }),
  });
  rl.registerAction("device.delete", {
    access: "write",
    hints: { destructive: true },
    description: "Remove a device from the tailnet.",
    inputSchema: DeviceId,
    execute: (input, ctx) =>
      api(ctx, "DELETE", `device/${pathSegment(input.deviceId)}`),
  });
  rl.registerAction("device.tags.set", {
    access: "write",
    description:
      'Replace a device\'s tags, such as ["tag:server"]. Its access follows its tags.',
    inputSchema: t.Object(
      { deviceId, tags: t.Array(t.String({ pattern: "^tag:" })) },
      { additionalProperties: false },
    ),
    execute: (input, ctx) =>
      api(ctx, "POST", `device/${pathSegment(input.deviceId)}/tags`, {
        json: { tags: input.tags },
      }),
  });
  rl.registerAction("device.authorize", {
    access: "write",
    description:
      "Approve, or take back approval of, a device on a tailnet that requires it.",
    inputSchema: t.Object(
      { deviceId, authorized: t.Boolean() },
      { additionalProperties: false },
    ),
    execute: (input, ctx) =>
      api(ctx, "POST", `device/${pathSegment(input.deviceId)}/authorized`, {
        json: { authorized: input.authorized },
      }),
  });

  // ── Auth keys ──
  rl.registerAction("key.list", {
    access: "read",
    description:
      "List the tailnet's auth keys and their expiry. Never their secrets.",
    inputSchema: Empty,
    execute: (_input, ctx) => api(ctx, "GET", `${TAILNET}/keys`),
  });
  rl.registerAction("key.create", {
    access: "write",
    description:
      "Create an auth key a new device joins with. Its secret is answered once: hand it on through a secure form, never into a chat.",
    inputSchema: t.Object(
      {
        tags: t.Array(t.String({ pattern: "^tag:" }), {
          description: "Tags the device joins with",
        }),
        reusable: t.Optional(
          t.Boolean({
            description:
              "Whether more than one device may join with it. Default: false",
          }),
        ),
        ephemeral: t.Optional(
          t.Boolean({
            description:
              "Whether a device that joins with it is removed once it goes offline. Default: false",
          }),
        ),
        preauthorized: t.Optional(
          t.Boolean({
            description:
              "Whether a device that joins with it skips the tailnet's device approval. Default: false, as Tailscale's: a tailnet that approves devices keeps approving them",
          }),
        ),
        expirySeconds: t.Optional(
          t.Integer({
            minimum: 1,
            description:
              "How long the key may be used. Default: Tailscale's, 90 days",
          }),
        ),
        description: t.Optional(
          t.String({
            maxLength: 50,
            description: "A note shown beside the key in the admin console",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    execute: (input, ctx) =>
      api(ctx, "POST", `${TAILNET}/keys`, {
        json: {
          capabilities: {
            devices: {
              create: {
                reusable: input.reusable ?? false,
                ephemeral: input.ephemeral ?? false,
                preauthorized: input.preauthorized ?? false,
                tags: input.tags,
              },
            },
          },
          ...(input.expirySeconds
            ? { expirySeconds: input.expirySeconds }
            : {}),
          ...(input.description ? { description: input.description } : {}),
        },
      }),
  });
  rl.registerAction("key.delete", {
    access: "write",
    hints: { destructive: true },
    description: "Revoke an auth key.",
    inputSchema: t.Object(
      { keyId: t.String() },
      { additionalProperties: false },
    ),
    execute: (input, ctx) =>
      api(ctx, "DELETE", `${TAILNET}/keys/${pathSegment(input.keyId)}`),
  });

  // ── Access policy ──
  rl.registerAction("policy.get", {
    access: "read",
    description: "The tailnet's access policy (tags, grants, tests), as JSON.",
    inputSchema: Empty,
    // JSON, not HuJSON: every request sends Accept: application/json.
    execute: (_input, ctx) => api(ctx, "GET", `${TAILNET}/acl`),
  });
  rl.registerAction("policy.validate", {
    access: "read",
    description:
      "Check a policy without saving it: Tailscale runs its tests and answers what fails. Changes nothing.",
    inputSchema: t.Object(
      { policy: t.Record(t.String(), t.Unknown()) },
      { additionalProperties: false },
    ),
    execute: (input, ctx) =>
      api(ctx, "POST", `${TAILNET}/acl/validate`, { json: input.policy }),
  });
  rl.registerAction("policy.set", {
    access: "write",
    hints: { destructive: true },
    description:
      "Replace the tailnet's whole access policy. Tailscale runs its tests first and refuses a policy that fails them. Validate it first, and show the person what changes.",
    inputSchema: t.Object(
      { policy: t.Record(t.String(), t.Unknown()) },
      { additionalProperties: false },
    ),
    execute: (input, ctx) =>
      api(ctx, "POST", `${TAILNET}/acl`, { json: input.policy }),
  });

  // ── People and DNS ──
  rl.registerAction("user.list", {
    access: "read",
    description: "List the tailnet's users and their roles.",
    inputSchema: Empty,
    execute: (_input, ctx) => api(ctx, "GET", `${TAILNET}/users`),
  });
  rl.registerAction("dns.nameservers.get", {
    access: "read",
    description: "The tailnet's DNS nameservers.",
    inputSchema: Empty,
    execute: (_input, ctx) => api(ctx, "GET", `${TAILNET}/dns/nameservers`),
  });
  rl.registerAction("dns.preferences.get", {
    access: "read",
    description: "Whether MagicDNS is on.",
    inputSchema: Empty,
    execute: (_input, ctx) => api(ctx, "GET", `${TAILNET}/dns/preferences`),
  });
}
