import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { discordCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, discordCredential, "discord", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? { json: body }
      : {}),
  });
}

function guildOf(ctx: ActionContext): string {
  return pathSegment(ctx.connection.config.guildId);
}

export default function discord(rl: CodemodePluginAPI) {
  rl.setName("discord");
  rl.setVersion("0.1.0");
  rl.setCredential(discordCredential);

  rl.setConnectionSchema({
    botToken: {
      type: "string",
      required: true,
      description: "Discord bot token",
      env: "DISCORD_BOT_TOKEN",
    },
    guildId: {
      type: "string",
      required: true,
      description: "Default guild (server) ID",
      env: "DISCORD_GUILD_ID",
    },
  });

  // ── Channel ─────────────────────────────────────────

  rl.registerAction("channel.create", {
    access: "write",
    description: "Create a channel in the guild",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Channel name" }),
        type: t.Optional(t.Number({ description: "Type: 0=text (default), 2=voice, 4=category" })),
        topic: t.Optional(t.String({ description: "Channel topic (0-1024 chars)" })),
        parentId: t.Optional(t.String({ description: "Category ID to nest under" })),
        position: t.Optional(t.Number({ description: "Sorting position" })),
        nsfw: t.Optional(t.Boolean({ description: "Mark as NSFW" })),
        bitrate: t.Optional(t.Number({ description: "Bitrate for voice channels (8000-96000)" })),
        userLimit: t.Optional(t.Number({ description: "User limit for voice channels (0=no limit)" })),
        rateLimitPerUser: t.Optional(t.Number({ description: "Slowmode seconds" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        name,
        type,
        topic,
        parentId,
        position,
        nsfw,
        bitrate,
        userLimit,
        rateLimitPerUser,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { name, type: type ?? 0 };
      if (topic) body.topic = topic;
      if (parentId) body.parent_id = parentId;
      if (position !== undefined) body.position = position;
      if (nsfw !== undefined) body.nsfw = nsfw;
      if (bitrate !== undefined) body.bitrate = bitrate;
      if (userLimit !== undefined) body.user_limit = userLimit;
      if (rateLimitPerUser !== undefined)
        body.rate_limit_per_user = rateLimitPerUser;
      return apiRequest(ctx, "POST", `guilds/${guildOf(ctx)}/channels`, body);
    },
  });

  rl.registerAction("channel.get", {
    access: "read",
    description: "Get a channel by ID",
    inputSchema: t.Object(
      {
        channelId: t.String({ description: "Channel ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `channels/${pathSegment((input as { channelId: string }).channelId)}`,
      );
    },
  });

  rl.registerAction("channel.list", {
    access: "read",
    description: "List all channels in the guild",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
        filterType: t.Optional(t.Array(t.Unknown(), { description: "Filter by type numbers [0,2,4]" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, filterType } = (input ?? {}) as Record<string, unknown>;
      let channels = (await apiRequest(
        ctx,
        "GET",
        `guilds/${guildOf(ctx)}/channels`,
      )) as Array<Record<string, unknown>>;
      if (filterType && Array.isArray(filterType) && filterType.length > 0) {
        channels = channels.filter((c) =>
          (filterType as number[]).includes(c.type as number),
        );
      }
      if (limit) channels = channels.slice(0, limit as number);
      return channels;
    },
  });

  rl.registerAction("channel.update", {
    access: "write",
    description: "Update a channel",
    inputSchema: t.Object(
      {
        channelId: t.String({ description: "Channel ID" }),
        name: t.Optional(t.String({ description: "New name" })),
        topic: t.Optional(t.String({ description: "New topic" })),
        parentId: t.Optional(t.String({ description: "New category ID" })),
        position: t.Optional(t.Number({ description: "New position" })),
        nsfw: t.Optional(t.Boolean({ description: "NSFW flag" })),
        bitrate: t.Optional(t.Number({ description: "Bitrate (voice)" })),
        userLimit: t.Optional(t.Number({ description: "User limit (voice)" })),
        rateLimitPerUser: t.Optional(t.Number({ description: "Slowmode seconds" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        channelId,
        name,
        topic,
        parentId,
        position,
        nsfw,
        bitrate,
        userLimit,
        rateLimitPerUser,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (name) body.name = name;
      if (topic !== undefined) body.topic = topic;
      if (parentId) body.parent_id = parentId;
      if (position !== undefined) body.position = position;
      if (nsfw !== undefined) body.nsfw = nsfw;
      if (bitrate !== undefined) body.bitrate = bitrate;
      if (userLimit !== undefined) body.user_limit = userLimit;
      if (rateLimitPerUser !== undefined)
        body.rate_limit_per_user = rateLimitPerUser;
      return apiRequest(
        ctx,
        "PATCH",
        `channels/${pathSegment(channelId)}`,
        body,
      );
    },
  });

  rl.registerAction("channel.delete", {
    access: "write",
    description: "Delete a channel",
    inputSchema: t.Object(
      {
        channelId: t.String({ description: "Channel ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "DELETE",
        `channels/${pathSegment((input as { channelId: string }).channelId)}`,
      );
    },
  });

  // ── Member ──────────────────────────────────────────

  rl.registerAction("member.list", {
    access: "read",
    description: "List members in the guild",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results (default: 100, max: 1000)" })),
        after: t.Optional(t.String({ description: "Fetch members after this user ID (pagination)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, after } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (limit) qs.limit = limit;
      if (after) qs.after = after;
      return apiRequest(
        ctx,
        "GET",
        `guilds/${guildOf(ctx)}/members`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("member.addRole", {
    access: "write",
    description: "Add a role to a guild member",
    inputSchema: t.Object(
      {
        userId: t.String({ description: "User ID" }),
        roleId: t.String({ description: "Role ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { userId, roleId } = input as { userId: string; roleId: string };
      await apiRequest(
        ctx,
        "PUT",
        `guilds/${guildOf(ctx)}/members/${pathSegment(userId)}/roles/${pathSegment(roleId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("member.removeRole", {
    access: "write",
    description: "Remove a role from a guild member",
    inputSchema: t.Object(
      {
        userId: t.String({ description: "User ID" }),
        roleId: t.String({ description: "Role ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { userId, roleId } = input as { userId: string; roleId: string };
      await apiRequest(
        ctx,
        "DELETE",
        `guilds/${guildOf(ctx)}/members/${pathSegment(userId)}/roles/${pathSegment(roleId)}`,
      );
      return { success: true };
    },
  });

  // ── Message ─────────────────────────────────────────

  rl.registerAction("message.send", {
    access: "write",
    description: "Send a message to a channel",
    inputSchema: t.Object(
      {
        channelId: t.String({ description: "Channel ID" }),
        content: t.String({ description: "Message content (up to 2000 chars)" }),
        tts: t.Optional(t.Boolean({ description: "Text-to-speech" })),
        replyTo: t.Optional(t.String({ description: "Message ID to reply to" })),
        embeds: t.Optional(t.Array(t.Unknown(), { description: "Array of embed objects" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { channelId, content, tts, replyTo, embeds } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { content };
      if (tts) body.tts = true;
      if (replyTo) body.message_reference = { message_id: replyTo };
      if (embeds) body.embeds = embeds;
      return apiRequest(
        ctx,
        "POST",
        `channels/${pathSegment(channelId)}/messages`,
        body,
      );
    },
  });

  rl.registerAction("message.get", {
    access: "read",
    description: "Get a message by ID",
    inputSchema: t.Object(
      {
        channelId: t.String({ description: "Channel ID" }),
        messageId: t.String({ description: "Message ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { channelId, messageId } = input as {
        channelId: string;
        messageId: string;
      };
      return apiRequest(
        ctx,
        "GET",
        `channels/${pathSegment(channelId)}/messages/${pathSegment(messageId)}`,
      );
    },
  });

  rl.registerAction("message.list", {
    access: "read",
    description: "List messages in a channel",
    inputSchema: t.Object(
      {
        channelId: t.String({ description: "Channel ID" }),
        limit: t.Optional(t.Number({ description: "Max results (default: 50, max: 100)" })),
        before: t.Optional(t.String({ description: "Get messages before this ID" })),
        after: t.Optional(t.String({ description: "Get messages after this ID" })),
        around: t.Optional(t.String({ description: "Get messages around this ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { channelId, limit, before, after, around } = (input ??
        {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (limit) qs.limit = limit;
      if (before) qs.before = before;
      if (after) qs.after = after;
      if (around) qs.around = around;
      return apiRequest(
        ctx,
        "GET",
        `channels/${pathSegment(channelId)}/messages`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("message.delete", {
    access: "write",
    description: "Delete a message",
    inputSchema: t.Object(
      {
        channelId: t.String({ description: "Channel ID" }),
        messageId: t.String({ description: "Message ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { channelId, messageId } = input as {
        channelId: string;
        messageId: string;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `channels/${pathSegment(channelId)}/messages/${pathSegment(messageId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("message.react", {
    access: "write",
    description: "Add a reaction to a message",
    inputSchema: t.Object(
      {
        channelId: t.String({ description: "Channel ID" }),
        messageId: t.String({ description: "Message ID" }),
        emoji: t.String({ description: "Emoji to react with (Unicode or name:id for custom)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { channelId, messageId, emoji } = input as {
        channelId: string;
        messageId: string;
        emoji: string;
      };
      await apiRequest(
        ctx,
        "PUT",
        `channels/${pathSegment(channelId)}/messages/${pathSegment(messageId)}/reactions/${pathSegment(emoji)}/@me`,
      );
      return { success: true };
    },
  });
}
