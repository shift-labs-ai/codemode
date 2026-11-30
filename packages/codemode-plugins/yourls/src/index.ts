import {
  type ActionContext,
  answerFailed,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { yourlsCredential } from "./credentials.js";
import * as t from "typebox";

async function apiRequest(
  ctx: ActionContext,
  qs: Record<string, unknown>,
): Promise<unknown> {
  const data = (await credentialJson(ctx, yourlsCredential, "yourls", {
    target: "api",
    path: "yourls-api.php",
    query: { ...qs, format: "json" },
  })) as Record<string, unknown>;
  if (data.status === "fail")
    throw answerFailed("yourls", { code: data.code, message: data.message });
  return data;
}

export default function yourls(rl: CodemodePluginAPI) {
  rl.setName("yourls");
  rl.setVersion("0.1.0");
  rl.setCredential(yourlsCredential);
  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Yourls installation URL",
      env: "YOURLS_URL",
    },
    signature: {
      type: "string",
      required: true,
      description: "Yourls signature token",
      env: "YOURLS_SIGNATURE",
    },
  });

  rl.registerAction("url.shorten", {
    access: "write",
    description: "Shorten a URL",
    inputSchema: t.Object(
      {
        url: t.String(),
        keyword: t.Optional(t.String({ description: "Custom short URL keyword" })),
        title: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { action: "shorturl", url: p.url };
      if (p.keyword) qs.keyword = p.keyword;
      if (p.title) qs.title = p.title;
      return apiRequest(ctx, qs);
    },
  });

  rl.registerAction("url.expand", {
    access: "read",
    description: "Expand a short URL to its original",
    inputSchema: t.Object(
      {
        shortUrl: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, {
        action: "expand",
        shorturl: (input as Record<string, unknown>).shortUrl,
      });
    },
  });

  rl.registerAction("url.stats", {
    access: "read",
    description: "Get stats for a short URL",
    inputSchema: t.Object(
      {
        shortUrl: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, {
        action: "url-stats",
        shorturl: (input as Record<string, unknown>).shortUrl,
      })) as Record<string, unknown>;
      return data.link;
    },
  });
}
