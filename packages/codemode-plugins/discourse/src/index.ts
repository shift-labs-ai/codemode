import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { discourseCredential } from "./credentials.js";
import * as t from "typebox";

function req(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
) {
  // Public companion header naming the user the admin key acts as.
  const apiUsername = (ctx.connection.config.apiUsername as string) ?? "system";
  return credentialJson(ctx, discourseCredential, "discourse", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    headers: { "Api-Username": apiUsername },
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

export default function discourse(rl: CodemodePluginAPI) {
  rl.setName("discourse");
  rl.setVersion("0.1.0");
  rl.setCredential(discourseCredential);

  rl.setConnectionSchema({
    host: {
      type: "string",
      required: true,
      description: "Discourse instance URL (e.g. https://forum.example.com)",
      env: "DISCOURSE_HOST",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "Discourse API key",
      env: "DISCOURSE_API_KEY",
    },
    apiUsername: {
      type: "string",
      required: false,
      description: "API username (default: system)",
      env: "DISCOURSE_API_USERNAME",
      default: "system",
    },
  });

  // ── Category ────────────────────────────────────────

  rl.registerAction("category.create", {
    access: "write",
    description: "Create a category",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Category name" }),
        color: t.String({ description: "Hex color (e.g. 0088CC)" }),
        textColor: t.String({ description: "Text hex color (e.g. FFFFFF)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, color, textColor } = input as Record<string, unknown>;
      const data = (await req(ctx, "POST", "categories.json", {
        name,
        color,
        text_color: textColor,
      })) as Record<string, unknown>;
      return data.category;
    },
  });

  rl.registerAction("category.list", {
    access: "read",
    description: "List all categories",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await req(ctx, "GET", "categories.json")) as Record<
        string,
        unknown
      >;
      const list = (data.category_list as Record<string, unknown>)
        .categories as unknown[];
      if (limit) return list.slice(0, limit);
      return list;
    },
  });

  rl.registerAction("category.update", {
    access: "write",
    description: "Update a category",
    inputSchema: t.Object(
      {
        categoryId: t.String({ description: "Category ID" }),
        name: t.String({ description: "New name" }),
        color: t.Optional(t.String({ description: "New hex color" })),
        textColor: t.Optional(t.String({ description: "New text color" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { categoryId, name, color, textColor } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { name };
      if (color) body.color = color;
      if (textColor) body.text_color = textColor;
      const data = (await req(
        ctx,
        "PUT",
        `categories/${pathSegment(categoryId)}.json`,
        body,
      )) as Record<string, unknown>;
      return data.category;
    },
  });

  // ── Group ───────────────────────────────────────────

  rl.registerAction("group.create", {
    access: "write",
    description: "Create a group",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Group name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name } = input as { name: string };
      const data = (await req(ctx, "POST", "admin/groups.json", {
        group: { name },
      })) as Record<string, unknown>;
      return data.basic_group;
    },
  });

  rl.registerAction("group.get", {
    access: "read",
    description: "Get a group by name",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Group name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name } = input as { name: string };
      const data = (await req(
        ctx,
        "GET",
        `groups/${pathSegment(name)}`,
      )) as Record<string, unknown>;
      return data.group;
    },
  });

  rl.registerAction("group.list", {
    access: "read",
    description: "List all groups",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await req(ctx, "GET", "groups.json")) as Record<
        string,
        unknown
      >;
      const groups = data.groups as unknown[];
      if (limit) return groups.slice(0, limit);
      return groups;
    },
  });

  rl.registerAction("group.update", {
    access: "write",
    description: "Update a group",
    inputSchema: t.Object(
      {
        groupId: t.String({ description: "Group ID" }),
        name: t.String({ description: "New group name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { groupId, name } = input as { groupId: string; name: string };
      return req(ctx, "PUT", `groups/${pathSegment(groupId)}.json`, {
        group: { name },
      });
    },
  });

  // ── Post ────────────────────────────────────────────

  rl.registerAction("post.create", {
    access: "write",
    description: "Create a post (new topic or reply)",
    inputSchema: t.Object(
      {
        title: t.Optional(t.String({ description: "Topic title (required for new topics)" })),
        content: t.String({ description: "Post content (raw markdown)" }),
        categoryId: t.Optional(t.Number({ description: "Category ID (for new topics)" })),
        topicId: t.Optional(t.Number({ description: "Topic ID (for replies)" })),
        replyToPostNumber: t.Optional(t.Number({ description: "Post number to reply to" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { title, content, categoryId, topicId, replyToPostNumber } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { raw: content };
      if (title) body.title = title;
      if (categoryId) body.category = categoryId;
      if (topicId) body.topic_id = topicId;
      if (replyToPostNumber) body.reply_to_post_number = replyToPostNumber;
      return req(ctx, "POST", "posts.json", body);
    },
  });

  rl.registerAction("post.get", {
    access: "read",
    description: "Get a post by ID",
    inputSchema: t.Object(
      {
        postId: t.String({ description: "Post ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "GET",
        `posts/${pathSegment((input as { postId: string }).postId)}`,
      );
    },
  });

  rl.registerAction("post.list", {
    access: "read",
    description: "List latest posts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await req(ctx, "GET", "posts.json")) as Record<
        string,
        unknown
      >;
      const posts = data.latest_posts as unknown[];
      if (limit) return posts.slice(0, limit);
      return posts;
    },
  });

  rl.registerAction("post.update", {
    access: "write",
    description: "Update a post",
    inputSchema: t.Object(
      {
        postId: t.String({ description: "Post ID" }),
        content: t.String({ description: "New content (raw markdown)" }),
        editReason: t.Optional(t.String({ description: "Reason for edit" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { postId, content, editReason } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { raw: content };
      if (editReason) body.edit_reason = editReason;
      const data = (await req(
        ctx,
        "PUT",
        `posts/${pathSegment(postId)}.json`,
        body,
      )) as Record<string, unknown>;
      return data.post;
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.create", {
    access: "write",
    description: "Create a user",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Full name" }),
        email: t.String({ description: "Email address" }),
        username: t.String({ description: "Username" }),
        password: t.String({ description: "Password" }),
        active: t.Optional(t.Boolean({ description: "Create as active (default: false)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, email, username, password, active } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { name, email, username, password };
      if (active !== undefined) body.active = active;
      return req(ctx, "POST", "users.json", body);
    },
  });

  rl.registerAction("user.get", {
    access: "read",
    description: "Get a user by username or external ID",
    inputSchema: t.Object(
      {
        username: t.Optional(t.String({ description: "Username" })),
        externalId: t.Optional(t.String({ description: "External (SSO) ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { username, externalId } = (input ?? {}) as Record<string, unknown>;
      if (externalId)
        return req(ctx, "GET", `u/by-external/${pathSegment(externalId)}.json`);
      if (username) return req(ctx, "GET", `users/${pathSegment(username)}`);
      throw new Error("Provide either username or externalId");
    },
  });

  rl.registerAction("user.list", {
    access: "read",
    description: "List users (admin)",
    inputSchema: t.Object(
      {
        flag: t.Optional(t.String({ description: "Filter: active (default), new, staff, suspended, blocked" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
        order: t.Optional(t.String({ description: "Order by field" })),
        asc: t.Optional(t.Boolean({ description: "Ascending order" })),
        showEmails: t.Optional(t.Boolean({ description: "Include email addresses" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        flag = "active",
        limit,
        order,
        asc,
        showEmails,
      } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (order) qs.order = order;
      if (asc !== undefined) qs.asc = asc;
      if (showEmails) qs.show_emails = true;
      let data = (await req(
        ctx,
        "GET",
        `admin/users/list/${pathSegment(flag)}.json`,
        undefined,
        qs,
      )) as unknown[];
      if (limit) data = data.slice(0, limit as number);
      return data;
    },
  });

  // ── User Group ──────────────────────────────────────

  rl.registerAction("userGroup.add", {
    access: "write",
    description: "Add users to a group",
    inputSchema: t.Object(
      {
        groupId: t.String({ description: "Group ID" }),
        usernames: t.String({ description: "Comma-separated usernames" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { groupId, usernames } = input as {
        groupId: string;
        usernames: string;
      };
      return req(ctx, "PUT", `groups/${pathSegment(groupId)}/members.json`, {
        usernames,
      });
    },
  });

  rl.registerAction("userGroup.remove", {
    access: "write",
    description: "Remove users from a group",
    inputSchema: t.Object(
      {
        groupId: t.String({ description: "Group ID" }),
        usernames: t.String({ description: "Comma-separated usernames" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { groupId, usernames } = input as {
        groupId: string;
        usernames: string;
      };
      return req(ctx, "DELETE", `groups/${pathSegment(groupId)}/members.json`, {
        usernames,
      });
    },
  });
}
