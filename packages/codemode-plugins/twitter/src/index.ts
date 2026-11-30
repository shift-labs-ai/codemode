import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { twitterCredential } from "./credentials.js";
import * as t from "typebox";

async function api(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
  fullOutput = false,
): Promise<unknown> {
  const json = (await credentialJson(ctx, twitterCredential, "twitter", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  })) as Record<string, unknown>;
  return fullOutput ? json : json.data;
}

async function paginate(
  ctx: ActionContext,
  path: string,
  qs: Record<string, unknown> = {},
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let nextToken: string | undefined;
  qs.max_results = limit && limit < 100 ? limit : 10;
  do {
    if (nextToken) qs.next_token = nextToken;
    const res = (await api(
      ctx,
      "GET",
      path,
      undefined,
      { ...qs },
      true,
    )) as Record<string, unknown>;
    const data = res.data as unknown[] | undefined;
    if (data) results.push(...data);
    nextToken = (res.meta as Record<string, unknown>)?.next_token as
      | string
      | undefined;
    if (limit && results.length >= limit) {
      return results.slice(0, limit);
    }
  } while (nextToken);
  return results;
}

export default function twitter(rl: CodemodePluginAPI) {
  rl.setName("twitter");
  rl.setVersion("0.1.0");
  rl.setCredential(twitterCredential);
  rl.setConnectionSchema({
    bearerToken: {
      type: "string",
      required: true,
      description: "OAuth2 Bearer token for Twitter/X API v2",
      env: "TWITTER_BEARER_TOKEN",
    },
  });
  // ── Tweet ───────────────────────────────────────────

  rl.registerAction("tweet.create", {
    access: "write",
    description: "Create a tweet (post, quote, or reply)",
    inputSchema: t.Object(
      {
        text: t.String(),
        quoteTweetId: t.Optional(t.String({ description: "Tweet ID to quote" })),
        replyToTweetId: t.Optional(t.String({ description: "Tweet ID to reply to" })),
        mediaId: t.Optional(t.String()),
        placeId: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { text: p.text };
      if (p.quoteTweetId) body.quote_tweet_id = p.quoteTweetId;
      if (p.replyToTweetId)
        body.reply = { in_reply_to_tweet_id: p.replyToTweetId };
      if (p.mediaId) body.media = { media_ids: [p.mediaId] };
      if (p.placeId) body.geo = { place_id: p.placeId };
      return api(ctx, "POST", "tweets", body);
    },
  });

  rl.registerAction("tweet.delete", {
    access: "write",
    description: "Delete a tweet",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "DELETE",
        `tweets/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction("tweet.like", {
    access: "write",
    description: "Like a tweet (requires user context)",
    inputSchema: t.Object(
      {
        tweetId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const user = (await api(ctx, "GET", "users/me")) as Record<
        string,
        unknown
      >;
      return api(ctx, "POST", `users/${pathSegment(user.id)}/likes`, {
        tweet_id: (input as Record<string, unknown>).tweetId,
      });
    },
  });

  rl.registerAction("tweet.retweet", {
    access: "write",
    description: "Retweet a tweet (requires user context)",
    inputSchema: t.Object(
      {
        tweetId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const user = (await api(ctx, "GET", "users/me")) as Record<
        string,
        unknown
      >;
      return api(ctx, "POST", `users/${pathSegment(user.id)}/retweets`, {
        tweet_id: (input as Record<string, unknown>).tweetId,
      });
    },
  });

  rl.registerAction("tweet.search", {
    access: "read",
    description: "Search recent tweets (last 7 days)",
    inputSchema: t.Object(
      {
        query: t.String(),
        limit: t.Optional(t.Number({ description: "Max results (default all)" })),
        sortOrder: t.Optional(t.String({ description: "recency or relevancy" })),
        startTime: t.Optional(t.String({ description: "ISO datetime" })),
        endTime: t.Optional(t.String({ description: "ISO datetime" })),
        tweetFields: t.Optional(t.String({ description: "Comma-separated fields like author_id,created_at,public_metrics" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { query: p.query };
      if (p.sortOrder) qs.sort_order = p.sortOrder;
      if (p.startTime) qs.start_time = p.startTime;
      if (p.endTime) qs.end_time = p.endTime;
      if (p.tweetFields) qs["tweet.fields"] = p.tweetFields;
      const limit = p.limit as number | undefined;
      if (limit) {
        return paginate(ctx, "tweets/search/recent", qs, limit);
      }
      return paginate(ctx, "tweets/search/recent", qs);
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.get", {
    access: "read",
    description: "Get a user by username or ID",
    inputSchema: t.Object(
      {
        username: t.Optional(t.String({ description: "Username (without @)" })),
        id: t.Optional(t.String({ description: "User ID" })),
        me: t.Optional(t.Boolean({ description: "Get the authenticated user" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      if (p.me) return api(ctx, "GET", "users/me");
      if (p.username) {
        const name = (p.username as string).replace(/^@/, "");
        return api(ctx, "GET", `users/by/username/${pathSegment(name)}`);
      }
      if (p.id) return api(ctx, "GET", `users/${pathSegment(p.id)}`);
      throw new Error("Provide username, id, or set me=true");
    },
  });

  // ── List ────────────────────────────────────────────

  rl.registerAction("list.addMember", {
    access: "write",
    description: "Add a user to a list",
    inputSchema: t.Object(
      {
        listId: t.String(),
        userId: t.String({ description: "User ID to add" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(ctx, "POST", `lists/${pathSegment(p.listId)}/members`, {
        user_id: p.userId,
      });
    },
  });

  // ── Direct Message ──────────────────────────────────

  rl.registerAction("dm.create", {
    access: "write",
    description: "Send a direct message to a user",
    inputSchema: t.Object(
      {
        userId: t.String({ description: "Recipient user ID" }),
        text: t.String(),
        mediaId: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { text: p.text };
      if (p.mediaId) body.attachments = [{ media_id: p.mediaId }];
      return api(
        ctx,
        "POST",
        `dm_conversations/with/${pathSegment(p.userId)}/messages`,
        body,
      );
    },
  });
}
