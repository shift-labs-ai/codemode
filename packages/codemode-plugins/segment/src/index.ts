import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { segmentCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  path: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, segmentCredential, "segment", {
    target: "api",
    path,
    method: "POST",
    json: body,
  });
}

export default function segment(rl: CodemodePluginAPI) {
  rl.setName("segment");
  rl.setVersion("0.1.0");
  rl.setCredential(segmentCredential);

  rl.setConnectionSchema({
    writeKey: {
      type: "string",
      required: true,
      description: "Segment source write key",
      env: "SEGMENT_WRITE_KEY",
    },
  });

  rl.registerAction("identify.create", {
    access: "write",
    description: "Identify a user (tie user to traits)",
    inputSchema: t.Object(
      {
        userId: t.Optional(t.String({ description: "User ID (or anonymousId will be generated)" })),
        anonymousId: t.Optional(t.String()),
        traits: t.Optional(t.Record(t.String(), t.Unknown(), { description: "User traits key-value pairs" })),
        context: t.Optional(t.Record(t.String(), t.Unknown())),
        integrations: t.Optional(t.Record(t.String(), t.Unknown())),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.userId) body.userId = p.userId;
      else body.anonymousId = p.anonymousId ?? crypto.randomUUID();
      if (p.traits) body.traits = p.traits;
      if (p.context) body.context = p.context;
      if (p.integrations) body.integrations = p.integrations;
      return apiRequest(ctx, "identify", body);
    },
  });

  rl.registerAction("track.event", {
    access: "write",
    description: "Track an event",
    inputSchema: t.Object(
      {
        event: t.String({ description: "Event name" }),
        userId: t.Optional(t.String()),
        anonymousId: t.Optional(t.String()),
        properties: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Event properties" })),
        context: t.Optional(t.Record(t.String(), t.Unknown())),
        integrations: t.Optional(t.Record(t.String(), t.Unknown())),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { event: p.event };
      if (p.userId) body.userId = p.userId;
      else body.anonymousId = p.anonymousId ?? crypto.randomUUID();
      if (p.properties) body.properties = p.properties;
      if (p.context) body.context = p.context;
      if (p.integrations) body.integrations = p.integrations;
      return apiRequest(ctx, "track", body);
    },
  });

  rl.registerAction("track.page", {
    access: "write",
    description: "Track a page view",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Page name" }),
        userId: t.Optional(t.String()),
        anonymousId: t.Optional(t.String()),
        properties: t.Optional(t.Record(t.String(), t.Unknown())),
        context: t.Optional(t.Record(t.String(), t.Unknown())),
        integrations: t.Optional(t.Record(t.String(), t.Unknown())),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { name: p.name };
      if (p.userId) body.userId = p.userId;
      else body.anonymousId = p.anonymousId ?? crypto.randomUUID();
      if (p.properties) body.properties = p.properties;
      if (p.context) body.context = p.context;
      if (p.integrations) body.integrations = p.integrations;
      return apiRequest(ctx, "page", body);
    },
  });

  rl.registerAction("group.add", {
    access: "write",
    description: "Associate a user with a group",
    inputSchema: t.Object(
      {
        groupId: t.String(),
        userId: t.Optional(t.String()),
        anonymousId: t.Optional(t.String()),
        traits: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Group traits" })),
        context: t.Optional(t.Record(t.String(), t.Unknown())),
        integrations: t.Optional(t.Record(t.String(), t.Unknown())),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { groupId: p.groupId };
      if (p.userId) body.userId = p.userId;
      else body.anonymousId = p.anonymousId ?? crypto.randomUUID();
      if (p.traits) body.traits = p.traits;
      if (p.context) body.context = p.context;
      if (p.integrations) body.integrations = p.integrations;
      return apiRequest(ctx, "group", body);
    },
  });
}
