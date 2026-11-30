import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { salesmateCredential } from "./credentials.js";
import * as t from "typebox";
import type { TSchema } from "typebox";

function api(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, salesmateCredential, "salesmate", {
    target: "api",
    path: endpoint.replace(/^\//, ""),
    method,
    query: qs,
    headers: { "x-linkname": String(ctx.connection.config.linkname) },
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
      const data = (await api(
        ctx,
        "POST",
        `/v1/${plural}`,
        input as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.Data;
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
      const data = (await api(
        ctx,
        "GET",
        `/v1/${plural}/${pathSegment((input as Record<string, unknown>).id)}`,
      )) as Record<string, unknown>;
      return data.Data;
    },
  });

  rl.registerAction(`${resource}.list`, {
    access: "read",
    description: `Search/list ${plural}`,
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        fields: t.Optional(t.Array(t.Unknown(), { description: "Array of field names to return" })),
        query: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Search query object" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {
        fields: p.fields ?? ["name", "id"],
        query: p.query ?? {},
      };
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.rows = p.limit;
      const data = (await api(
        ctx,
        "POST",
        `/v2/${plural}/search`,
        body,
        qs,
      )) as Record<string, unknown>;
      return (data.Data as Record<string, unknown>).data;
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
      const data = (await api(
        ctx,
        "PUT",
        `/v1/${plural}/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.Data;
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
      return api(
        ctx,
        "DELETE",
        `/v1/${plural}/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });
}

export default function salesmate(rl: CodemodePluginAPI) {
  rl.setName("salesmate");
  rl.setVersion("0.1.0");
  rl.setCredential(salesmateCredential);
  rl.setConnectionSchema({
    sessionToken: {
      type: "string",
      required: true,
      description: "Salesmate session token",
      env: "SALESMATE_SESSION_TOKEN",
    },
    linkname: {
      type: "string",
      required: true,
      description: "Salesmate workspace linkname (subdomain)",
      env: "SALESMATE_LINKNAME",
    },
  });

  registerCrud(rl, "company", "companies", {
    name: t.String(),
    owner: t.Number(),
    website: t.Optional(t.String()),
    phone: t.Optional(t.String()),
    description: t.Optional(t.String()),
  });

  registerCrud(rl, "activity", "activities", {
    title: t.String(),
    owner: t.Number(),
    type: t.String({ description: "e.g. call, email, task" }),
    description: t.Optional(t.String()),
    dueDate: t.Optional(t.String()),
  });

  registerCrud(rl, "deal", "deals", {
    title: t.String(),
    owner: t.Number(),
    primaryContact: t.Number(),
    pipeline: t.String(),
    status: t.String(),
    stage: t.String(),
    currency: t.String(),
    dealValue: t.Optional(t.Number()),
    description: t.Optional(t.String()),
  });
}
