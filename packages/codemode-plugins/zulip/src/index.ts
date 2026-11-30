import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { zulipCredential } from "./credentials.js";
import * as t from "typebox";

/** Zulip takes form-encoded parameters; nested values are JSON strings. */
function zulipParams(body: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(body).map(([k, v]) => [
      k,
      v && typeof v === "object" ? JSON.stringify(v) : v,
    ]),
  );
}

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  const params =
    body && Object.keys(body).length > 0 ? zulipParams(body) : undefined;
  // GET parameters ride in the query string; a GET carries no body.
  return credentialJson(ctx, zulipCredential, "zulip", {
    target: "api",
    path,
    method,
    ...(params && method === "GET"
      ? { query: params }
      : params
        ? { form: params }
        : {}),
  });
}

export default function zulip(rl: CodemodePluginAPI) {
  rl.setName("zulip");
  rl.setVersion("0.1.0");
  rl.setCredential(zulipCredential);
  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Zulip server URL",
      env: "ZULIP_URL",
    },
    email: {
      type: "string",
      required: true,
      description: "Bot email",
      env: "ZULIP_EMAIL",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "Bot API key",
      env: "ZULIP_API_KEY",
    },
  });

  // ── Message ─────────────────────────────────────────

  rl.registerAction("message.sendPrivate", {
    access: "write",
    description: "Send a private/direct message",
    inputSchema: t.Object(
      {
        to: t.String({ description: "Comma-separated emails" }),
        content: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", "messages", {
        type: "private",
        to: p.to,
        content: p.content,
      });
    },
  });

  rl.registerAction("message.sendStream", {
    access: "write",
    description: "Send a message to a stream",
    inputSchema: t.Object(
      {
        stream: t.String({ description: "Stream name or ID" }),
        topic: t.String(),
        content: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", "messages", {
        type: "stream",
        to: p.stream,
        topic: p.topic,
        content: p.content,
      });
    },
  });

  rl.registerAction("message.get", {
    access: "read",
    description: "Get a message by ID",
    inputSchema: t.Object(
      {
        messageId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `messages/${pathSegment((input as Record<string, unknown>).messageId)}`,
      );
    },
  });

  rl.registerAction("message.update", {
    access: "write",
    description: "Update a message",
    inputSchema: t.Object(
      {
        messageId: t.String(),
        content: t.Optional(t.String()),
        topic: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { messageId, ...fields } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PATCH",
        `messages/${pathSegment(messageId)}`,
        fields,
      );
    },
  });

  rl.registerAction("message.delete", {
    access: "write",
    description: "Delete a message",
    inputSchema: t.Object(
      {
        messageId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "DELETE",
        `messages/${pathSegment((input as Record<string, unknown>).messageId)}`,
      );
    },
  });

  // ── Stream ──────────────────────────────────────────

  rl.registerAction("stream.list", {
    access: "read",
    description: "List all streams",
    inputSchema: t.Object(
      {
        includePublic: t.Optional(t.Boolean()),
        includeSubscribed: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.includePublic !== undefined) body.include_public = p.includePublic;
      if (p.includeSubscribed !== undefined)
        body.include_subscribed = p.includeSubscribed;
      const data = (await apiRequest(ctx, "GET", "streams", body)) as Record<
        string,
        unknown
      >;
      return data.streams;
    },
  });

  rl.registerAction("stream.listSubscribed", {
    access: "read",
    description: "List subscribed streams",
    inputSchema: t.Object({}, { additionalProperties: false }),
    async execute(_input, ctx) {
      const data = (await apiRequest(
        ctx,
        "GET",
        "users/me/subscriptions",
      )) as Record<string, unknown>;
      return data.subscriptions;
    },
  });

  rl.registerAction("stream.create", {
    access: "write",
    description: "Subscribe to / create a stream",
    inputSchema: t.Object(
      {
        name: t.String(),
        description: t.Optional(t.String()),
        inviteOnly: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        subscriptions: JSON.stringify([
          { name: p.name, description: p.description || "" },
        ]),
      };
      if (p.inviteOnly !== undefined) body.invite_only = p.inviteOnly;
      return apiRequest(ctx, "POST", "users/me/subscriptions", body);
    },
  });

  rl.registerAction("stream.update", {
    access: "write",
    description: "Update a stream",
    inputSchema: t.Object(
      {
        streamId: t.String(),
        description: t.Optional(t.String()),
        newName: t.Optional(t.String()),
        isPrivate: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { streamId, ...fields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (fields.description)
        body.description = JSON.stringify(fields.description);
      if (fields.newName) body.new_name = JSON.stringify(fields.newName);
      if (fields.isPrivate !== undefined) body.is_private = fields.isPrivate;
      return apiRequest(ctx, "PATCH", `streams/${pathSegment(streamId)}`, body);
    },
  });

  rl.registerAction("stream.delete", {
    access: "write",
    description: "Delete a stream",
    inputSchema: t.Object(
      {
        streamId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "DELETE",
        `streams/${pathSegment((input as Record<string, unknown>).streamId)}`,
      );
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.get", {
    access: "read",
    description: "Get a user by ID",
    inputSchema: t.Object(
      {
        userId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `users/${pathSegment((input as Record<string, unknown>).userId)}`,
      );
    },
  });

  rl.registerAction("user.list", {
    access: "read",
    description: "List all users",
    inputSchema: t.Object({}, { additionalProperties: false }),
    async execute(_input, ctx) {
      const data = (await apiRequest(ctx, "GET", "users")) as Record<
        string,
        unknown
      >;
      return data.members;
    },
  });

  rl.registerAction("user.create", {
    access: "write",
    description: "Create a user",
    inputSchema: t.Object(
      {
        email: t.String(),
        password: t.String(),
        fullName: t.String(),
        shortName: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", "users", {
        email: p.email,
        password: p.password,
        full_name: p.fullName,
        short_name: p.shortName,
      });
    },
  });

  rl.registerAction("user.update", {
    access: "write",
    description: "Update a user",
    inputSchema: t.Object(
      {
        userId: t.String(),
        fullName: t.Optional(t.String()),
        role: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { userId, ...fields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (fields.fullName) body.full_name = JSON.stringify(fields.fullName);
      if (fields.role !== undefined) body.role = fields.role;
      return apiRequest(ctx, "PATCH", `users/${pathSegment(userId)}`, body);
    },
  });

  rl.registerAction("user.deactivate", {
    access: "write",
    description: "Deactivate a user",
    inputSchema: t.Object(
      {
        userId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "DELETE",
        `users/${pathSegment((input as Record<string, unknown>).userId)}`,
      );
    },
  });
}
