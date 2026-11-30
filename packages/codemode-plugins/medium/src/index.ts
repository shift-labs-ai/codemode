import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { mediumCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, mediumCredential, "medium", {
    target: "api",
    path: endpoint,
    method,
    headers: { "Accept-Charset": "utf-8" },
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

export default function medium(rl: CodemodePluginAPI) {
  rl.setName("medium");
  rl.setVersion("0.1.0");
  rl.setCredential(mediumCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Medium integration token",
      env: "MEDIUM_ACCESS_TOKEN",
    },
  });

  rl.registerAction("post.create", {
    access: "write",
    description:
      "Create a post on Medium. Posts under the authenticated user by default, or under a publication if publicationId is provided.",
    inputSchema: t.Object(
      {
        title: t.String({ description: "Post title (max 100 chars)" }),
        contentFormat: t.String({ description: "'html' or 'markdown'" }),
        content: t.String({ description: "Post body in the specified format" }),
        publicationId: t.Optional(t.String({ description: "Publication ID to post under (omit for personal post)" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of tag strings (max 5, each max 25 chars)" })),
        canonicalUrl: t.Optional(t.String({ description: "Original URL if cross-posting" })),
        publishStatus: t.Optional(t.String({ description: "'public' (default), 'draft', or 'unlisted'" })),
        license: t.Optional(t.String({ description: "License: all-rights-reserved, cc-40-by, cc-40-by-nc, cc-40-by-nc-nd, cc-40-by-nc-sa, cc-40-by-nd, cc-40-by-sa, cc-40-zero, public-domain" })),
        notifyFollowers: t.Optional(t.Boolean({ description: "Notify followers" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        title,
        contentFormat,
        content,
        publicationId,
        tags,
        canonicalUrl,
        publishStatus,
        license,
        notifyFollowers,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        title,
        contentFormat,
        content,
        tags: tags ?? [],
      };
      if (canonicalUrl) body.canonicalUrl = canonicalUrl;
      if (publishStatus) body.publishStatus = publishStatus;
      if (license) body.license = license;
      if (notifyFollowers !== undefined) body.notifyFollowers = notifyFollowers;

      if (publicationId) {
        const resp = (await apiRequest(
          ctx,
          "POST",
          `publications/${pathSegment(publicationId)}/posts`,
          body,
        )) as Record<string, unknown>;
        return resp.data;
      }

      // Get authenticated user ID first
      const me = (await apiRequest(ctx, "GET", "me")) as Record<
        string,
        unknown
      >;
      const authorId = (me.data as Record<string, unknown>).id;
      const resp = (await apiRequest(
        ctx,
        "POST",
        `users/${pathSegment(authorId)}/posts`,
        body,
      )) as Record<string, unknown>;
      return resp.data;
    },
  });

  rl.registerAction("publication.list", {
    access: "read",
    description: "List publications for the authenticated user",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as Record<string, unknown>;
      const me = (await apiRequest(ctx, "GET", "me")) as Record<
        string,
        unknown
      >;
      const userId = (me.data as Record<string, unknown>).id;
      const resp = (await apiRequest(
        ctx,
        "GET",
        `users/${pathSegment(userId)}/publications`,
      )) as Record<string, unknown>;
      let data = resp.data as unknown[];
      if (limit) data = data.slice(0, limit as number);
      return data;
    },
  });

  rl.registerAction("me", {
    access: "read",
    description: "Get the authenticated user's profile",
    async execute(_input, ctx) {
      const resp = (await apiRequest(ctx, "GET", "me")) as Record<
        string,
        unknown
      >;
      return resp.data;
    },
  });
}
