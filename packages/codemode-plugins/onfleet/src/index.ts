import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { onfleetCredential } from "./credentials.js";
import * as t from "typebox";
import type { TSchema } from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: unknown,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, onfleetCredential, "onfleet", {
    target: "api",
    path,
    method,
    query: qs,
    headers: { "User-Agent": "codemode-onfleet" },
    ...(body !== undefined && method !== "GET" ? { json: body } : {}),
  });
}

function registerCrud(
  rl: CodemodePluginAPI,
  resource: string,
  plural: string,
  createSchema: Record<string, TSchema>,
) {
  rl.registerAction(`${resource}.create`, {
    access: "write",
    description: `Create a ${resource}`,
    inputSchema: t.Object(createSchema, { additionalProperties: false }),
    async execute(input, ctx) {
      return apiRequest(ctx, "POST", plural, input);
    },
  });

  rl.registerAction(`${resource}.get`, {
    access: "read",
    description: `Get a ${resource} by ID`,
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `${plural}/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction(`${resource}.list`, {
    access: "read",
    description: `List ${plural}`,
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "GET", plural)) as unknown[];
      const p = (input ?? {}) as Record<string, unknown>;
      return p.limit ? data.slice(0, p.limit as number) : data;
    },
  });

  rl.registerAction(`${resource}.update`, {
    access: "write",
    description: `Update a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(ctx, "PUT", `${plural}/${pathSegment(p.id)}`, p.data);
    },
  });

  rl.registerAction(`${resource}.delete`, {
    access: "write",
    description: `Delete a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `${plural}/${pathSegment((input as Record<string, unknown>).id)}`,
      );
      return { success: true };
    },
  });
}

export default function onfleet(rl: CodemodePluginAPI) {
  rl.setName("onfleet");
  rl.setVersion("0.1.0");
  rl.setCredential(onfleetCredential);
  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Onfleet API key",
      env: "ONFLEET_API_KEY",
    },
  });

  // ── Organization ────────────────────────────────────

  rl.registerAction("organization.get", {
    access: "read",
    description: "Get organization details",
    inputSchema: t.Object({}, { additionalProperties: false }),
    async execute(_input, ctx) {
      return apiRequest(ctx, "GET", "organization");
    },
  });

  // ── Task ────────────────────────────────────────────

  rl.registerAction("task.create", {
    access: "write",
    description: "Create a task",
    inputSchema: t.Object(
      {
        destination: t.Record(t.String(), t.Unknown(), { description: "{ address: { unparsed: string } } or { address: { number, street, city, country } }" }),
        recipients: t.Optional(t.Array(t.Unknown(), { description: "Array of { name, phone }" })),
        completeAfter: t.Optional(t.Number({ description: "Unix ms timestamp" })),
        completeBefore: t.Optional(t.Number({ description: "Unix ms timestamp" })),
        notes: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, "POST", "tasks", input);
    },
  });

  rl.registerAction("task.get", {
    access: "read",
    description: "Get a task by ID",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const id = (input as Record<string, unknown>).id as string;
      const path =
        id.length <= 8
          ? `tasks/shortId/${pathSegment(id)}`
          : `tasks/${pathSegment(id)}`;
      return apiRequest(ctx, "GET", path);
    },
  });

  rl.registerAction("task.list", {
    access: "read",
    description: "List tasks",
    inputSchema: t.Object(
      {
        from: t.Optional(t.Number({ description: "Unix ms start" })),
        to: t.Optional(t.Number()),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.from) qs.from = p.from;
      else qs.from = Date.now() - 604800000;
      if (p.to) qs.to = p.to;
      const data = (await apiRequest(
        ctx,
        "GET",
        "tasks/all",
        undefined,
        qs,
      )) as Record<string, unknown>;
      const tasks = data.tasks as unknown[];
      return p.limit ? tasks.slice(0, p.limit as number) : tasks;
    },
  });

  rl.registerAction("task.update", {
    access: "write",
    description: "Update a task",
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(ctx, "PUT", `tasks/${pathSegment(p.id)}`, p.data);
    },
  });

  rl.registerAction("task.delete", {
    access: "write",
    description: "Delete a task",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `tasks/${pathSegment((input as Record<string, unknown>).id)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("task.complete", {
    access: "write",
    description: "Force-complete a task",
    inputSchema: t.Object(
      {
        id: t.String(),
        success: t.Boolean(),
        notes: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        completionDetails: { success: p.success },
      };
      if (p.notes)
        (body.completionDetails as Record<string, unknown>).notes = p.notes;
      await apiRequest(
        ctx,
        "POST",
        `tasks/${pathSegment(p.id)}/complete`,
        body,
      );
      return { success: true };
    },
  });

  // ── Worker ──────────────────────────────────────────

  registerCrud(rl, "worker", "workers", {
    name: t.String(),
    phone: t.String(),
    teams: t.Array(t.Unknown(), { description: "Array of team IDs" }),
  });

  // ── Admin ───────────────────────────────────────────

  registerCrud(rl, "admin", "admins", {
    name: t.String(),
    email: t.String(),
  });

  // ── Hub ─────────────────────────────────────────────

  rl.registerAction("hub.create", {
    access: "write",
    description: "Create a hub",
    inputSchema: t.Object(
      {
        name: t.String(),
        address: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, "POST", "hubs", input);
    },
  });

  rl.registerAction("hub.list", {
    access: "read",
    description: "List hubs",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "GET", "hubs")) as unknown[];
      const p = (input ?? {}) as Record<string, unknown>;
      return p.limit ? data.slice(0, p.limit as number) : data;
    },
  });

  rl.registerAction("hub.update", {
    access: "write",
    description: "Update a hub",
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(ctx, "PUT", `hubs/${pathSegment(p.id)}`, p.data);
    },
  });

  // ── Team ────────────────────────────────────────────

  registerCrud(rl, "team", "teams", {
    name: t.String(),
    workers: t.Array(t.Unknown(), { description: "Array of worker IDs" }),
    managers: t.Array(t.Unknown(), { description: "Array of admin IDs" }),
  });

  // ── Recipient ───────────────────────────────────────

  rl.registerAction("recipient.create", {
    access: "write",
    description: "Create a recipient",
    inputSchema: t.Object(
      {
        name: t.String(),
        phone: t.String(),
        notes: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, "POST", "recipients", input);
    },
  });

  rl.registerAction("recipient.get", {
    access: "read",
    description: "Get a recipient by ID",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `recipients/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction("recipient.update", {
    access: "write",
    description: "Update a recipient",
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(ctx, "PUT", `recipients/${pathSegment(p.id)}`, p.data);
    },
  });

  // ── Container ────────────────────────────────────────

  rl.registerAction("container.get", {
    access: "read",
    description: "Get a container by type and ID",
    inputSchema: t.Object(
      {
        containerType: t.String({ description: "workers, teams, or organizations" }),
        containerId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `containers/${pathSegment(p.containerType)}/${pathSegment(p.containerId)}`,
      );
    },
  });

  rl.registerAction("container.updateTasks", {
    access: "write",
    description: "Update tasks in a container",
    inputSchema: t.Object(
      {
        containerType: t.String({ description: "workers, teams, or organizations" }),
        containerId: t.String(),
        tasks: t.Array(t.Unknown(), { description: "Array of task IDs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PUT",
        `containers/${pathSegment(p.containerType)}/${pathSegment(p.containerId)}`,
        { tasks: p.tasks },
      );
    },
  });

  rl.registerAction("team.getTimeEstimates", {
    access: "read",
    description: "Get driver time estimates for a team",
    inputSchema: t.Object(
      {
        id: t.String(),
        dropoffLocation: t.Optional(t.String({ description: "lng,lat" })),
        pickupLocation: t.Optional(t.String({ description: "lng,lat" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...qs } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `teams/${pathSegment(id)}/estimate`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("team.autoDispatch", {
    access: "write",
    description: "Auto-dispatch tasks for a team",
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Optional(t.Record(t.String(), t.Unknown())),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `teams/${pathSegment(p.id)}/dispatch`,
        p.data ?? {},
      );
    },
  });

  // ── Destination ─────────────────────────────────────

  rl.registerAction("destination.create", {
    access: "write",
    description: "Create a destination",
    inputSchema: t.Object(
      {
        address: t.Record(t.String(), t.Unknown(), { description: "{ unparsed: string } or { number, street, city, country }" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, "POST", "destinations", input);
    },
  });

  rl.registerAction("destination.get", {
    access: "read",
    description: "Get a destination by ID",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `destinations/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });
}
