import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { urlscanioCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, urlscanioCredential, "urlscanio", {
    target: "api",
    path,
    method,
    query,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function urlscanio(rl: CodemodePluginAPI) {
  rl.setName("urlscanio");
  rl.setVersion("0.1.0");
  rl.setCredential(urlscanioCredential);
  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "urlscan.io API key",
      env: "URLSCANIO_API_KEY",
    },
  });

  rl.registerAction("scan.perform", {
    access: "write",
    description: "Submit a URL for scanning",
    inputSchema: t.Object(
      {
        url: t.String(),
        visibility: t.Optional(t.String({ description: "public, private, or unlisted" })),
        tags: t.Optional(t.String({ description: "Comma-separated tags (max 10)" })),
        customAgent: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { url: p.url };
      if (p.visibility) body.visibility = p.visibility;
      if (p.tags)
        body.tags = (p.tags as string).split(",").map((tag) => tag.trim());
      if (p.customAgent) body.customAgent = p.customAgent;
      return apiRequest(ctx, "POST", "scan", body);
    },
  });

  rl.registerAction("scan.get", {
    access: "read",
    description: "Get scan results by ID",
    inputSchema: t.Object(
      {
        scanId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `result/${pathSegment((input as Record<string, unknown>).scanId)}`,
      );
    },
  });

  rl.registerAction("scan.search", {
    access: "read",
    description: "Search scan results",
    inputSchema: t.Object(
      {
        query: t.Optional(t.String({ description: "Search query" })),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { size: p.limit ?? 100 };
      if (p.query) qs.q = p.query;
      const data = (await apiRequest(
        ctx,
        "GET",
        "search",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.results;
    },
  });
}
