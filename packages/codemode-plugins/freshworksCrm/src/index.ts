import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { freshworksCrmCredential } from "./credentials.js";
import * as t from "typebox";

function req(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, freshworksCrmCredential, "freshworksCrm", {
    target: "api",
    path: endpoint.replace(/^\//, ""),
    method,
    query: qs,
    ...(body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? { json: body }
      : {}),
  });
}

function unwrap(data: unknown): unknown {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const keys = Object.keys(data as Record<string, unknown>);
    if (keys.length === 1) return (data as Record<string, unknown>)[keys[0]];
  }
  return data;
}

function registerCrud(
  rl: CodemodePluginAPI,
  resource: string,
  apiPath: string,
  wrapKey: string,
  opts?: { noDelete?: boolean; noGet?: boolean; noList?: boolean },
) {
  rl.registerAction(`${resource}.create`, {
    access: "write",
    description: `Create a ${resource}`,
    inputSchema: t.Object(
      {
        properties: t.Record(t.String(), t.Unknown(), { description: `${resource} properties` }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { properties } = input as { properties: Record<string, unknown> };
      return unwrap(await req(ctx, "POST", apiPath, { [wrapKey]: properties }));
    },
  });

  if (!opts?.noGet) {
    rl.registerAction(`${resource}.get`, {
      access: "read",
      description: `Get a ${resource} by ID`,
      inputSchema: t.Object(
        {
          id: t.Number({ description: `${resource} ID` }),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        return unwrap(
          await req(
            ctx,
            "GET",
            `${apiPath}/${pathSegment((input as { id: number }).id)}`,
          ),
        );
      },
    });
  }

  if (!opts?.noList) {
    rl.registerAction(`${resource}.list`, {
      access: "read",
      description: `List ${resource}s`,
      inputSchema: t.Object(
        {
          limit: t.Optional(t.Number({ description: "Max results" })),
          page: t.Optional(t.Number({ description: "Page number" })),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        const { limit, page } = (input ?? {}) as Record<string, unknown>;
        const qs: Record<string, unknown> = {};
        if (limit) qs.per_page = limit;
        if (page) qs.page = page;
        return unwrap(await req(ctx, "GET", apiPath, undefined, qs));
      },
    });
  }

  rl.registerAction(`${resource}.update`, {
    access: "write",
    description: `Update a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.Number({ description: `${resource} ID` }),
        properties: t.Record(t.String(), t.Unknown(), { description: "Fields to update" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, properties } = input as {
        id: number;
        properties: Record<string, unknown>;
      };
      return unwrap(
        await req(ctx, "PUT", `${apiPath}/${pathSegment(id)}`, {
          [wrapKey]: properties,
        }),
      );
    },
  });

  if (!opts?.noDelete) {
    rl.registerAction(`${resource}.delete`, {
      access: "write",
      description: `Delete a ${resource}`,
      inputSchema: t.Object(
        {
          id: t.Number({ description: `${resource} ID` }),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        await req(
          ctx,
          "DELETE",
          `${apiPath}/${pathSegment((input as { id: number }).id)}`,
        );
        return { success: true };
      },
    });
  }
}

export default function freshworksCrm(rl: CodemodePluginAPI) {
  rl.setName("freshworksCrm");
  rl.setVersion("0.1.0");
  rl.setCredential(freshworksCrmCredential);

  rl.setConnectionSchema({
    domain: {
      type: "string",
      required: true,
      description: "Freshworks CRM subdomain",
      env: "FRESHWORKS_CRM_DOMAIN",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "Freshworks CRM API key",
      env: "FRESHWORKS_CRM_API_KEY",
    },
  });

  registerCrud(rl, "account", "/sales_accounts", "sales_account");
  registerCrud(rl, "appointment", "/appointments", "appointment");
  registerCrud(rl, "contact", "/contacts", "contact");
  registerCrud(rl, "deal", "/deals", "deal");
  registerCrud(rl, "note", "/notes", "note", { noGet: true, noList: true });
  registerCrud(rl, "salesActivity", "/sales_activities", "sales_activity");
  registerCrud(rl, "task", "/tasks", "task");

  // ── Search ──────────────────────────────────────────

  rl.registerAction("search.query", {
    access: "read",
    description: "Search across entities using a query string",
    inputSchema: t.Object(
      {
        query: t.String({ description: "Search query" }),
        entities: t.Optional(t.String({ description: "Comma-separated entities to search (contact, deal, sales_account)" })),
        perPage: t.Optional(t.Number({ description: "Results per page" })),
        page: t.Optional(t.Number({ description: "Page number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { query, entities, perPage, page } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = { q: query };
      if (entities) qs.entities = entities;
      if (perPage) qs.per_page = perPage;
      if (page) qs.page = page;
      return req(ctx, "GET", "/search", undefined, qs);
    },
  });

  rl.registerAction("search.lookup", {
    access: "read",
    description: "Lookup a record by field value",
    inputSchema: t.Object(
      {
        query: t.String({ description: "Value to search" }),
        field: t.String({ description: "Field to search (e.g. email, name)" }),
        entities: t.Optional(t.String({ description: "Entity type to search" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { query, field, entities } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { q: query, f: field };
      if (entities) qs.entities = entities;
      return req(ctx, "GET", "/lookup", undefined, qs);
    },
  });
}
