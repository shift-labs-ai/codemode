import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { zammadCredential } from "./credentials.js";
import * as t from "typebox";
import type { TSchema } from "typebox";

async function api(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, zammadCredential, "zammad", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

function registerCrud(
  rl: CodemodePluginAPI,
  resource: string,
  plural: string,
  createSchema: Record<string, TSchema>,
) {
  rl.registerAction(`${resource}.create`, {
    access: "write",
    description: `Create a ${resource}`,
    inputSchema: t.Object(createSchema, { additionalProperties: false }),
    async execute(input, ctx) {
      return api(ctx, "POST", plural, input as Record<string, unknown>);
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
      return api(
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
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { per_page: p.limit ?? 100 };
      return api(ctx, "GET", plural, undefined, qs);
    },
  });

  rl.registerAction(`${resource}.update`, {
    access: "write",
    description: `Update a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "PUT",
        `${plural}/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  rl.registerAction(`${resource}.delete`, {
    access: "write",
    description: `Delete a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "DELETE",
        `${plural}/${pathSegment((input as Record<string, unknown>).id)}`,
      );
      return { success: true };
    },
  });
}

export default function zammad(rl: CodemodePluginAPI) {
  rl.setName("zammad");
  rl.setVersion("0.1.0");
  rl.setCredential(zammadCredential);
  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Zammad instance URL",
      env: "ZAMMAD_URL",
    },
    token: {
      type: "string",
      required: true,
      description: "Zammad access token",
      env: "ZAMMAD_TOKEN",
    },
  });

  registerCrud(rl, "user", "users", {
    firstname: t.String(),
    lastname: t.String(),
    email: t.Optional(t.String()),
  });
  registerCrud(rl, "organization", "organizations", {
    name: t.String(),
  });
  registerCrud(rl, "group", "groups", {
    name: t.String(),
  });

  // ── Ticket (special: includes article) ──────────────

  rl.registerAction("ticket.create", {
    access: "write",
    description: "Create a ticket",
    inputSchema: t.Object(
      {
        title: t.String(),
        group: t.String(),
        customer: t.String({ description: "Customer email" }),
        articleBody: t.String(),
        articleSubject: t.Optional(t.String()),
        articleInternal: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        title: p.title,
        group: p.group,
        customer: p.customer,
        article: { body: p.articleBody, internal: p.articleInternal ?? false },
      };
      if (p.articleSubject)
        (body.article as Record<string, unknown>).subject = p.articleSubject;
      return api(ctx, "POST", "tickets", body);
    },
  });

  rl.registerAction("ticket.get", {
    access: "read",
    description: "Get a ticket with articles",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const id = (input as Record<string, unknown>).id;
      const ticket = (await api(
        ctx,
        "GET",
        `tickets/${pathSegment(id)}`,
      )) as Record<string, unknown>;
      ticket.articles = await api(
        ctx,
        "GET",
        `ticket_articles/by_ticket/${pathSegment(id)}`,
      );
      return ticket;
    },
  });

  rl.registerAction("ticket.list", {
    access: "read",
    description: "List tickets",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs: Record<string, unknown> = {
        per_page: ((input ?? {}) as Record<string, unknown>).limit ?? 100,
      };
      return api(ctx, "GET", "tickets", undefined, qs);
    },
  });

  rl.registerAction("ticket.update", {
    access: "write",
    description: "Update a ticket",
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "PUT",
        `tickets/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("ticket.delete", {
    access: "write",
    description: "Delete a ticket",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "DELETE",
        `tickets/${pathSegment((input as Record<string, unknown>).id)}`,
      );
      return { success: true };
    },
  });

  // ── User extras ─────────────────────────────────────

  rl.registerAction("user.getSelf", {
    access: "read",
    description: "Get the current user",
    inputSchema: t.Object({}, { additionalProperties: false }),
    async execute(_input, ctx) {
      return api(ctx, "GET", "users/me");
    },
  });

  rl.registerAction("user.search", {
    access: "read",
    description: "Search users",
    inputSchema: t.Object(
      {
        query: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { query: p.query };
      if (p.limit) qs.per_page = p.limit;
      return api(ctx, "GET", "users/search", undefined, qs);
    },
  });
}
