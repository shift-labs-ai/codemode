import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { ghostCredential } from "./credentials.js";
import * as tb from "typebox";

/** A Ghost Admin API call; GET and DELETE carry no body. */
function req(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, ghostCredential, "ghost", {
    target: "admin",
    path,
    method,
    query,
    ...(body && method !== "GET" && method !== "DELETE" ? { json: body } : {}),
  });
}

export default function ghost(rl: CodemodePluginAPI) {
  rl.setName("ghost");
  rl.setVersion("0.1.0");
  rl.setCredential(ghostCredential);

  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Ghost site URL (e.g. https://myblog.com)",
      env: "GHOST_URL",
    },
    adminApiKey: {
      type: "string",
      required: true,
      description: "Admin API key (format: {id}:{secret})",
      env: "GHOST_ADMIN_API_KEY",
    },
  });

  rl.registerAction("post.create", {
    access: "write",
    description: "Create a post",
    inputSchema: tb.Object(
      {
        title: tb.String({ description: "Post title" }),
        html: tb.Optional(tb.String({ description: "Post content as HTML" })),
        lexical: tb.Optional(tb.String({ description: "Post content as Lexical JSON" })),
        status: tb.Optional(tb.String({ description: "draft (default), published, or scheduled" })),
        publishedAt: tb.Optional(tb.String({ description: "Publish date (ISO 8601, required for scheduled)" })),
        tags: tb.Optional(tb.Array(tb.Unknown(), { description: "Array of tag names or {name} objects" })),
        authors: tb.Optional(tb.Array(tb.Unknown(), { description: "Array of {id} objects" })),
        featured: tb.Optional(tb.Boolean({ description: "Mark as featured" })),
        slug: tb.Optional(tb.String({ description: "Custom slug" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        title,
        html,
        lexical,
        status,
        publishedAt,
        tags,
        authors,
        featured,
        slug,
      } = input as Record<string, unknown>;
      const post: Record<string, unknown> = { title };
      const qs: Record<string, unknown> = {};
      if (html) {
        post.html = html;
        qs.source = "html";
      }
      if (lexical) post.lexical = lexical;
      if (status) post.status = status;
      if (publishedAt) post.published_at = publishedAt;
      if (tags)
        post.tags = (tags as unknown[]).map((t) =>
          typeof t === "string" ? { name: t } : t,
        );
      if (authors) post.authors = authors;
      if (featured !== undefined) post.featured = featured;
      if (slug) post.slug = slug;
      const data = (await req(
        ctx,
        "POST",
        "posts/",
        { posts: [post] },
        qs,
      )) as Record<string, unknown>;
      return (data.posts as unknown[])?.[0];
    },
  });

  rl.registerAction("post.get", {
    access: "read",
    description: "Get a post by ID or slug",
    inputSchema: tb.Object(
      {
        id: tb.Optional(tb.String({ description: "Post ID" })),
        slug: tb.Optional(tb.String({ description: "Post slug" })),
        formats: tb.Optional(tb.String({ description: "Response formats: html, mobiledoc, lexical" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, slug, formats } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (formats) qs.formats = formats;
      let endpoint: string;
      if (slug) endpoint = `posts/slug/${pathSegment(slug)}/`;
      else if (id) endpoint = `posts/${pathSegment(id)}/`;
      else throw new Error("Provide either id or slug");
      const data = (await req(ctx, "GET", endpoint, undefined, qs)) as Record<
        string,
        unknown
      >;
      return (data.posts as unknown[])?.[0];
    },
  });

  rl.registerAction("post.list", {
    access: "read",
    description: "List posts",
    inputSchema: tb.Object(
      {
        limit: tb.Optional(tb.Number({ description: "Max results (default: 15)" })),
        page: tb.Optional(tb.Number({ description: "Page number" })),
        filter: tb.Optional(tb.String({ description: "Ghost filter string (e.g. 'tag:news')" })),
        formats: tb.Optional(tb.String({ description: "Response formats" })),
        order: tb.Optional(tb.String({ description: "Order (e.g. 'published_at desc')" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, page, filter, formats, order } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (limit) qs.limit = limit;
      if (page) qs.page = page;
      if (filter) qs.filter = filter;
      if (formats) qs.formats = formats;
      if (order) qs.order = order;
      const data = (await req(ctx, "GET", "posts/", undefined, qs)) as Record<
        string,
        unknown
      >;
      return data.posts;
    },
  });

  rl.registerAction("post.update", {
    access: "write",
    description: "Update a post",
    inputSchema: tb.Object(
      {
        postId: tb.String({ description: "Post ID" }),
        title: tb.Optional(tb.String({ description: "New title" })),
        html: tb.Optional(tb.String({ description: "New HTML content" })),
        lexical: tb.Optional(tb.String({ description: "New Lexical JSON content" })),
        status: tb.Optional(tb.String({ description: "New status" })),
        publishedAt: tb.Optional(tb.String({ description: "New publish date" })),
        tags: tb.Optional(tb.Array(tb.Unknown(), { description: "New tags" })),
        featured: tb.Optional(tb.Boolean({ description: "Featured flag" })),
        slug: tb.Optional(tb.String({ description: "New slug" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        postId,
        title,
        html,
        lexical,
        status,
        publishedAt,
        tags,
        featured,
        slug,
      } = input as Record<string, unknown>;
      // Need updated_at for optimistic locking
      const existing = (await req(
        ctx,
        "GET",
        `posts/${pathSegment(postId)}/`,
        undefined,
        {
          fields: "id,updated_at",
        },
      )) as Record<string, unknown>;
      const currentPost = (existing.posts as Array<Record<string, unknown>>)[0];
      const post: Record<string, unknown> = {
        updated_at: currentPost.updated_at,
      };
      const qs: Record<string, unknown> = {};
      if (title) post.title = title;
      if (html) {
        post.html = html;
        qs.source = "html";
      }
      if (lexical) post.lexical = lexical;
      if (status) post.status = status;
      if (publishedAt) post.published_at = publishedAt;
      if (tags)
        post.tags = (tags as unknown[]).map((t) =>
          typeof t === "string" ? { name: t } : t,
        );
      if (featured !== undefined) post.featured = featured;
      if (slug) post.slug = slug;
      const data = (await req(
        ctx,
        "PUT",
        `posts/${pathSegment(postId)}/`,
        { posts: [post] },
        qs,
      )) as Record<string, unknown>;
      return (data.posts as unknown[])?.[0];
    },
  });

  rl.registerAction("post.delete", {
    access: "write",
    description: "Delete a post",
    inputSchema: tb.Object(
      {
        postId: tb.String({ description: "Post ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await req(
        ctx,
        "DELETE",
        `posts/${pathSegment((input as { postId: string }).postId)}/`,
      );
      return { success: true };
    },
  });
}
