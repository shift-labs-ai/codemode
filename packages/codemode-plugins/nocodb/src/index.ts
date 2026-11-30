import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { nocodbCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: unknown,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, nocodbCredential, "nocodb", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body !== undefined ? { json: body } : {}),
  });
}

async function paginate(
  ctx: ActionContext,
  endpoint: string,
  qs: Record<string, unknown> = {},
): Promise<unknown[]> {
  const all: unknown[] = [];
  qs.limit = 100;
  qs.offset = 0;
  let isLast = false;
  while (!isLast) {
    const data = (await apiRequest(
      ctx,
      "GET",
      endpoint,
      undefined,
      qs,
    )) as Record<string, unknown>;
    const list = (data.list ?? []) as unknown[];
    all.push(...list);
    const pageInfo = data.pageInfo as Record<string, unknown> | undefined;
    isLast = pageInfo?.isLastPage === true || list.length === 0;
    qs.offset = (qs.offset as number) + (qs.limit as number);
  }
  return all;
}

export default function nocodb(rl: CodemodePluginAPI) {
  rl.setName("nocodb");
  rl.setVersion("0.1.0");
  rl.setCredential(nocodbCredential);

  rl.setConnectionSchema({
    host: {
      type: "string",
      required: true,
      description: "NocoDB host URL (e.g. https://nocodb.example.com)",
      env: "NOCODB_HOST",
    },
    apiToken: {
      type: "string",
      required: true,
      description: "NocoDB API token (xc-token)",
      env: "NOCODB_API_TOKEN",
    },
  });

  rl.registerAction("row.create", {
    access: "write",
    description: "Create one or more rows in a NocoDB table (v2 API)",
    inputSchema: t.Object(
      {
        tableId: t.String({ description: "Table ID" }),
        rows: t.Array(t.Unknown(), { description: "Array of row objects to create" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tableId, rows } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `tables/${pathSegment(tableId)}/records`,
        rows,
      );
    },
  });

  rl.registerAction("row.get", {
    access: "read",
    description: "Get a single row by ID",
    inputSchema: t.Object(
      {
        tableId: t.String({ description: "Table ID" }),
        rowId: t.String({ description: "Row ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tableId, rowId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `tables/${pathSegment(tableId)}/records/${pathSegment(rowId)}`,
      );
    },
  });

  rl.registerAction("row.list", {
    access: "read",
    description: "List rows from a NocoDB table",
    inputSchema: t.Object(
      {
        tableId: t.String({ description: "Table ID" }),
        limit: t.Optional(t.Number({ description: "Max rows to return (default: all)" })),
        where: t.Optional(t.String({ description: "Filter formula, e.g. (name,like,example%)" })),
        sort: t.Optional(t.String({ description: "Sort string, e.g. -fieldName for desc" })),
        fields: t.Optional(t.String({ description: "Comma-separated field names to return" })),
        viewId: t.Optional(t.String({ description: "View ID to filter by" })),
        offset: t.Optional(t.Number({ description: "Offset for pagination" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const endpoint = `tables/${pathSegment(p.tableId)}/records`;
      const qs: Record<string, unknown> = {};
      if (p.where) qs.where = p.where;
      if (p.sort) qs.sort = p.sort;
      if (p.fields) qs.fields = p.fields;
      if (p.viewId) qs.viewId = p.viewId;
      if (p.offset) qs.offset = p.offset;

      if (p.limit) {
        qs.limit = p.limit;
        const data = (await apiRequest(
          ctx,
          "GET",
          endpoint,
          undefined,
          qs,
        )) as Record<string, unknown>;
        return data.list;
      }
      return paginate(ctx, endpoint, qs);
    },
  });

  rl.registerAction("row.update", {
    access: "write",
    description:
      "Update one or more rows (include primary key in each row object)",
    inputSchema: t.Object(
      {
        tableId: t.String({ description: "Table ID" }),
        rows: t.Array(t.Unknown(), { description: "Array of row objects with primary key included" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tableId, rows } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PATCH",
        `tables/${pathSegment(tableId)}/records`,
        rows,
      );
    },
  });

  rl.registerAction("row.delete", {
    access: "write",
    description: "Delete one or more rows by ID",
    inputSchema: t.Object(
      {
        tableId: t.String({ description: "Table ID" }),
        ids: t.Array(t.Unknown(), { description: "Array of objects with primary key, e.g. [{Id: 1}, {Id: 2}]" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tableId, ids } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "DELETE",
        `tables/${pathSegment(tableId)}/records`,
        ids,
      );
    },
  });
}
