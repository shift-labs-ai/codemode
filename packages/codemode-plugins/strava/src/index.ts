import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { stravaCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, stravaCredential, "strava", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { form: body } : {}),
  });
}

export default function strava(rl: CodemodePluginAPI) {
  rl.setName("strava");
  rl.setVersion("0.1.0");
  rl.setCredential(stravaCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Strava OAuth2 access token",
      env: "STRAVA_ACCESS_TOKEN",
    },
  });

  rl.registerAction("activity.create", {
    access: "write",
    description: "Create an activity",
    inputSchema: t.Object(
      {
        name: t.String(),
        sportType: t.String({ description: "e.g. Run, Ride, Swim, Hike" }),
        startDateLocal: t.String({ description: "ISO 8601 start time" }),
        elapsedTime: t.Number({ description: "Duration in seconds" }),
        description: t.Optional(t.String()),
        distance: t.Optional(t.Number({ description: "Distance in meters" })),
        trainer: t.Optional(t.Boolean()),
        commute: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        name: p.name,
        sport_type: p.sportType,
        start_date_local: new Date(p.startDateLocal as string).toISOString(),
        elapsed_time: p.elapsedTime,
      };
      if (p.description) body.description = p.description;
      if (p.distance) body.distance = p.distance;
      if (p.trainer) body.trainer = 1;
      if (p.commute) body.commute = 1;
      return apiRequest(ctx, "POST", "activities", body);
    },
  });

  rl.registerAction("activity.get", {
    access: "read",
    description: "Get an activity by ID",
    inputSchema: t.Object(
      {
        activityId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `activities/${pathSegment((input as Record<string, unknown>).activityId)}`,
      );
    },
  });

  rl.registerAction("activity.list", {
    access: "read",
    description: "List the authenticated athlete's activities",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs: Record<string, unknown> = {};
      if ((input as Record<string, unknown>)?.limit)
        qs.per_page = (input as Record<string, unknown>).limit;
      return apiRequest(ctx, "GET", "activities", undefined, qs);
    },
  });

  rl.registerAction("activity.update", {
    access: "write",
    description: "Update an activity",
    inputSchema: t.Object(
      {
        activityId: t.String(),
        name: t.Optional(t.String()),
        sportType: t.Optional(t.String()),
        description: t.Optional(t.String()),
        trainer: t.Optional(t.Boolean()),
        commute: t.Optional(t.Boolean()),
        gearId: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { activityId, ...fields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (fields.name) body.name = fields.name;
      if (fields.sportType) body.sport_type = fields.sportType;
      if (fields.description) body.description = fields.description;
      if (fields.trainer !== undefined) body.trainer = fields.trainer;
      if (fields.commute !== undefined) body.commute = fields.commute;
      if (fields.gearId) body.gear_id = fields.gearId;
      return apiRequest(
        ctx,
        "PUT",
        `activities/${pathSegment(activityId)}`,
        body,
      );
    },
  });

  for (const sub of [
    { name: "getLaps", path: "laps", description: "Get laps for an activity" },
    {
      name: "getZones",
      path: "zones",
      description: "Get zones for an activity",
    },
    {
      name: "getKudos",
      path: "kudos",
      description: "Get kudos for an activity",
    },
    {
      name: "getComments",
      path: "comments",
      description: "Get comments for an activity",
    },
  ]) {
    rl.registerAction(`activity.${sub.name}`, {
      access: "read",
      description: sub.description,
      inputSchema: t.Object(
        {
          activityId: t.String(),
          limit: t.Optional(t.Number()),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        const p = input as Record<string, unknown>;
        const data = (await apiRequest(
          ctx,
          "GET",
          `activities/${pathSegment(p.activityId)}/${sub.path}`,
        )) as unknown[];
        if (p.limit) return data.slice(0, p.limit as number);
        return data;
      },
    });
  }

  rl.registerAction("activity.getStreams", {
    access: "read",
    description: "Get activity streams (time-series data)",
    inputSchema: t.Object(
      {
        activityId: t.String(),
        keys: t.String({ description: "Comma-separated stream types: time, distance, latlng, altitude, heartrate, cadence, watts, temp, moving, grade_smooth" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `activities/${pathSegment(p.activityId)}/streams`,
        undefined,
        { keys: p.keys, key_by_type: "true" },
      );
    },
  });
}
