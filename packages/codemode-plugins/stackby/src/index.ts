import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { stackbyCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: unknown,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, stackbyCredential, "stackby", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    ...(body !== undefined ? { json: body } : {}),
  });
}

export default function stackby(rl: CodemodePluginAPI) {
  rl.setName("stackby");
  rl.setVersion("0.1.0");
  rl.setCredential(stackbyCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Stackby API key",
      env: "STACKBY_API_KEY",
    },
  });

  rl.registerAction("row.read", {
    access: "read",
    description: "Read a row by ID",
    inputSchema: t.Object(
      {
        stackId: t.String(),
        table: t.String(),
        rowId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "GET",
        `rowlist/${pathSegment(p.stackId)}/${pathSegment(p.table)}`,
        undefined,
        { rowIds: p.rowId },
      )) as Array<Record<string, unknown>>;
      return data.map((d) => d.field);
    },
  });

  rl.registerAction("row.list", {
    access: "read",
    description: "List rows from a table",
    inputSchema: t.Object(
      {
        stackId: t.String(),
        table: t.String(),
        view: t.Optional(t.String()),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.view) qs.view = p.view;
      if (p.limit) qs.maxrecord = p.limit;
      const data = (await apiRequest(
        ctx,
        "GET",
        `rowlist/${pathSegment(p.stackId)}/${pathSegment(p.table)}`,
        undefined,
        qs,
      )) as Array<Record<string, unknown>>;
      return data.map((d) => d.field);
    },
  });

  rl.registerAction("row.append", {
    access: "write",
    description: "Append rows to a table",
    inputSchema: t.Object(
      {
        stackId: t.String(),
        table: t.String(),
        records: t.Array(t.Unknown(), { description: "Array of objects [{field: {col1: val1, col2: val2}}]" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "POST",
        `rowcreate/${pathSegment(p.stackId)}/${pathSegment(p.table)}`,
        { records: p.records },
      )) as Array<Record<string, unknown>>;
      return data.map((d) => d.field);
    },
  });

  rl.registerAction("row.delete", {
    access: "write",
    description: "Delete a row by ID",
    inputSchema: t.Object(
      {
        stackId: t.String(),
        table: t.String(),
        rowId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "DELETE",
        `rowdelete/${pathSegment(p.stackId)}/${pathSegment(p.table)}`,
        undefined,
        { rowIds: p.rowId },
      );
    },
  });
}
