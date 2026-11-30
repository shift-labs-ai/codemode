import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { gristCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: unknown,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, gristCredential, "grist", {
    target: "api",
    path,
    method,
    query,
    ...(body !== undefined ? { json: body } : {}),
  });
}

export default function grist(rl: CodemodePluginAPI) {
  rl.setName("grist");
  rl.setVersion("0.1.0");
  rl.setCredential(gristCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Grist API key",
      env: "GRIST_API_KEY",
    },
    planType: {
      type: "string",
      required: false,
      description: "free (default), paid, or selfHosted",
      default: "free",
    },
    subdomain: {
      type: "string",
      required: false,
      description: "Subdomain for paid plan",
    },
    selfHostedUrl: {
      type: "string",
      required: false,
      description: "Full URL for self-hosted",
      env: "GRIST_URL",
    },
  });

  rl.registerAction("record.create", {
    access: "write",
    description: "Create records in a table",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Document ID" }),
        tableId: t.String({ description: "Table ID" }),
        records: t.Array(t.Unknown(), { description: "Array of {fields: {col: value}} objects" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, tableId, records } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/records`,
        { records },
      );
    },
  });

  rl.registerAction("record.list", {
    access: "read",
    description: "List records from a table",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Document ID" }),
        tableId: t.String({ description: "Table ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
        sort: t.Optional(t.String({ description: "Sort columns (e.g. 'Name,-Age')" })),
        filter: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Filter as {column: [values]}" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, tableId, limit, sort, filter } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (limit) qs.limit = limit;
      if (sort) qs.sort = sort;
      if (filter) qs.filter = JSON.stringify(filter);
      const data = (await apiRequest(
        ctx,
        "GET",
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/records`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.records;
    },
  });

  rl.registerAction("record.update", {
    access: "write",
    description: "Update records in a table",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Document ID" }),
        tableId: t.String({ description: "Table ID" }),
        records: t.Array(t.Unknown(), { description: "Array of {id, fields: {col: value}} objects" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, tableId, records } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PATCH",
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/records`,
        { records },
      );
    },
  });

  rl.registerAction("record.delete", {
    access: "write",
    description: "Delete records from a table",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Document ID" }),
        tableId: t.String({ description: "Table ID" }),
        rowIds: t.Array(t.Unknown(), { description: "Array of row IDs to delete" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, tableId, rowIds } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/data/delete`,
        rowIds,
      );
    },
  });
}
