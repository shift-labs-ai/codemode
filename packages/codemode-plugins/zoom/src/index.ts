import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { zoomCredential } from "./credentials.js";
import * as t from "typebox";

async function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, zoomCredential, "zoom", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function zoom(rl: CodemodePluginAPI) {
  rl.setName("zoom");
  rl.setVersion("0.1.0");
  rl.setCredential(zoomCredential);
  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Zoom access token (JWT or OAuth2)",
      env: "ZOOM_ACCESS_TOKEN",
    },
  });

  rl.registerAction("meeting.create", {
    access: "write",
    description: "Create a Zoom meeting",
    inputSchema: t.Object(
      {
        topic: t.String(),
        type: t.Optional(t.Number({ description: "1=Instant, 2=Scheduled, 3=Recurring no fixed, 8=Recurring fixed" })),
        startTime: t.Optional(t.String({ description: "ISO 8601 datetime" })),
        duration: t.Optional(t.Number({ description: "Duration in minutes" })),
        timezone: t.Optional(t.String()),
        password: t.Optional(t.String()),
        agenda: t.Optional(t.String()),
        settings: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Meeting settings object" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { topic: p.topic };
      if (p.type) body.type = p.type;
      if (p.startTime) body.start_time = p.startTime;
      if (p.duration) body.duration = p.duration;
      if (p.timezone) body.timezone = p.timezone;
      if (p.password) body.password = p.password;
      if (p.agenda) body.agenda = p.agenda;
      if (p.settings) body.settings = p.settings;
      return apiRequest(ctx, "POST", "users/me/meetings", body);
    },
  });

  rl.registerAction("meeting.get", {
    access: "read",
    description: "Get a meeting by ID",
    inputSchema: t.Object(
      {
        meetingId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `meetings/${pathSegment((input as Record<string, unknown>).meetingId)}`,
      );
    },
  });

  rl.registerAction("meeting.list", {
    access: "read",
    description: "List meetings for the authenticated user",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        type: t.Optional(t.String({ description: "scheduled, live, upcoming" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.page_size = p.limit;
      if (p.type) qs.type = p.type;
      const data = (await apiRequest(
        ctx,
        "GET",
        "users/me/meetings",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.meetings;
    },
  });

  rl.registerAction("meeting.update", {
    access: "write",
    description: "Update a meeting",
    inputSchema: t.Object(
      {
        meetingId: t.String(),
        topic: t.Optional(t.String()),
        startTime: t.Optional(t.String()),
        duration: t.Optional(t.Number()),
        timezone: t.Optional(t.String()),
        password: t.Optional(t.String()),
        agenda: t.Optional(t.String()),
        settings: t.Optional(t.Record(t.String(), t.Unknown())),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { meetingId, ...fields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (fields.topic) body.topic = fields.topic;
      if (fields.startTime) body.start_time = fields.startTime;
      if (fields.duration) body.duration = fields.duration;
      if (fields.timezone) body.timezone = fields.timezone;
      if (fields.password) body.password = fields.password;
      if (fields.agenda) body.agenda = fields.agenda;
      if (fields.settings) body.settings = fields.settings;
      await apiRequest(
        ctx,
        "PATCH",
        `meetings/${pathSegment(meetingId)}`,
        body,
      );
      return { success: true };
    },
  });

  rl.registerAction("meeting.delete", {
    access: "write",
    description: "Delete a meeting",
    inputSchema: t.Object(
      {
        meetingId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `meetings/${pathSegment((input as Record<string, unknown>).meetingId)}`,
      );
      return { success: true };
    },
  });
}
