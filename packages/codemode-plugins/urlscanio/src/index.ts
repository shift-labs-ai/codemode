import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { urlscanioCredential } from "./credentials.js";
import * as tb from "typebox";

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
    inputSchema: tb.Object(
      {
        url: tb.String(),
        visibility: tb.Optional(tb.String({ description: "public, private, or unlisted" })),
        tags: tb.Optional(tb.String({ description: "Comma-separated tags (max 10)" })),
        customAgent: tb.Optional(tb.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { url: p.url };
      if (p.visibility) body.visibility = p.visibility;
      if (p.tags)
        body.tags = (p.tags as string).split(",").map((t) => t.trim());
      if (p.customAgent) body.customAgent = p.customAgent;
      return apiRequest(ctx, "POST", "scan", body);
    },
  });

  rl.registerAction("scan.get", {
    access: "read",
    description: "Get scan results by ID",
    inputSchema: tb.Object(
      {
        scanId: tb.String(),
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
    inputSchema: tb.Object(
      {
        query: tb.Optional(tb.String({ description: "Search query" })),
        limit: tb.Optional(tb.Number()),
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
