import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { disqusCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  endpoint: string,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, disqusCredential, "disqus", {
    target: "api",
    path: endpoint,
    query: qs,
  });
}

async function paginate(
  ctx: ActionContext,
  endpoint: string,
  qs: Record<string, unknown>,
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let cursor: string | undefined;
  do {
    const q = { ...qs, limit: 100 } as Record<string, unknown>;
    if (cursor) q.cursor = cursor;
    const data = (await apiRequest(ctx, endpoint, q)) as Record<
      string,
      unknown
    >;
    const items = data.response as unknown[];
    results.push(...items);
    const c = data.cursor as Record<string, unknown> | undefined;
    if (c?.more && c?.hasNext) {
      cursor = c.id as string;
    } else {
      break;
    }
    if (limit && results.length >= limit) break;
  } while (true);
  return limit ? results.slice(0, limit) : results;
}

export default function disqus(rl: CodemodePluginAPI) {
  rl.setName("disqus");
  rl.setVersion("0.1.0");
  rl.setCredential(disqusCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Disqus API key (access token)",
      env: "DISQUS_API_KEY",
    },
  });

  rl.registerAction("forum.get", {
    access: "read",
    description: "Get forum details",
    inputSchema: t.Object(
      {
        forum: t.String({ description: "Forum short name (ID)" }),
        related: t.Optional(t.Array(t.Unknown(), { description: "Relations to include (e.g. ['author'])" })),
        attach: t.Optional(t.Array(t.Unknown(), { description: "Attach fields (e.g. ['counters'])" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { forum, related, attach } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { forum };
      if (related) qs.related = related;
      if (attach) qs.attach = attach;
      const data = (await apiRequest(ctx, "forums/details.json", qs)) as Record<
        string,
        unknown
      >;
      return data.response;
    },
  });

  rl.registerAction("forum.listPosts", {
    access: "read",
    description: "List posts in a forum",
    inputSchema: t.Object(
      {
        forum: t.String({ description: "Forum short name" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
        order: t.Optional(t.String({ description: "Sort order: asc or desc" })),
        query: t.Optional(t.String({ description: "Search query" })),
        since: t.Optional(t.String({ description: "Filter posts since (ISO datetime or unix timestamp)" })),
        related: t.Optional(t.Array(t.Unknown(), { description: "Relations (e.g. ['thread'])" })),
        include: t.Optional(t.Array(t.Unknown(), { description: "Include filters (e.g. ['approved'])" })),
        filters: t.Optional(t.Array(t.Unknown(), { description: "Post filters (e.g. ['Is_Flagged'])" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { forum, limit, order, query, since, related, include, filters } =
        (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { forum };
      if (order) qs.order = order;
      if (query) qs.query = query;
      if (since) qs.since = since;
      if (related) qs.related = related;
      if (include) qs.include = include;
      if (filters) qs.filters = filters;
      return paginate(
        ctx,
        "forums/listPosts.json",
        qs,
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("forum.listCategories", {
    access: "read",
    description: "List categories in a forum",
    inputSchema: t.Object(
      {
        forum: t.String({ description: "Forum short name" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
        order: t.Optional(t.String({ description: "Sort order: asc or desc" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { forum, limit, order } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { forum };
      if (order) qs.order = order;
      return paginate(
        ctx,
        "forums/listCategories.json",
        qs,
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("forum.listThreads", {
    access: "read",
    description: "List threads in a forum",
    inputSchema: t.Object(
      {
        forum: t.String({ description: "Forum short name" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
        order: t.Optional(t.String({ description: "Sort order: asc or desc" })),
        since: t.Optional(t.String({ description: "Filter since (ISO datetime or unix timestamp)" })),
        related: t.Optional(t.Array(t.Unknown(), { description: "Relations (e.g. ['author', 'forum'])" })),
        include: t.Optional(t.Array(t.Unknown(), { description: "Thread states (e.g. ['open', 'closed', 'killed'])" })),
        thread: t.Optional(t.String({ description: "Look up specific thread by ID or ident" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { forum, limit, order, since, related, include, thread } = (input ??
        {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { forum };
      if (order) qs.order = order;
      if (since) qs.since = since;
      if (related) qs.related = related;
      if (include) qs.include = include;
      if (thread) qs.thread = thread;
      return paginate(
        ctx,
        "forums/listThreads.json",
        qs,
        limit as number | undefined,
      );
    },
  });
}
