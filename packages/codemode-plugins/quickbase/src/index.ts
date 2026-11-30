import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { quickbaseCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: unknown,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, quickbaseCredential, "quickbase", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    headers: {
      "QB-Realm-Hostname": String(ctx.connection.config.hostname ?? ""),
    },
    ...(body !== undefined ? { json: body } : {}),
  });
}

export default function quickbase(rl: CodemodePluginAPI) {
  rl.setName("quickbase");
  rl.setVersion("0.1.0");
  rl.setCredential(quickbaseCredential);

  rl.setConnectionSchema({
    hostname: {
      type: "string",
      required: true,
      description: "QuickBase realm hostname (e.g. mycompany.quickbase.com)",
      env: "QUICKBASE_HOSTNAME",
    },
    userToken: {
      type: "string",
      required: true,
      description: "QuickBase user token",
      env: "QUICKBASE_USER_TOKEN",
    },
  });

  rl.registerAction("field.list", {
    access: "read",
    description: "List all fields for a table",
    inputSchema: t.Object(
      {
        tableId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(ctx, "GET", "fields", undefined, {
        tableId: p.tableId,
      })) as unknown[];
      if (p.limit) return data.slice(0, p.limit as number);
      return data;
    },
  });

  rl.registerAction("file.delete", {
    access: "write",
    description: "Delete a file attachment",
    inputSchema: t.Object(
      {
        tableId: t.String(),
        recordId: t.String(),
        fieldId: t.String(),
        versionNumber: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tableId, recordId, fieldId, versionNumber } = input as Record<
        string,
        unknown
      >;
      return apiRequest(
        ctx,
        "DELETE",
        `files/${pathSegment(tableId)}/${pathSegment(recordId)}/${pathSegment(fieldId)}/${pathSegment(versionNumber)}`,
      );
    },
  });

  rl.registerAction("record.create", {
    access: "write",
    description: "Create records in a QuickBase table",
    inputSchema: t.Object(
      {
        tableId: t.String(),
        data: t.Array(t.Unknown(), { description: 'Array of record objects with field IDs as keys, e.g. [{"6": {"value": "test"}}]' }),
        fieldsToReturn: t.Optional(t.Array(t.Unknown(), { description: "Array of field IDs to return (default: [3])" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { to: p.tableId, data: p.data };
      body.fieldsToReturn = (p.fieldsToReturn as number[]) ?? [3];
      return apiRequest(ctx, "POST", "records", body);
    },
  });

  rl.registerAction("record.delete", {
    access: "write",
    description: "Delete records matching a query",
    inputSchema: t.Object(
      {
        tableId: t.String(),
        where: t.String({ description: "Query string, e.g. {3.EX.123}" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tableId, where } = input as Record<string, unknown>;
      return apiRequest(ctx, "DELETE", "records", {
        from: tableId,
        where,
      });
    },
  });

  rl.registerAction("record.query", {
    access: "read",
    description: "Query records from a table",
    inputSchema: t.Object(
      {
        tableId: t.String(),
        where: t.Optional(t.String({ description: "Query string filter" })),
        select: t.Optional(t.Array(t.Unknown(), { description: "Array of field IDs to return" })),
        sortBy: t.Optional(t.Array(t.Unknown(), { description: "Array of sort objects [{fieldId, order: 'ASC'|'DESC'}]" })),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = { from: p.tableId };
      if (p.where) body.where = p.where;
      if (p.select) body.select = p.select;
      if (p.sortBy) body.sortBy = p.sortBy;
      if (p.limit) body.options = { top: p.limit };
      return apiRequest(ctx, "POST", "records/query", body);
    },
  });

  rl.registerAction("record.upsert", {
    access: "write",
    description: "Create or update records (upsert) using a merge field",
    inputSchema: t.Object(
      {
        tableId: t.String(),
        mergeFieldId: t.Number({ description: "Field ID used as the merge key" }),
        data: t.Array(t.Unknown(), { description: "Array of record objects" }),
        fieldsToReturn: t.Optional(t.Array(t.Unknown(), { description: "Array of field IDs to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        to: p.tableId,
        data: p.data,
        mergeFieldId: p.mergeFieldId,
      };
      body.fieldsToReturn = (p.fieldsToReturn as number[]) ?? [3];
      return apiRequest(ctx, "POST", "records", body);
    },
  });

  rl.registerAction("report.get", {
    access: "read",
    description: "Get report metadata",
    inputSchema: t.Object(
      {
        tableId: t.String(),
        reportId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tableId, reportId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `reports/${pathSegment(reportId)}`,
        undefined,
        {
          tableId,
        },
      );
    },
  });

  rl.registerAction("report.run", {
    access: "read",
    description: "Run a report and get results",
    inputSchema: t.Object(
      {
        tableId: t.String(),
        reportId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { tableId: p.tableId };
      if (p.limit) qs.top = p.limit;
      return apiRequest(
        ctx,
        "POST",
        `reports/${pathSegment(p.reportId)}/run`,
        {},
        qs,
      );
    },
  });
}
