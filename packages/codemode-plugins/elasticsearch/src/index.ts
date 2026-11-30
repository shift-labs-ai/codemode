import {
  type ActionContext,
  credentialOk,
  type HttpMethod,
  jsonOrAcknowledged,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { elasticsearchCredential } from "./credentials.js";
import * as t from "typebox";

async function req(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  const res = await credentialOk(
    ctx,
    elasticsearchCredential,
    "elasticsearch",
    {
      target: "api",
      path,
      method,
      query,
      ...(body &&
      Object.keys(body).length > 0 &&
      method !== "GET" &&
      method !== "DELETE"
        ? { json: body }
        : {}),
    },
  );
  return jsonOrAcknowledged(res);
}

export default function elasticsearch(rl: CodemodePluginAPI) {
  rl.setName("elasticsearch");
  rl.setVersion("0.1.0");
  rl.setCredential(elasticsearchCredential);

  rl.setConnectionSchema({
    baseUrl: {
      type: "string",
      required: true,
      description: "Elasticsearch base URL (e.g. https://localhost:9200)",
      env: "ELASTICSEARCH_URL",
    },
    username: {
      type: "string",
      required: false,
      description: "Username for basic auth",
      env: "ELASTICSEARCH_USERNAME",
    },
    password: {
      type: "string",
      required: false,
      description: "Password for basic auth",
      env: "ELASTICSEARCH_PASSWORD",
    },
  });

  // ── Document ────────────────────────────────────────

  rl.registerAction("document.create", {
    access: "write",
    description: "Index (create) a document",
    inputSchema: t.Object(
      {
        index: t.String({ description: "Index name" }),
        id: t.Optional(t.String({ description: "Document ID (auto-generated if omitted)" })),
        body: t.Record(t.String(), t.Unknown(), { description: "Document body" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { index, id, body } = input as Record<string, unknown>;
      const endpoint = id
        ? `${pathSegment(index)}/_doc/${pathSegment(id)}`
        : `${pathSegment(index)}/_doc`;
      return req(
        ctx,
        id ? "PUT" : "POST",
        endpoint,
        body as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("document.get", {
    access: "read",
    description: "Get a document by ID",
    inputSchema: t.Object(
      {
        index: t.String({ description: "Index name" }),
        id: t.String({ description: "Document ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { index, id } = input as { index: string; id: string };
      return req(ctx, "GET", `${pathSegment(index)}/_doc/${pathSegment(id)}`);
    },
  });

  rl.registerAction("document.update", {
    access: "write",
    description: "Update a document",
    inputSchema: t.Object(
      {
        index: t.String({ description: "Index name" }),
        id: t.String({ description: "Document ID" }),
        body: t.Record(t.String(), t.Unknown(), { description: "Partial document to merge" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { index, id, body } = input as Record<string, unknown>;
      return req(
        ctx,
        "POST",
        `${pathSegment(index)}/_update/${pathSegment(id)}`,
        { doc: body },
      );
    },
  });

  rl.registerAction("document.delete", {
    access: "write",
    description: "Delete a document",
    inputSchema: t.Object(
      {
        index: t.String({ description: "Index name" }),
        id: t.String({ description: "Document ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { index, id } = input as { index: string; id: string };
      return req(
        ctx,
        "DELETE",
        `${pathSegment(index)}/_doc/${pathSegment(id)}`,
      );
    },
  });

  rl.registerAction("document.search", {
    access: "read",
    description: "Search documents in an index",
    inputSchema: t.Object(
      {
        index: t.String({ description: "Index name" }),
        query: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Elasticsearch query DSL" })),
        size: t.Optional(t.Number({ description: "Max results (default: 10)" })),
        from: t.Optional(t.Number({ description: "Offset" })),
        sort: t.Optional(t.Array(t.Unknown(), { description: "Sort criteria" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        index,
        query,
        size,
        from: offset,
        sort,
      } = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (query) body.query = query;
      if (size !== undefined) body.size = size;
      if (offset !== undefined) body.from = offset;
      if (sort) body.sort = sort;
      const data = (await req(
        ctx,
        "POST",
        `${pathSegment(index)}/_search`,
        body,
      )) as Record<string, unknown>;
      return (data.hits as Record<string, unknown>)?.hits;
    },
  });

  // ── Index ───────────────────────────────────────────

  rl.registerAction("index.create", {
    access: "write",
    description: "Create an index",
    inputSchema: t.Object(
      {
        index: t.String({ description: "Index name" }),
        settings: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Index settings" })),
        mappings: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Index mappings" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { index, settings, mappings } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (settings) body.settings = settings;
      if (mappings) body.mappings = mappings;
      return req(ctx, "PUT", pathSegment(index), body);
    },
  });

  rl.registerAction("index.get", {
    access: "read",
    description: "Get index details",
    inputSchema: t.Object(
      {
        index: t.String({ description: "Index name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(ctx, "GET", pathSegment((input as { index: string }).index));
    },
  });

  rl.registerAction("index.list", {
    access: "read",
    description: "List all indices",
    async execute(_input, ctx) {
      return req(ctx, "GET", "_cat/indices", undefined, { format: "json" });
    },
  });

  rl.registerAction("index.delete", {
    access: "write",
    description: "Delete an index",
    inputSchema: t.Object(
      {
        index: t.String({ description: "Index name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "DELETE",
        pathSegment((input as { index: string }).index),
      );
    },
  });
}
