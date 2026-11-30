import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { wordpressCredential } from "./credentials.js";
import * as t from "typebox";

async function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, wordpressCredential, "wordpress", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

function registerContentCrud(
  rl: CodemodePluginAPI,
  resource: string,
  plural: string,
) {
  rl.registerAction(`${resource}.create`, {
    access: "write",
    description: `Create a ${resource}`,
    inputSchema: t.Object(
      {
        title: t.String(),
        content: t.Optional(t.String()),
        status: t.Optional(t.String({ description: "publish, draft, pending, private" })),
        slug: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, "POST", plural, input as Record<string, unknown>);
    },
  });

  rl.registerAction(`${resource}.get`, {
    access: "read",
    description: `Get a ${resource} by ID`,
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `${plural}/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction(`${resource}.list`, {
    access: "read",
    description: `List ${plural}`,
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        search: t.Optional(t.String()),
        status: t.Optional(t.String()),
        orderby: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.per_page = p.limit;
      if (p.search) qs.search = p.search;
      if (p.status) qs.status = p.status;
      if (p.orderby) qs.orderby = p.orderby;
      return apiRequest(ctx, "GET", plural, undefined, qs);
    },
  });

  rl.registerAction(`${resource}.update`, {
    access: "write",
    description: `Update a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.String(),
        title: t.Optional(t.String()),
        content: t.Optional(t.String()),
        status: t.Optional(t.String()),
        slug: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...fields } = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", `${plural}/${pathSegment(id)}`, fields);
    },
  });

  rl.registerAction(`${resource}.delete`, {
    access: "write",
    description: `Delete a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.String(),
        force: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.force) qs.force = "true";
      return apiRequest(
        ctx,
        "DELETE",
        `${plural}/${pathSegment(p.id)}`,
        undefined,
        qs,
      );
    },
  });
}

export default function wordpress(rl: CodemodePluginAPI) {
  rl.setName("wordpress");
  rl.setVersion("0.1.0");
  rl.setCredential(wordpressCredential);
  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "WordPress site URL",
      env: "WORDPRESS_URL",
    },
    username: {
      type: "string",
      required: true,
      description: "WordPress username",
      env: "WORDPRESS_USERNAME",
    },
    password: {
      type: "string",
      required: true,
      description: "WordPress application password",
      env: "WORDPRESS_PASSWORD",
    },
  });

  registerContentCrud(rl, "post", "posts");
  registerContentCrud(rl, "page", "pages");

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.create", {
    access: "write",
    description: "Create a user",
    inputSchema: t.Object(
      {
        username: t.String(),
        email: t.String(),
        password: t.String(),
        name: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, "POST", "users", input as Record<string, unknown>);
    },
  });

  rl.registerAction("user.get", {
    access: "read",
    description: "Get a user by ID",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `users/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction("user.list", {
    access: "read",
    description: "List users",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        search: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.per_page = p.limit;
      if (p.search) qs.search = p.search;
      return apiRequest(ctx, "GET", "users", undefined, qs);
    },
  });

  rl.registerAction("user.update", {
    access: "write",
    description: "Update a user",
    inputSchema: t.Object(
      {
        id: t.String(),
        name: t.Optional(t.String()),
        email: t.Optional(t.String()),
        description: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...fields } = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", `users/${pathSegment(id)}`, fields);
    },
  });

  rl.registerAction("user.delete", {
    access: "write",
    description: "Delete the current user",
    inputSchema: t.Object(
      {
        reassign: t.String({ description: "User ID to reassign content to" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, "DELETE", "users/me", undefined, {
        reassign: (input as Record<string, unknown>).reassign,
        force: "true",
      });
    },
  });
}
