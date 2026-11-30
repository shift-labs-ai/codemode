import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { codaCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, codaCredential, "coda", {
    target: "api",
    path,
    method,
    query,
    // DELETE carries a body where Coda names the rows to delete.
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

async function paginateAll(
  ctx: ActionContext,
  path: string,
  qs?: Record<string, unknown>,
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let pageToken: string | undefined;
  while (true) {
    const q = { ...qs } as Record<string, unknown>;
    if (pageToken) q.pageToken = pageToken;
    const data = (await apiRequest(ctx, "GET", path, undefined, q)) as Record<
      string,
      unknown
    >;
    const items = (data.items as unknown[]) ?? [];
    results.push(...items);
    if (limit && results.length >= limit) return results.slice(0, limit);
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken as string;
  }
  return results;
}

export default function coda(rl: CodemodePluginAPI) {
  rl.setName("coda");
  rl.setVersion("0.1.0");
  rl.setCredential(codaCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Coda API token",
      env: "CODA_ACCESS_TOKEN",
    },
  });

  // ── Table Row ───────────────────────────────────────

  rl.registerAction("table.createRow", {
    access: "write",
    description: "Create/upsert a row in a table",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        tableId: t.String({ description: "Table ID" }),
        cells: t.Record(t.String(), t.Unknown(), { description: "Column-value pairs" }),
        keyColumns: t.Optional(t.Array(t.Unknown(), { description: "Key columns for upsert" })),
        disableParsing: t.Optional(t.Boolean({ description: "Disable value parsing" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, tableId, cells, keyColumns, disableParsing } =
        input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (disableParsing) qs.disableParsing = true;
      const row = Object.entries(cells as Record<string, unknown>).map(
        ([column, value]) => ({ column, value }),
      );
      const body: Record<string, unknown> = { rows: [{ cells: row }] };
      if (keyColumns) body.keyColumns = keyColumns;
      return apiRequest(
        ctx,
        "POST",
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/rows`,
        body,
        qs,
      );
    },
  });

  rl.registerAction("table.getRow", {
    access: "read",
    description: "Get a row by ID",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        tableId: t.String({ description: "Table ID" }),
        rowId: t.String({ description: "Row ID or name" }),
        useColumnNames: t.Optional(t.Boolean({ description: "Use column names (default: true)" })),
        valueFormat: t.Optional(t.String({ description: "Value format: simple, simpleWithArrays, rich" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        docId,
        tableId,
        rowId,
        useColumnNames = true,
        valueFormat,
      } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { useColumnNames };
      if (valueFormat) qs.valueFormat = valueFormat;
      const data = (await apiRequest(
        ctx,
        "GET",
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/rows/${pathSegment(rowId)}`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      return { id: data.id, ...(data.values as Record<string, unknown>) };
    },
  });

  rl.registerAction("table.listRows", {
    access: "read",
    description: "List rows in a table",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        tableId: t.String({ description: "Table ID" }),
        query: t.Optional(t.String({ description: "Search query" })),
        sortBy: t.Optional(t.String({ description: "Sort column" })),
        useColumnNames: t.Optional(t.Boolean({ description: "Use column names (default: true)" })),
        valueFormat: t.Optional(t.String({ description: "Value format" })),
        visibleOnly: t.Optional(t.Boolean({ description: "Only visible rows" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        docId,
        tableId,
        query,
        sortBy,
        useColumnNames = true,
        valueFormat,
        visibleOnly,
        limit,
      } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { useColumnNames };
      if (query) qs.query = query;
      if (sortBy) qs.sortBy = sortBy;
      if (valueFormat) qs.valueFormat = valueFormat;
      if (visibleOnly) qs.visibleOnly = visibleOnly;
      const rows = await paginateAll(
        ctx,
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/rows`,
        qs,
        limit as number | undefined,
      );
      return rows.map((r) => {
        const row = r as Record<string, unknown>;
        return { id: row.id, ...(row.values as Record<string, unknown>) };
      });
    },
  });

  rl.registerAction("table.deleteRow", {
    access: "write",
    description: "Delete a row",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        tableId: t.String({ description: "Table ID" }),
        rowId: t.String({ description: "Row ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, tableId, rowId } = input as Record<string, string>;
      return apiRequest(
        ctx,
        "DELETE",
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/rows`,
        { rowIds: [rowId] },
      );
    },
  });

  rl.registerAction("table.pushButton", {
    access: "write",
    description: "Push a button on a row",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        tableId: t.String({ description: "Table ID" }),
        rowId: t.String({ description: "Row ID" }),
        columnId: t.String({ description: "Button column ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, tableId, rowId, columnId } = input as Record<
        string,
        string
      >;
      return apiRequest(
        ctx,
        "POST",
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/rows/${pathSegment(rowId)}/buttons/${pathSegment(columnId)}`,
      );
    },
  });

  // ── Table Column ────────────────────────────────────

  rl.registerAction("table.getColumn", {
    access: "read",
    description: "Get a column",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        tableId: t.String({ description: "Table ID" }),
        columnId: t.String({ description: "Column ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, tableId, columnId } = input as Record<string, string>;
      return apiRequest(
        ctx,
        "GET",
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/columns/${pathSegment(columnId)}`,
      );
    },
  });

  rl.registerAction("table.listColumns", {
    access: "read",
    description: "List columns in a table",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        tableId: t.String({ description: "Table ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, tableId, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      return paginateAll(
        ctx,
        `docs/${pathSegment(docId)}/tables/${pathSegment(tableId)}/columns`,
        undefined,
        limit as number | undefined,
      );
    },
  });

  // ── Formula ─────────────────────────────────────────

  rl.registerAction("formula.get", {
    access: "read",
    description: "Get a formula",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        formulaId: t.String({ description: "Formula ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, formulaId } = input as Record<string, string>;
      return apiRequest(
        ctx,
        "GET",
        `docs/${pathSegment(docId)}/formulas/${pathSegment(formulaId)}`,
      );
    },
  });

  rl.registerAction("formula.list", {
    access: "read",
    description: "List formulas in a doc",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, limit } = (input ?? {}) as Record<string, unknown>;
      return paginateAll(
        ctx,
        `docs/${pathSegment(docId)}/formulas`,
        undefined,
        limit as number | undefined,
      );
    },
  });

  // ── Control ─────────────────────────────────────────

  rl.registerAction("control.get", {
    access: "read",
    description: "Get a control",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        controlId: t.String({ description: "Control ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, controlId } = input as Record<string, string>;
      return apiRequest(
        ctx,
        "GET",
        `docs/${pathSegment(docId)}/controls/${pathSegment(controlId)}`,
      );
    },
  });

  rl.registerAction("control.list", {
    access: "read",
    description: "List controls in a doc",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, limit } = (input ?? {}) as Record<string, unknown>;
      return paginateAll(
        ctx,
        `docs/${pathSegment(docId)}/controls`,
        undefined,
        limit as number | undefined,
      );
    },
  });

  // ── View ────────────────────────────────────────────

  rl.registerAction("view.get", {
    access: "read",
    description: "Get a view",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        viewId: t.String({ description: "View ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, viewId } = input as Record<string, string>;
      return apiRequest(
        ctx,
        "GET",
        `docs/${pathSegment(docId)}/tables/${pathSegment(viewId)}`,
      );
    },
  });

  rl.registerAction("view.list", {
    access: "read",
    description: "List views in a doc",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, limit } = (input ?? {}) as Record<string, unknown>;
      return paginateAll(
        ctx,
        `docs/${pathSegment(docId)}/tables`,
        { tableTypes: "view" },
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("view.listRows", {
    access: "read",
    description: "List rows in a view",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        viewId: t.String({ description: "View ID" }),
        query: t.Optional(t.String({ description: "Search query" })),
        sortBy: t.Optional(t.String({ description: "Sort column" })),
        useColumnNames: t.Optional(t.Boolean({ description: "Use column names (default: true)" })),
        valueFormat: t.Optional(t.String({ description: "Value format" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        docId,
        viewId,
        query,
        sortBy,
        useColumnNames = true,
        valueFormat,
        limit,
      } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { useColumnNames };
      if (query) qs.query = query;
      if (sortBy) qs.sortBy = sortBy;
      if (valueFormat) qs.valueFormat = valueFormat;
      const rows = await paginateAll(
        ctx,
        `docs/${pathSegment(docId)}/tables/${pathSegment(viewId)}/rows`,
        qs,
        limit as number | undefined,
      );
      return rows.map((r) => {
        const row = r as Record<string, unknown>;
        return { id: row.id, ...(row.values as Record<string, unknown>) };
      });
    },
  });

  rl.registerAction("view.deleteRow", {
    access: "write",
    description: "Delete a row from a view",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        viewId: t.String({ description: "View ID" }),
        rowId: t.String({ description: "Row ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, viewId, rowId } = input as Record<string, string>;
      return apiRequest(
        ctx,
        "DELETE",
        `docs/${pathSegment(docId)}/tables/${pathSegment(viewId)}/rows/${pathSegment(rowId)}`,
      );
    },
  });

  rl.registerAction("view.updateRow", {
    access: "write",
    description: "Update a row in a view",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        viewId: t.String({ description: "View ID" }),
        rowId: t.String({ description: "Row ID" }),
        cells: t.Record(t.String(), t.Unknown(), { description: "Column-value pairs to update" }),
        disableParsing: t.Optional(t.Boolean({ description: "Disable value parsing" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, viewId, rowId, cells, disableParsing } = input as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (disableParsing) qs.disableParsing = true;
      const row = Object.entries(cells as Record<string, unknown>).map(
        ([column, value]) => ({ column, value }),
      );
      return apiRequest(
        ctx,
        "PUT",
        `docs/${pathSegment(docId)}/tables/${pathSegment(viewId)}/rows/${pathSegment(rowId)}`,
        { row: { cells: row } },
        qs,
      );
    },
  });

  rl.registerAction("view.pushButton", {
    access: "write",
    description: "Push a button on a view row",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        viewId: t.String({ description: "View ID" }),
        rowId: t.String({ description: "Row ID" }),
        columnId: t.String({ description: "Button column ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, viewId, rowId, columnId } = input as Record<
        string,
        string
      >;
      return apiRequest(
        ctx,
        "POST",
        `docs/${pathSegment(docId)}/tables/${pathSegment(viewId)}/rows/${pathSegment(rowId)}/buttons/${pathSegment(columnId)}`,
      );
    },
  });

  rl.registerAction("view.listColumns", {
    access: "read",
    description: "List columns in a view",
    inputSchema: t.Object(
      {
        docId: t.String({ description: "Doc ID" }),
        viewId: t.String({ description: "View ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { docId, viewId, limit } = (input ?? {}) as Record<string, unknown>;
      return paginateAll(
        ctx,
        `docs/${pathSegment(docId)}/tables/${pathSegment(viewId)}/columns`,
        undefined,
        limit as number | undefined,
      );
    },
  });
}
