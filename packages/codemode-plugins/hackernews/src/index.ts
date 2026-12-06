import {
  type ActionContext,
  type CodemodePluginAPI,
  networkFetch,
  pathSegment,
} from "@shiftlabs/codemode";
import * as t from "typebox";

const ALGOLIA_URL = "https://hn.algolia.com/api/v1";
const FIREBASE_URL = "https://hacker-news.firebaseio.com/v0";

async function algoliaRequest(
  ctx: ActionContext,
  endpoint: string,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  const url = new URL(`${ALGOLIA_URL}/${endpoint}`);
  if (qs) {
    for (const [k, v] of Object.entries(qs)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  }
  const res = await networkFetch(ctx)(url.toString());
  if (!res.ok)
    throw new Error(`HN API error ${res.status}: ${await res.text()}`);
  return res.json();
}

async function firebaseRequest(
  ctx: ActionContext,
  endpoint: string,
): Promise<unknown> {
  const res = await networkFetch(ctx)(`${FIREBASE_URL}/${endpoint}.json`);
  if (!res.ok)
    throw new Error(`HN Firebase API error ${res.status}: ${await res.text()}`);
  return res.json();
}

export default function hackernews(rl: CodemodePluginAPI) {
  rl.setName("hackernews");
  rl.setVersion("0.1.0");

  // No auth needed
  rl.setConnectionSchema({});

  rl.registerAction("article.get", {
    access: "read",
    description: "Get a Hacker News article/item by ID",
    inputSchema: t.Object(
      {
        articleId: t.String({ description: "Item ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return firebaseRequest(
        ctx,
        `item/${pathSegment((input as { articleId: string }).articleId)}`,
      );
    },
  });

  rl.registerAction("article.search", {
    access: "read",
    description: "Search Hacker News articles",
    inputSchema: t.Object(
      {
        query: t.String({ description: "Search query" }),
        tags: t.Optional(t.String({ description: "Filter tags: story, comment, ask_hn, show_hn, poll, front_page" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { query, tags, limit } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { query };
      if (tags) qs.tags = tags;
      if (limit) qs.hitsPerPage = limit;
      const data = (await algoliaRequest(ctx, "search", qs)) as Record<
        string,
        unknown
      >;
      return data.hits;
    },
  });

  rl.registerAction("user.get", {
    access: "read",
    description: "Get a Hacker News user by username",
    inputSchema: t.Object(
      {
        username: t.String({ description: "Username" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return firebaseRequest(
        ctx,
        `user/${pathSegment((input as { username: string }).username)}`,
      );
    },
  });

  rl.registerAction("all.top", {
    access: "read",
    description: "Get top stories",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results (default: 30)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit = 30 } = (input ?? {}) as { limit?: number };
      const ids = (await firebaseRequest(ctx, "topstories")) as number[];
      const items = await Promise.all(
        ids.slice(0, limit).map((id) => firebaseRequest(ctx, `item/${id}`)),
      );
      return items;
    },
  });

  rl.registerAction("all.new", {
    access: "read",
    description: "Get newest stories",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results (default: 30)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit = 30 } = (input ?? {}) as { limit?: number };
      const ids = (await firebaseRequest(ctx, "newstories")) as number[];
      const items = await Promise.all(
        ids.slice(0, limit).map((id) => firebaseRequest(ctx, `item/${id}`)),
      );
      return items;
    },
  });

  rl.registerAction("all.best", {
    access: "read",
    description: "Get best stories",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results (default: 30)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit = 30 } = (input ?? {}) as { limit?: number };
      const ids = (await firebaseRequest(ctx, "beststories")) as number[];
      const items = await Promise.all(
        ids.slice(0, limit).map((id) => firebaseRequest(ctx, `item/${id}`)),
      );
      return items;
    },
  });
}
