import {
  type ActionContext,
  type CodemodePluginAPI,
  networkFetch,
  pathSegment,
} from "@shiftlabs/codemode";
import * as t from "typebox";

const BASE = "https://www.postb.in";

async function apiRequest(
  ctx: ActionContext,
  method: string,
  path: string,
  body?: string,
): Promise<unknown> {
  const init: RequestInit = {
    method,
    headers: { "Content-Type": "application/json" },
  };
  if (body !== undefined) init.body = body;
  const res = await networkFetch(ctx)(`${BASE}${path}`, init);
  if (!res.ok)
    throw new Error(`PostBin error ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : {};
}

function parseBinId(binId: string): string {
  const match = /\b\d{13}-\d{13}\b/.exec(binId);
  if (!match) throw new Error(`Invalid Bin ID format: ${binId}`);
  return match[0];
}

function transformBin(data: Record<string, unknown>): Record<string, unknown> {
  const binId = data.binId as string;
  return {
    binId,
    nowTimestamp: data.now,
    nowIso: new Date(data.now as string).toISOString(),
    expiresTimestamp: data.expires,
    expiresIso: new Date(data.expires as string).toISOString(),
    requestUrl: `${BASE}/${binId}`,
    viewUrl: `${BASE}/b/${binId}`,
  };
}

export default function postbin(rl: CodemodePluginAPI) {
  rl.setName("postbin");
  rl.setVersion("0.1.0");

  rl.setConnectionSchema({});

  rl.registerAction("bin.create", {
    access: "write",
    description: "Create a new PostBin bin (no auth required)",
    inputSchema: t.Object({}, { additionalProperties: false }),
    async execute(_input, ctx) {
      const data = (await apiRequest(ctx, "POST", "/api/bin")) as Record<
        string,
        unknown
      >;
      return transformBin(data);
    },
  });

  rl.registerAction("bin.get", {
    access: "read",
    description: "Get a bin's info",
    inputSchema: t.Object(
      {
        binId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const id = parseBinId((input as Record<string, unknown>).binId as string);
      const data = (await apiRequest(ctx, "GET", `/api/bin/${id}`)) as Record<
        string,
        unknown
      >;
      return transformBin(data);
    },
  });

  rl.registerAction("bin.delete", {
    access: "write",
    description: "Delete a bin",
    inputSchema: t.Object(
      {
        binId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const id = parseBinId((input as Record<string, unknown>).binId as string);
      await apiRequest(ctx, "DELETE", `/api/bin/${id}`);
      return { success: true };
    },
  });

  rl.registerAction("request.get", {
    access: "read",
    description: "Get a specific request from a bin",
    inputSchema: t.Object(
      {
        binId: t.String(),
        requestId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const id = parseBinId(p.binId as string);
      return apiRequest(
        ctx,
        "GET",
        `/api/bin/${id}/req/${pathSegment(p.requestId)}`,
      );
    },
  });

  rl.registerAction("request.removeFirst", {
    access: "write",
    description: "Remove and return the first request from a bin",
    inputSchema: t.Object(
      {
        binId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const id = parseBinId((input as Record<string, unknown>).binId as string);
      return apiRequest(ctx, "GET", `/api/bin/${id}/req/shift`);
    },
  });

  rl.registerAction("request.send", {
    access: "write",
    description: "Send a test request to a bin",
    inputSchema: t.Object(
      {
        binId: t.String(),
        content: t.Optional(t.String({ description: "Request body content" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const id = parseBinId(p.binId as string);
      const data = await apiRequest(
        ctx,
        "POST",
        `/${id}`,
        p.content ? JSON.stringify({ content: p.content }) : undefined,
      );
      return { requestId: data };
    },
  });
}
