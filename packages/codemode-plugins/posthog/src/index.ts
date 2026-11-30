import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { posthogCredential } from "./credentials.js";
import * as t from "typebox";

/** Every PostHog capture call is a JSON POST. */
function apiRequest(
  ctx: ActionContext,
  endpoint: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, posthogCredential, "posthog", {
    target: "api",
    path: endpoint,
    method: "POST",
    json: body,
  });
}

export default function posthog(rl: CodemodePluginAPI) {
  rl.setName("posthog");
  rl.setVersion("0.1.0");
  rl.setCredential(posthogCredential);

  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "PostHog instance URL (e.g. https://app.posthog.com)",
      env: "POSTHOG_URL",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "PostHog project API key",
      env: "POSTHOG_API_KEY",
    },
  });

  rl.registerAction("alias.create", {
    access: "write",
    description: "Create an alias for a distinct ID",
    inputSchema: t.Object(
      {
        distinctId: t.String(),
        alias: t.String(),
        context: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Context key-value pairs" })),
        timestamp: t.Optional(t.String({ description: "ISO 8601 timestamp" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        type: "alias",
        event: "$create_alias",
        context: p.context ?? {},
        properties: { distinct_id: p.distinctId, alias: p.alias },
      };
      if (p.timestamp) body.timestamp = p.timestamp;
      return apiRequest(ctx, "batch", body);
    },
  });

  rl.registerAction("event.create", {
    access: "write",
    description: "Capture one or more events",
    inputSchema: t.Object(
      {
        events: t.Array(t.Unknown(), { description: "Array of event objects: [{event, distinct_id, properties?, timestamp?}]" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { events } = input as Record<string, unknown>;
      return apiRequest(ctx, "capture", { batch: events });
    },
  });

  rl.registerAction("identity.create", {
    access: "write",
    description: "Identify a user (set person properties)",
    inputSchema: t.Object(
      {
        distinctId: t.String(),
        properties: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Person properties to set" })),
        timestamp: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        event: "$identify",
        distinct_id: p.distinctId,
        properties: p.properties ?? {},
      };
      if (p.timestamp) body.timestamp = p.timestamp;
      return apiRequest(ctx, "batch", body);
    },
  });

  rl.registerAction("track.page", {
    access: "write",
    description: "Track a page view",
    inputSchema: t.Object(
      {
        distinctId: t.String(),
        name: t.String({ description: "Page name" }),
        properties: t.Optional(t.Record(t.String(), t.Unknown())),
        context: t.Optional(t.Record(t.String(), t.Unknown())),
        timestamp: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        type: "page",
        event: "$page",
        name: p.name,
        distinct_id: p.distinctId,
        properties: p.properties ?? {},
        context: p.context ?? {},
      };
      if (p.timestamp) body.timestamp = p.timestamp;
      return apiRequest(ctx, "batch", body);
    },
  });

  rl.registerAction("track.screen", {
    access: "write",
    description: "Track a screen view",
    inputSchema: t.Object(
      {
        distinctId: t.String(),
        name: t.String({ description: "Screen name" }),
        properties: t.Optional(t.Record(t.String(), t.Unknown())),
        context: t.Optional(t.Record(t.String(), t.Unknown())),
        timestamp: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        type: "screen",
        event: "$screen",
        name: p.name,
        distinct_id: p.distinctId,
        properties: p.properties ?? {},
        context: p.context ?? {},
      };
      if (p.timestamp) body.timestamp = p.timestamp;
      return apiRequest(ctx, "batch", body);
    },
  });
}
