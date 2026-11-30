import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { raindropCredential } from "./credentials.js";
import * as tb from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, raindropCredential, "raindrop", {
    target: "api",
    path: endpoint,
    method,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function raindrop(rl: CodemodePluginAPI) {
  rl.setName("raindrop");
  rl.setVersion("0.1.0");
  rl.setCredential(raindropCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Raindrop.io access token",
      env: "RAINDROP_ACCESS_TOKEN",
    },
  });

  // ── Bookmark ────────────────────────────────────────

  rl.registerAction("bookmark.create", {
    access: "write",
    description: "Create a bookmark (raindrop)",
    inputSchema: tb.Object(
      {
        link: tb.String({ description: "URL to bookmark" }),
        collectionId: tb.String(),
        title: tb.Optional(tb.String()),
        tags: tb.Optional(tb.String({ description: "Comma-separated tags" })),
        pleaseParse: tb.Optional(tb.Boolean({ description: "Auto-parse page metadata" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        link: p.link,
        collection: { $id: Number(p.collectionId) },
      };
      if (p.title) body.title = p.title;
      if (p.tags)
        body.tags = (p.tags as string).split(",").map((t) => t.trim());
      if (p.pleaseParse) body.pleaseParse = {};
      const data = (await apiRequest(ctx, "POST", "raindrop", body)) as Record<
        string,
        unknown
      >;
      return data.item;
    },
  });

  rl.registerAction("bookmark.get", {
    access: "read",
    description: "Get a bookmark by ID",
    inputSchema: tb.Object(
      {
        bookmarkId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { bookmarkId } = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "GET",
        `raindrop/${pathSegment(bookmarkId)}`,
      )) as Record<string, unknown>;
      return data.item;
    },
  });

  rl.registerAction("bookmark.list", {
    access: "read",
    description: "List bookmarks in a collection",
    inputSchema: tb.Object(
      {
        collectionId: tb.String(),
        limit: tb.Optional(tb.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "GET",
        `raindrops/${pathSegment(p.collectionId)}`,
      )) as Record<string, unknown>;
      let items = (data.items ?? []) as unknown[];
      if (p.limit) items = items.slice(0, p.limit as number);
      return items;
    },
  });

  rl.registerAction("bookmark.update", {
    access: "write",
    description: "Update a bookmark",
    inputSchema: tb.Object(
      {
        bookmarkId: tb.String(),
        title: tb.Optional(tb.String()),
        link: tb.Optional(tb.String()),
        tags: tb.Optional(tb.String({ description: "Comma-separated tags" })),
        collectionId: tb.Optional(tb.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.title) body.title = p.title;
      if (p.link) body.link = p.link;
      if (p.tags)
        body.tags = (p.tags as string).split(",").map((t) => t.trim());
      if (p.collectionId) body.collection = { $id: Number(p.collectionId) };
      const data = (await apiRequest(
        ctx,
        "PUT",
        `raindrop/${pathSegment(p.bookmarkId)}`,
        body,
      )) as Record<string, unknown>;
      return data.item;
    },
  });

  rl.registerAction("bookmark.delete", {
    access: "write",
    description: "Delete a bookmark",
    inputSchema: tb.Object(
      {
        bookmarkId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { bookmarkId } = input as Record<string, unknown>;
      return apiRequest(ctx, "DELETE", `raindrop/${pathSegment(bookmarkId)}`);
    },
  });

  // ── Collection ──────────────────────────────────────

  rl.registerAction("collection.create", {
    access: "write",
    description: "Create a collection",
    inputSchema: tb.Object(
      {
        title: tb.String(),
        parentId: tb.Optional(tb.String({ description: "Parent collection ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { title: p.title };
      if (p.parentId) body["parent.$id"] = Number(p.parentId);
      const data = (await apiRequest(
        ctx,
        "POST",
        "collection",
        body,
      )) as Record<string, unknown>;
      return data.item;
    },
  });

  rl.registerAction("collection.get", {
    access: "read",
    description: "Get a collection by ID",
    inputSchema: tb.Object(
      {
        collectionId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { collectionId } = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "GET",
        `collection/${pathSegment(collectionId)}`,
      )) as Record<string, unknown>;
      return data.item;
    },
  });

  rl.registerAction("collection.list", {
    access: "read",
    description: "List collections",
    inputSchema: tb.Object(
      {
        type: tb.Optional(tb.String({ description: "parent (default) or children" })),
        limit: tb.Optional(tb.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const endpoint =
        p.type === "children" ? "collections/childrens" : "collections";
      const data = (await apiRequest(ctx, "GET", endpoint)) as Record<
        string,
        unknown
      >;
      let items = (data.items ?? []) as unknown[];
      if (p.limit) items = items.slice(0, p.limit as number);
      return items;
    },
  });

  rl.registerAction("collection.update", {
    access: "write",
    description: "Update a collection",
    inputSchema: tb.Object(
      {
        collectionId: tb.String(),
        title: tb.Optional(tb.String()),
        parentId: tb.Optional(tb.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.title) body.title = p.title;
      if (p.parentId) body["parent.$id"] = Number(p.parentId);
      const data = (await apiRequest(
        ctx,
        "PUT",
        `collection/${pathSegment(p.collectionId)}`,
        body,
      )) as Record<string, unknown>;
      return data.item;
    },
  });

  rl.registerAction("collection.delete", {
    access: "write",
    description: "Delete a collection",
    inputSchema: tb.Object(
      {
        collectionId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { collectionId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "DELETE",
        `collection/${pathSegment(collectionId)}`,
      );
    },
  });

  // ── Tag ─────────────────────────────────────────────

  rl.registerAction("tag.list", {
    access: "read",
    description: "List tags (optionally filtered by collection)",
    inputSchema: tb.Object(
      {
        collectionId: tb.Optional(tb.String()),
        limit: tb.Optional(tb.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const endpoint = p.collectionId
        ? `tags/${pathSegment(p.collectionId)}`
        : "tags";
      const data = (await apiRequest(ctx, "GET", endpoint)) as Record<
        string,
        unknown
      >;
      let items = (data.items ?? []) as unknown[];
      if (p.limit) items = items.slice(0, p.limit as number);
      return items;
    },
  });

  rl.registerAction("tag.delete", {
    access: "write",
    description: "Delete tags",
    inputSchema: tb.Object(
      {
        tags: tb.String({ description: "Comma-separated tag names to delete" }),
        collectionId: tb.Optional(tb.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const endpoint = p.collectionId
        ? `tags/${pathSegment(p.collectionId)}`
        : "tags";
      return apiRequest(ctx, "DELETE", endpoint, {
        tags: (p.tags as string).split(",").map((t) => t.trim()),
      });
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.get", {
    access: "read",
    description: "Get user info (self or by ID)",
    inputSchema: tb.Object(
      {
        userId: tb.Optional(tb.String({ description: "User ID (omit for self)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const userId = (input as Record<string, unknown>)?.userId;
      const endpoint = userId ? `user/${pathSegment(userId)}` : "user";
      const data = (await apiRequest(ctx, "GET", endpoint)) as Record<
        string,
        unknown
      >;
      return data.user;
    },
  });
}
