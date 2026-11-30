import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { cockpitCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, cockpitCredential, "cockpit", {
    target: "api",
    path,
    method,
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

export default function cockpit(rl: CodemodePluginAPI) {
  rl.setName("cockpit");
  rl.setVersion("0.1.0");
  rl.setCredential(cockpitCredential);

  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Cockpit CMS URL (e.g. https://cockpit.example.com)",
      env: "COCKPIT_URL",
    },
    accessToken: {
      type: "string",
      required: true,
      description: "Cockpit API token",
      env: "COCKPIT_ACCESS_TOKEN",
    },
  });

  // ── Collection ──────────────────────────────────────

  rl.registerAction("collection.create", {
    access: "write",
    description: "Create an entry in a collection",
    inputSchema: t.Object(
      {
        collection: t.String({ description: "Collection name" }),
        data: t.Record(t.String(), t.Unknown(), { description: "Entry data as key-value pairs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { collection, data } = input as {
        collection: string;
        data: Record<string, unknown>;
      };
      return apiRequest(
        ctx,
        "POST",
        `collections/save/${pathSegment(collection)}`,
        {
          data,
        },
      );
    },
  });

  rl.registerAction("collection.list", {
    access: "read",
    description: "List entries in a collection",
    inputSchema: t.Object(
      {
        collection: t.String({ description: "Collection name" }),
        filter: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Filter object" })),
        fields: t.Optional(t.Array(t.Unknown(), { description: "Array of field names to return" })),
        sort: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Sort object (e.g. {fieldName: 1})" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
        skip: t.Optional(t.Number({ description: "Number to skip" })),
        populate: t.Optional(t.Boolean({ description: "Populate linked entries" })),
        language: t.Optional(t.String({ description: "Language code" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        collection,
        filter,
        fields,
        sort,
        limit,
        skip,
        populate,
        language,
      } = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = { simple: true };
      if (filter) body.filter = filter;
      if (fields) {
        const f: Record<string, boolean> = { _id: false };
        for (const name of fields as string[]) f[name] = true;
        body.fields = f;
      }
      if (sort) body.sort = sort;
      if (limit) body.limit = limit;
      if (skip) body.skip = skip;
      if (populate) body.populate = populate;
      if (language) body.lang = language;
      return apiRequest(
        ctx,
        "POST",
        `collections/get/${pathSegment(collection)}`,
        body,
      );
    },
  });

  rl.registerAction("collection.update", {
    access: "write",
    description: "Update an entry in a collection",
    inputSchema: t.Object(
      {
        collection: t.String({ description: "Collection name" }),
        id: t.String({ description: "Entry _id" }),
        data: t.Record(t.String(), t.Unknown(), { description: "Fields to update" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { collection, id, data } = input as {
        collection: string;
        id: string;
        data: Record<string, unknown>;
      };
      return apiRequest(
        ctx,
        "POST",
        `collections/save/${pathSegment(collection)}`,
        {
          data: { _id: id, ...data },
        },
      );
    },
  });

  // ── Form ────────────────────────────────────────────

  rl.registerAction("form.submit", {
    access: "write",
    description: "Submit a form",
    inputSchema: t.Object(
      {
        form: t.String({ description: "Form name" }),
        data: t.Record(t.String(), t.Unknown(), { description: "Form data as key-value pairs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { form, data } = input as {
        form: string;
        data: Record<string, unknown>;
      };
      return apiRequest(ctx, "POST", `forms/submit/${pathSegment(form)}`, {
        form: data,
      });
    },
  });

  // ── Singleton ───────────────────────────────────────

  rl.registerAction("singleton.get", {
    access: "read",
    description: "Get a singleton's data",
    inputSchema: t.Object(
      {
        singleton: t.String({ description: "Singleton name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { singleton } = input as { singleton: string };
      return apiRequest(ctx, "GET", `singletons/get/${pathSegment(singleton)}`);
    },
  });
}
