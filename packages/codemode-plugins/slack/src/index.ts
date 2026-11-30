import {
  type ActionContext,
  answerFailed,
  type CodemodePluginAPI,
  type CredentialCall,
  credentialJson,
  credentialOk,
  type HttpMethod,
  pathWithin,
} from "@shiftlabs/codemode";
import {
  type ContentSources,
  contentFile,
} from "../../_shared/attachments.js";
import { slackCredential } from "./credentials.js";
import * as t from "typebox";

/** A Web API call, whose failure Slack answers as `ok: false`. */
async function call(
  ctx: ActionContext,
  request: Omit<CredentialCall, "target">,
): Promise<Record<string, unknown>> {
  const data = (await credentialJson(ctx, slackCredential, "slack", {
    target: "api",
    ...request,
  })) as Record<string, unknown>;
  if (data.ok === false) throw answerFailed("slack", { code: data.error });
  return data;
}

function api(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return call(ctx, {
    path,
    method,
    query,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

/**
 * A Web API call with a form body. The upload methods
 * (`files.getUploadURLExternal`, `files.completeUploadExternal`) read
 * their arguments from a form or the query, not from JSON.
 */
function apiForm(
  ctx: ActionContext,
  path: string,
  form: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return call(ctx, { path, method: "POST", form });
}

/**
 * The most one upload carries. Slack accepts up to 1 GB, but the bytes
 * are sent in one buffered request, which the credential transport
 * bounds at 64 MiB.
 */
const MAX_UPLOAD_BYTES = 64 * 1024 * 1024;
const OVERSIZE = "slack: file.upload content exceeds the 64 MiB upload limit";

/** A user ID (`U…`, `W…`), which a file is shared to through its DM. */
const USER_ID = /^[UW][A-Z0-9]+$/;

export default function slack(rl: CodemodePluginAPI) {
  rl.setName("slack");
  rl.setVersion("0.1.0");
  rl.setCredential(slackCredential);
  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Slack Bot/User token",
      env: "SLACK_ACCESS_TOKEN",
    },
  });
  // ── Message ─────────────────────────────────────────

  rl.registerAction("message.post", {
    access: "write",
    description: "Post a message to a channel or user",
    inputSchema: t.Object(
      {
        channel: t.String(),
        text: t.Optional(t.String()),
        blocks: t.Optional(t.Array(t.Unknown(), { description: "Block Kit blocks" })),
        threadTs: t.Optional(t.String()),
        replyBroadcast: t.Optional(t.Boolean()),
        unfurlLinks: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { channel: p.channel };
      if (p.text) body.text = p.text;
      if (p.blocks) body.blocks = p.blocks;
      if (p.threadTs) body.thread_ts = p.threadTs;
      if (p.replyBroadcast) body.reply_broadcast = true;
      if (p.unfurlLinks !== undefined) body.unfurl_links = p.unfurlLinks;
      return api(ctx, "POST", "chat.postMessage", body);
    },
  });

  rl.registerAction("message.update", {
    access: "write",
    description: "Update a message",
    inputSchema: t.Object(
      {
        channel: t.String(),
        ts: t.String(),
        text: t.Optional(t.String()),
        blocks: t.Optional(t.Array(t.Unknown(), { description: "Block Kit blocks" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(ctx, "POST", "chat.update", input as Record<string, unknown>);
    },
  });

  rl.registerAction("message.delete", {
    access: "write",
    description: "Delete a message",
    inputSchema: t.Object(
      {
        channel: t.String(),
        ts: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(ctx, "POST", "chat.delete", input as Record<string, unknown>);
    },
  });

  rl.registerAction("message.getPermalink", {
    access: "read",
    description: "Get a message permalink",
    inputSchema: t.Object(
      {
        channel: t.String(),
        messageTs: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(ctx, "GET", "chat.getPermalink", undefined, {
        channel: p.channel,
        message_ts: p.messageTs,
      });
    },
  });

  rl.registerAction("message.search", {
    access: "read",
    description: "Search messages",
    inputSchema: t.Object(
      {
        query: t.String(),
        sort: t.Optional(t.String({ description: "score (relevance) or timestamp" })),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { query: p.query };
      if (p.sort) qs.sort = p.sort === "relevance" ? "score" : p.sort;
      if (p.limit) qs.count = p.limit;
      const data = (await api(
        ctx,
        "POST",
        "search.messages",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return (data.messages as Record<string, unknown>)?.matches;
    },
  });

  // ── Channel ─────────────────────────────────────────

  rl.registerAction("channel.create", {
    access: "write",
    description: "Create a channel",
    inputSchema: t.Object(
      {
        name: t.String(),
        isPrivate: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await api(ctx, "POST", "conversations.create", {
        name: p.name,
        is_private: p.isPrivate ?? false,
      })) as Record<string, unknown>;
      return data.channel;
    },
  });

  rl.registerAction("channel.get", {
    access: "read",
    description: "Get channel info",
    inputSchema: t.Object(
      {
        channel: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(ctx, "POST", "conversations.info", undefined, {
        channel: (input as Record<string, unknown>).channel,
      })) as Record<string, unknown>;
      return data.channel;
    },
  });

  rl.registerAction("channel.list", {
    access: "read",
    description: "List channels",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        types: t.Optional(t.String({ description: "Comma-separated: public_channel,private_channel" })),
        excludeArchived: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {
        types: p.types ?? "public_channel,private_channel",
      };
      if (p.limit) qs.limit = p.limit;
      if (p.excludeArchived) qs.exclude_archived = true;
      const data = (await api(
        ctx,
        "GET",
        "conversations.list",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.channels;
    },
  });

  rl.registerAction("channel.history", {
    access: "read",
    description: "Get channel message history",
    inputSchema: t.Object(
      {
        channel: t.String(),
        limit: t.Optional(t.Number()),
        oldest: t.Optional(t.String({ description: "ISO datetime" })),
        latest: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { channel: p.channel };
      if (p.limit) qs.limit = p.limit;
      if (p.oldest) qs.oldest = new Date(p.oldest as string).getTime() / 1000;
      if (p.latest) qs.latest = new Date(p.latest as string).getTime() / 1000;
      const data = (await api(
        ctx,
        "GET",
        "conversations.history",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.messages;
    },
  });

  rl.registerAction("channel.replies", {
    access: "read",
    description: "Get thread replies",
    inputSchema: t.Object(
      {
        channel: t.String(),
        ts: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { channel: p.channel, ts: p.ts };
      if (p.limit) qs.limit = p.limit;
      const data = (await api(
        ctx,
        "GET",
        "conversations.replies",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.messages;
    },
  });

  rl.registerAction("channel.invite", {
    access: "write",
    description: "Invite users to a channel",
    inputSchema: t.Object(
      {
        channel: t.String(),
        users: t.String({ description: "Comma-separated user IDs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await api(ctx, "POST", "conversations.invite", {
        channel: p.channel,
        users: p.users,
      })) as Record<string, unknown>;
      return data.channel;
    },
  });

  rl.registerAction("channel.kick", {
    access: "write",
    description: "Remove a user from a channel",
    inputSchema: t.Object(
      {
        channel: t.String(),
        user: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        "conversations.kick",
        input as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("channel.join", {
    access: "write",
    description: "Join a channel",
    inputSchema: t.Object(
      {
        channel: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(ctx, "POST", "conversations.join", {
        channel: (input as Record<string, unknown>).channel,
      })) as Record<string, unknown>;
      return data.channel;
    },
  });

  rl.registerAction("channel.leave", {
    access: "write",
    description: "Leave a channel",
    inputSchema: t.Object(
      {
        channel: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(ctx, "POST", "conversations.leave", {
        channel: (input as Record<string, unknown>).channel,
      });
    },
  });

  rl.registerAction("channel.archive", {
    access: "write",
    description: "Archive a channel",
    inputSchema: t.Object(
      {
        channel: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(ctx, "POST", "conversations.archive", {
        channel: (input as Record<string, unknown>).channel,
      });
    },
  });

  rl.registerAction("channel.unarchive", {
    access: "write",
    description: "Unarchive a channel",
    inputSchema: t.Object(
      {
        channel: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(ctx, "POST", "conversations.unarchive", {
        channel: (input as Record<string, unknown>).channel,
      });
    },
  });

  rl.registerAction("channel.rename", {
    access: "write",
    description: "Rename a channel",
    inputSchema: t.Object(
      {
        channel: t.String(),
        name: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(
        ctx,
        "POST",
        "conversations.rename",
        input as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.channel;
    },
  });

  rl.registerAction("channel.setTopic", {
    access: "write",
    description: "Set channel topic",
    inputSchema: t.Object(
      {
        channel: t.String(),
        topic: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(
        ctx,
        "POST",
        "conversations.setTopic",
        input as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.channel;
    },
  });

  rl.registerAction("channel.setPurpose", {
    access: "write",
    description: "Set channel purpose",
    inputSchema: t.Object(
      {
        channel: t.String(),
        purpose: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(
        ctx,
        "POST",
        "conversations.setPurpose",
        input as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.channel;
    },
  });

  rl.registerAction("channel.members", {
    access: "read",
    description: "List channel members",
    inputSchema: t.Object(
      {
        channel: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { channel: p.channel };
      if (p.limit) qs.limit = p.limit;
      const data = (await api(
        ctx,
        "GET",
        "conversations.members",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return (data.members as string[]).map((m) => ({ member: m }));
    },
  });

  // ── Reaction ────────────────────────────────────────

  rl.registerAction("reaction.add", {
    access: "write",
    description: "Add a reaction to a message",
    inputSchema: t.Object(
      {
        channel: t.String(),
        timestamp: t.String(),
        name: t.String({ description: "Emoji name without colons" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        "reactions.add",
        input as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("reaction.remove", {
    access: "write",
    description: "Remove a reaction",
    inputSchema: t.Object(
      {
        channel: t.String(),
        timestamp: t.String(),
        name: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        "reactions.remove",
        input as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("reaction.get", {
    access: "read",
    description: "Get reactions for a message",
    inputSchema: t.Object(
      {
        channel: t.String(),
        timestamp: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "GET",
        "reactions.get",
        undefined,
        input as Record<string, unknown>,
      );
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.info", {
    access: "read",
    description: "Get user info",
    inputSchema: t.Object(
      {
        user: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(ctx, "GET", "users.info", undefined, {
        user: (input as Record<string, unknown>).user,
      })) as Record<string, unknown>;
      return data.user;
    },
  });

  rl.registerAction("user.list", {
    access: "read",
    description: "List all users",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs: Record<string, unknown> = {};
      if ((input as Record<string, unknown>)?.limit)
        qs.limit = (input as Record<string, unknown>).limit;
      const data = (await api(
        ctx,
        "GET",
        "users.list",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.members;
    },
  });

  rl.registerAction("user.getPresence", {
    access: "read",
    description: "Get a user's presence",
    inputSchema: t.Object(
      {
        user: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(ctx, "GET", "users.getPresence", undefined, {
        user: (input as Record<string, unknown>).user,
      });
    },
  });

  rl.registerAction("user.getProfile", {
    access: "read",
    description: "Get a user's profile",
    inputSchema: t.Object(
      {
        user: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(ctx, "GET", "users.profile.get", undefined, {
        user: (input as Record<string, unknown>).user,
      })) as Record<string, unknown>;
      return data.profile;
    },
  });

  rl.registerAction("user.updateProfile", {
    access: "write",
    description: "Update the authenticated user's profile",
    inputSchema: t.Object(
      {
        profile: t.Record(t.String(), t.Unknown(), { description: "Profile fields to set" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(ctx, "POST", "users.profile.set", {
        profile: (input as Record<string, unknown>).profile,
      })) as Record<string, unknown>;
      return data.profile;
    },
  });

  // ── User Group ──────────────────────────────────────

  rl.registerAction("userGroup.create", {
    access: "write",
    description: "Create a user group",
    inputSchema: t.Object(
      {
        name: t.String(),
        handle: t.Optional(t.String()),
        description: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(
        ctx,
        "POST",
        "usergroups.create",
        input as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.usergroup;
    },
  });

  rl.registerAction("userGroup.list", {
    access: "read",
    description: "List user groups",
    inputSchema: t.Object(
      {
        includeUsers: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs: Record<string, unknown> = {};
      if ((input as Record<string, unknown>)?.includeUsers)
        qs.include_users = true;
      const data = (await api(
        ctx,
        "GET",
        "usergroups.list",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.usergroups;
    },
  });

  rl.registerAction("userGroup.update", {
    access: "write",
    description: "Update a user group",
    inputSchema: t.Object(
      {
        usergroup: t.String(),
        name: t.Optional(t.String()),
        handle: t.Optional(t.String()),
        description: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(
        ctx,
        "POST",
        "usergroups.update",
        input as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.usergroup;
    },
  });

  rl.registerAction("userGroup.enable", {
    access: "write",
    description: "Enable a user group",
    inputSchema: t.Object(
      {
        usergroup: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(ctx, "POST", "usergroups.enable", {
        usergroup: (input as Record<string, unknown>).usergroup,
      })) as Record<string, unknown>;
      return data.usergroup;
    },
  });

  rl.registerAction("userGroup.disable", {
    access: "write",
    description: "Disable a user group",
    inputSchema: t.Object(
      {
        usergroup: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(ctx, "POST", "usergroups.disable", {
        usergroup: (input as Record<string, unknown>).usergroup,
      })) as Record<string, unknown>;
      return data.usergroup;
    },
  });

  // ── File ────────────────────────────────────────────

  rl.registerAction("file.upload", {
    access: "write",
    description:
      "Upload a file and optionally share it to a channel, a DM or a thread. Give exactly one of contentBase64, contentPath (a file on the codemode host) or content (UTF-8 text). `channel` takes a conversation ID, or a user ID to share in a DM with that user (needs the im:write scope). Without `channel` the file stays private to the uploader. Up to 64 MiB. Returns the uploaded files ({ id, title }).",
    inputSchema: t.Object(
      {
        channel: t.Optional(t.String({ description: "Conversation ID (C…, G…, D…) or user ID (U…, W…) to share in a DM" })),
        filename: t.Optional(t.String({ description: "File name, with extension; defaults to contentPath's name, else 'file'" })),
        title: t.Optional(t.String()),
        contentBase64: t.Optional(t.String()),
        contentPath: t.Optional(t.String()),
        content: t.Optional(t.String()),
        initialComment: t.Optional(t.String({ description: "Message text posted with the file" })),
        threadTs: t.Optional(t.String({ description: "Share as a reply in this thread (needs channel)" })),
        altText: t.Optional(t.String({ description: "Description of an image, for screen readers" })),
        snippetType: t.Optional(t.String({ description: "Syntax type of a snippet, e.g. python or javascript" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      if (p.threadTs !== undefined && p.channel === undefined)
        throw new Error("slack: file.upload threadTs needs a channel");
      const file = await contentFile(p as ContentSources, {
        subject: "slack: file.upload",
        maxBytes: MAX_UPLOAD_BYTES,
        oversize: OVERSIZE,
      });
      if (file.bytes.length === 0)
        throw new Error("slack: file.upload content is empty");
      const filename = String(p.filename ?? file.name ?? "file");

      let channel = p.channel === undefined ? undefined : String(p.channel);
      if (channel !== undefined && USER_ID.test(channel)) {
        const opened = (await api(ctx, "POST", "conversations.open", {
          users: channel,
        })) as { channel?: { id?: unknown } };
        if (typeof opened.channel?.id !== "string")
          throw new Error("slack: conversations.open returned no channel");
        channel = opened.channel.id;
      }

      const ticket = await apiForm(ctx, "files.getUploadURLExternal", {
        filename,
        length: file.bytes.length,
        alt_text: p.altText,
        snippet_type: p.snippetType,
      });
      if (
        typeof ticket.upload_url !== "string" ||
        typeof ticket.file_id !== "string"
      )
        throw new Error("slack: files.getUploadURLExternal returned no upload");

      await credentialOk(ctx, slackCredential, "slack", {
        target: "upload",
        path: pathWithin(ctx, slackCredential, "upload", ticket.upload_url),
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: new Uint8Array(file.bytes),
      });

      const done = await apiForm(ctx, "files.completeUploadExternal", {
        files: JSON.stringify([
          { id: ticket.file_id, title: p.title ?? filename },
        ]),
        channel_id: channel,
        initial_comment: p.initialComment,
        thread_ts: p.threadTs,
      });
      return done.files;
    },
  });

  rl.registerAction("file.get", {
    access: "read",
    description: "Get file info",
    inputSchema: t.Object(
      {
        file: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(ctx, "GET", "files.info", undefined, {
        file: (input as Record<string, unknown>).file,
      })) as Record<string, unknown>;
      return data.file;
    },
  });

  rl.registerAction("file.list", {
    access: "read",
    description: "List files",
    inputSchema: t.Object(
      {
        channel: t.Optional(t.String()),
        limit: t.Optional(t.Number()),
        types: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.channel) qs.channel = p.channel;
      if (p.limit) qs.count = p.limit;
      if (p.types) qs.types = p.types;
      const data = (await api(
        ctx,
        "GET",
        "files.list",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.files;
    },
  });

  // ── Star ────────────────────────────────────────────

  rl.registerAction("star.add", {
    access: "write",
    description: "Star an item",
    inputSchema: t.Object(
      {
        channel: t.Optional(t.String()),
        timestamp: t.Optional(t.String()),
        file: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(ctx, "POST", "stars.add", input as Record<string, unknown>);
    },
  });

  rl.registerAction("star.remove", {
    access: "write",
    description: "Unstar an item",
    inputSchema: t.Object(
      {
        channel: t.Optional(t.String()),
        timestamp: t.Optional(t.String()),
        file: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(ctx, "POST", "stars.remove", input as Record<string, unknown>);
    },
  });

  rl.registerAction("star.list", {
    access: "read",
    description: "List starred items",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs: Record<string, unknown> = {};
      if ((input as Record<string, unknown>)?.limit)
        qs.limit = (input as Record<string, unknown>).limit;
      const data = (await api(
        ctx,
        "GET",
        "stars.list",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.items;
    },
  });
}
