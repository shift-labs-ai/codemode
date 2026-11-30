import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { beeminderCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, beeminderCredential, "beeminder", {
    target: "api",
    path,
    method,
    query,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

async function paginateAll(
  ctx: ActionContext,
  path: string,
  query?: Record<string, unknown>,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let page = 1;
  while (true) {
    const data = (await apiRequest(ctx, "GET", path, undefined, {
      ...query,
      page,
    })) as unknown[];
    if (!Array.isArray(data) || data.length === 0) break;
    results.push(...data);
    page++;
  }
  return results;
}

export default function beeminder(rl: CodemodePluginAPI) {
  rl.setName("beeminder");
  rl.setVersion("0.1.0");
  rl.setCredential(beeminderCredential);

  rl.setConnectionSchema({
    apiToken: {
      type: "string",
      required: true,
      description: "Beeminder API token",
      env: "BEEMINDER_API_TOKEN",
    },
  });

  // ── Datapoint ───────────────────────────────────────

  rl.registerAction("datapoint.create", {
    access: "write",
    description: "Create a datapoint for a goal",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
        value: t.Number({ description: "Datapoint value" }),
        timestamp: t.Optional(t.Number({ description: "Unix timestamp (default: now)" })),
        comment: t.Optional(t.String({ description: "Comment" })),
        requestid: t.Optional(t.String({ description: "Unique ID to prevent duplicates" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName, ...body } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `users/me/goals/${pathSegment(goalName)}/datapoints.json`,
        body,
      );
    },
  });

  rl.registerAction("datapoint.createAll", {
    access: "write",
    description: "Create multiple datapoints at once",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
        datapoints: t.Array(t.Unknown(), { description: "Array of {value, timestamp?, comment?, requestid?}" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName, datapoints } = input as {
        goalName: string;
        datapoints: unknown[];
      };
      return apiRequest(
        ctx,
        "POST",
        `users/me/goals/${pathSegment(goalName)}/datapoints/create_all.json`,
        { datapoints },
      );
    },
  });

  rl.registerAction("datapoint.get", {
    access: "read",
    description: "Get a single datapoint",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
        datapointId: t.String({ description: "Datapoint ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName, datapointId } = input as {
        goalName: string;
        datapointId: string;
      };
      return apiRequest(
        ctx,
        "GET",
        `users/me/goals/${pathSegment(goalName)}/datapoints/${pathSegment(datapointId)}.json`,
      );
    },
  });

  rl.registerAction("datapoint.list", {
    access: "read",
    description: "List datapoints for a goal",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
        sort: t.Optional(t.String({ description: "Sort attribute (default: id)" })),
        limit: t.Optional(t.Number({ description: "Max results (omit for all)" })),
        page: t.Optional(t.Number({ description: "Page number (1-indexed)" })),
        per: t.Optional(t.Number({ description: "Results per page" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName, sort, limit, page, per } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (sort) qs.sort = sort;

      if (limit) {
        qs.count = limit;
        if (page) qs.page = page;
        if (per) qs.per = per;
        return apiRequest(
          ctx,
          "GET",
          `users/me/goals/${pathSegment(goalName)}/datapoints.json`,
          undefined,
          qs,
        );
      }
      return paginateAll(
        ctx,
        `users/me/goals/${pathSegment(goalName)}/datapoints.json`,
        qs,
      );
    },
  });

  rl.registerAction("datapoint.update", {
    access: "write",
    description: "Update a datapoint",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
        datapointId: t.String({ description: "Datapoint ID" }),
        value: t.Optional(t.Number({ description: "New value" })),
        comment: t.Optional(t.String({ description: "New comment" })),
        timestamp: t.Optional(t.Number({ description: "New unix timestamp" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName, datapointId, ...body } = input as Record<
        string,
        unknown
      >;
      return apiRequest(
        ctx,
        "PUT",
        `users/me/goals/${pathSegment(goalName)}/datapoints/${pathSegment(datapointId)}.json`,
        body,
      );
    },
  });

  rl.registerAction("datapoint.delete", {
    access: "write",
    description: "Delete a datapoint",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
        datapointId: t.String({ description: "Datapoint ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName, datapointId } = input as {
        goalName: string;
        datapointId: string;
      };
      return apiRequest(
        ctx,
        "DELETE",
        `users/me/goals/${pathSegment(goalName)}/datapoints/${pathSegment(datapointId)}.json`,
      );
    },
  });

  // ── Charge ──────────────────────────────────────────

  rl.registerAction("charge.create", {
    access: "write",
    description: "Create a charge (pay money to Beeminder)",
    inputSchema: t.Object(
      {
        amount: t.Number({ description: "Amount in USD" }),
        note: t.Optional(t.String({ description: "Charge explanation" })),
        dryrun: t.Optional(t.Boolean({ description: "Test without actually charging" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { amount, note, dryrun } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { user_id: "me", amount };
      if (note) body.note = note;
      if (dryrun) body.dryrun = dryrun;
      return apiRequest(ctx, "POST", "charges.json", body);
    },
  });

  // ── Goal ────────────────────────────────────────────

  rl.registerAction("goal.create", {
    access: "write",
    description: "Create a new goal",
    inputSchema: t.Object(
      {
        slug: t.String({ description: "Goal slug (unique identifier)" }),
        title: t.String({ description: "Human-readable title" }),
        goal_type: t.String({ description: "Goal type: hustler, biker, fatloser, gainer, inboxer, drinker, custom" }),
        gunits: t.String({ description: "Units (e.g. hours, pages, pounds)" }),
        goaldate: t.Optional(t.Number({ description: "Target date (unix timestamp)" })),
        goalval: t.Optional(t.Number({ description: "Target value" })),
        rate: t.Optional(t.Number({ description: "Rate (units per day)" })),
        initval: t.Optional(t.Number({ description: "Initial value (default: 0)" })),
        secret: t.Optional(t.Boolean({ description: "Secret goal" })),
        datapublic: t.Optional(t.Boolean({ description: "Public data" })),
        datasource: t.Optional(t.String({ description: "Data source: api, ifttt, zapier, manual" })),
        dryrun: t.Optional(t.Boolean({ description: "Test without creating" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of tag strings" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "POST",
        "users/me/goals.json",
        input as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("goal.get", {
    access: "read",
    description: "Get a specific goal",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
        datapoints: t.Optional(t.Boolean({ description: "Include datapoints" })),
        emaciated: t.Optional(t.Boolean({ description: "Strip road/roadall/fullroad attributes" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName, ...qs } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `users/me/goals/${pathSegment(goalName)}.json`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("goal.list", {
    access: "read",
    description: "List all goals",
    inputSchema: t.Object(
      {
        emaciated: t.Optional(t.Boolean({ description: "Strip road attributes" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs = (input ?? {}) as Record<string, unknown>;
      return apiRequest(ctx, "GET", "users/me/goals.json", undefined, qs);
    },
  });

  rl.registerAction("goal.listArchived", {
    access: "read",
    description: "List archived goals",
    inputSchema: t.Object(
      {
        emaciated: t.Optional(t.Boolean({ description: "Strip road attributes" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs = (input ?? {}) as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        "users/me/goals/archived.json",
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("goal.update", {
    access: "write",
    description: "Update a goal",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
        title: t.Optional(t.String({ description: "New title" })),
        yaxis: t.Optional(t.String({ description: "Y-axis label" })),
        tmin: t.Optional(t.String({ description: "Min date (yyyy-mm-dd)" })),
        tmax: t.Optional(t.String({ description: "Max date (yyyy-mm-dd)" })),
        secret: t.Optional(t.Boolean({ description: "Secret goal" })),
        datapublic: t.Optional(t.Boolean({ description: "Public data" })),
        roadall: t.Optional(t.Array(t.Unknown(), { description: "Road matrix [[date, value, rate], ...]" })),
        datasource: t.Optional(t.String({ description: "Data source" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of tag strings" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName, ...body } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PUT",
        `users/me/goals/${pathSegment(goalName)}.json`,
        body,
      );
    },
  });

  rl.registerAction("goal.refresh", {
    access: "write",
    description: "Refresh a goal's graph",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName } = input as { goalName: string };
      return apiRequest(
        ctx,
        "GET",
        `users/me/goals/${pathSegment(goalName)}/refresh_graph.json`,
      );
    },
  });

  rl.registerAction("goal.shortCircuit", {
    access: "write",
    description: "Short-circuit a goal's pledge",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName } = input as { goalName: string };
      return apiRequest(
        ctx,
        "POST",
        `users/me/goals/${pathSegment(goalName)}/shortcircuit.json`,
      );
    },
  });

  rl.registerAction("goal.stepDown", {
    access: "write",
    description: "Step down a goal's pledge",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName } = input as { goalName: string };
      return apiRequest(
        ctx,
        "POST",
        `users/me/goals/${pathSegment(goalName)}/stepdown.json`,
      );
    },
  });

  rl.registerAction("goal.cancelStepDown", {
    access: "write",
    description: "Cancel a step-down on a goal's pledge",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName } = input as { goalName: string };
      return apiRequest(
        ctx,
        "POST",
        `users/me/goals/${pathSegment(goalName)}/cancel_stepdown.json`,
      );
    },
  });

  rl.registerAction("goal.uncle", {
    access: "write",
    description: "Derail a goal and charge the pledge amount",
    inputSchema: t.Object(
      {
        goalName: t.String({ description: "Goal slug" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalName } = input as { goalName: string };
      return apiRequest(
        ctx,
        "POST",
        `users/me/goals/${pathSegment(goalName)}/uncleme.json`,
      );
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.get", {
    access: "read",
    description: "Get current user information",
    inputSchema: t.Object(
      {
        associations: t.Optional(t.Boolean({ description: "Include associations" })),
        diff_since: t.Optional(t.Number({ description: "Unix timestamp — only return goals/datapoints changed since" })),
        skinny: t.Optional(t.Boolean({ description: "Minimal user data" })),
        emaciated: t.Optional(t.Boolean({ description: "Strip road attributes from goals" })),
        datapoints_count: t.Optional(t.Number({ description: "Number of datapoints to include" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs = (input ?? {}) as Record<string, unknown>;
      return apiRequest(ctx, "GET", "users/me.json", undefined, qs);
    },
  });
}
