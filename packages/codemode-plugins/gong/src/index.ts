import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { gongCredential } from "./credentials.js";
import * as t from "typebox";

function api(
  ctx: ActionContext,
  path: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, gongCredential, "gong", {
    target: "api",
    path,
    method: "POST",
    json: body,
  });
}

async function paginate(
  ctx: ActionContext,
  path: string,
  body: Record<string, unknown>,
  resultKey: string,
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let cursor: string | undefined;
  do {
    const reqBody = { ...body };
    if (cursor) reqBody.cursor = cursor;
    const data = (await api(ctx, path, reqBody)) as Record<string, unknown>;
    const items = (data[resultKey] as unknown[]) ?? [];
    results.push(...items);
    cursor = (data.records as Record<string, unknown>)?.cursor as
      | string
      | undefined;
    if (limit && results.length >= limit) break;
  } while (cursor);
  return limit ? results.slice(0, limit) : results;
}

export default function gong(rl: CodemodePluginAPI) {
  rl.setName("gong");
  rl.setVersion("0.1.0");
  rl.setCredential(gongCredential);

  rl.setConnectionSchema({
    baseUrl: {
      type: "string",
      required: false,
      description: "Gong API base URL (default: https://api.gong.io)",
      env: "GONG_BASE_URL",
      default: "https://api.gong.io",
    },
    accessKey: {
      type: "string",
      required: true,
      description: "Gong API access key",
      env: "GONG_ACCESS_KEY",
    },
    accessKeySecret: {
      type: "string",
      required: true,
      description: "Gong API access key secret",
      env: "GONG_ACCESS_KEY_SECRET",
    },
  });

  rl.registerAction("call.get", {
    access: "read",
    description: "Get detailed call data",
    inputSchema: t.Object(
      {
        callId: t.String({ description: "Call ID" }),
        contentSelector: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Content selector for what data to include (exposedFields object)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { callId, contentSelector } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { filter: { callIds: [callId] } };
      if (contentSelector) body.contentSelector = contentSelector;
      const data = (await api(ctx, "calls/extensive", body)) as Record<
        string,
        unknown
      >;
      const calls = data.calls as Array<Record<string, unknown>>;
      return calls?.[0];
    },
  });

  rl.registerAction("call.list", {
    access: "read",
    description: "List calls",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
        fromDateTime: t.Optional(t.String({ description: "Calls started after (ISO 8601)" })),
        toDateTime: t.Optional(t.String({ description: "Calls started before (ISO 8601)" })),
        workspaceId: t.Optional(t.String({ description: "Filter by workspace" })),
        callIds: t.Optional(t.Array(t.Unknown(), { description: "Specific call IDs" })),
        primaryUserIds: t.Optional(t.Array(t.Unknown(), { description: "Filter by organizer user IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        limit,
        fromDateTime,
        toDateTime,
        workspaceId,
        callIds,
        primaryUserIds,
      } = (input ?? {}) as Record<string, unknown>;
      const filter: Record<string, unknown> = {};
      if (fromDateTime) filter.fromDateTime = fromDateTime;
      if (toDateTime) filter.toDateTime = toDateTime;
      if (workspaceId) filter.workspaceId = workspaceId;
      if (callIds) filter.callIds = callIds;
      if (primaryUserIds) filter.primaryUserIds = primaryUserIds;
      return paginate(
        ctx,
        "calls/extensive",
        { filter },
        "calls",
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("user.get", {
    access: "read",
    description: "Get a user",
    inputSchema: t.Object(
      {
        userId: t.String({ description: "User ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { userId } = input as { userId: string };
      const data = (await api(ctx, "users/extensive", {
        filter: { userIds: [userId] },
      })) as Record<string, unknown>;
      const users = data.users as Array<Record<string, unknown>>;
      return users?.[0];
    },
  });

  rl.registerAction("user.list", {
    access: "read",
    description: "List users",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
        createdFromDateTime: t.Optional(t.String({ description: "Users created after (ISO 8601)" })),
        createdToDateTime: t.Optional(t.String({ description: "Users created before (ISO 8601)" })),
        userIds: t.Optional(t.Array(t.Unknown(), { description: "Specific user IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, createdFromDateTime, createdToDateTime, userIds } =
        (input ?? {}) as Record<string, unknown>;
      const filter: Record<string, unknown> = {};
      if (createdFromDateTime) filter.createdFromDateTime = createdFromDateTime;
      if (createdToDateTime) filter.createdToDateTime = createdToDateTime;
      if (userIds) filter.userIds = userIds;
      return paginate(
        ctx,
        "users/extensive",
        { filter },
        "users",
        limit as number | undefined,
      );
    },
  });
}
