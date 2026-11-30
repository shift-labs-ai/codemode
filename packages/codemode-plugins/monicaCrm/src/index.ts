import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { monicaCrmCredential } from "./credentials.js";
import * as t from "typebox";
import type { TSchema } from "typebox";

function api(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, monicaCrmCredential, "monicaCrm", {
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
      const data = (await api(
        ctx,
        "POST",
        plural,
        input as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.data;
    },
  });

  rl.registerAction(`${resource}.get`, {
    access: "read",
    description: `Get a ${resource}`,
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
        `${plural}/${pathSegment((input as Record<string, unknown>).id)}`,
      )) as Record<string, unknown>;
      return data.data;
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
      const qs: Record<string, unknown> = {
        limit: ((input ?? {}) as Record<string, unknown>).limit ?? 100,
      };
      const data = (await api(ctx, "GET", plural, undefined, qs)) as Record<
        string,
        unknown
      >;
      return data.data;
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
        `${plural}/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.data;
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

export default function monicaCrm(rl: CodemodePluginAPI) {
  rl.setName("monicaCrm");
  rl.setVersion("0.1.0");
  rl.setCredential(monicaCrmCredential);
  rl.setConnectionSchema({
    apiToken: {
      type: "string",
      required: true,
      description: "Monica API token",
      env: "MONICA_API_TOKEN",
    },
    url: {
      type: "string",
      required: false,
      description: "Monica URL (default: https://app.monicahq.com)",
      env: "MONICA_URL",
    },
  });

  registerCrud(rl, "contact", "contacts", {
    first_name: t.String(),
    last_name: t.Optional(t.String()),
    gender_id: t.Optional(t.Number()),
  });
  registerCrud(rl, "activity", "activities", {
    summary: t.String(),
    description: t.Optional(t.String()),
    activity_type_id: t.Optional(t.Number()),
  });
  registerCrud(rl, "note", "notes", {
    contact_id: t.Number(),
    body: t.String(),
  });
  registerCrud(rl, "task", "tasks", {
    title: t.String(),
    contact_id: t.Optional(t.Number()),
  });
  registerCrud(rl, "tag", "tags", {
    name: t.String(),
  });
  registerCrud(rl, "journalEntry", "journal", {
    title: t.String(),
    post: t.String(),
  });
  registerCrud(rl, "reminder", "reminders", {
    contact_id: t.Number(),
    title: t.String(),
    initial_date: t.String(),
    frequency_type: t.String({ description: "one_time, week, month, year" }),
  });
  registerCrud(rl, "call", "calls", {
    contact_id: t.Number(),
    content: t.Optional(t.String()),
    called_at: t.Optional(t.String()),
  });
  registerCrud(rl, "conversation", "conversations", {
    contact_id: t.Number(),
    contact_field_type_id: t.Number(),
    happened_at: t.String(),
  });
}
