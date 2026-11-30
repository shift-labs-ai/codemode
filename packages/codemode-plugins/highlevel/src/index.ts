import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { HIGHLEVEL_VERSION, highlevelCredential } from "./credentials.js";
import * as tb from "typebox";

function locationOf(ctx: ActionContext): string {
  return ctx.connection.config.locationId as string;
}

function api(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, highlevelCredential, "highlevel", {
    target: "api",
    path,
    method,
    query: qs,
    headers: { Version: HIGHLEVEL_VERSION },
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function highlevel(rl: CodemodePluginAPI) {
  rl.setName("highlevel");
  rl.setVersion("0.1.0");
  rl.setCredential(highlevelCredential);
  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "OAuth2 access token",
      env: "HIGHLEVEL_ACCESS_TOKEN",
    },
    locationId: {
      type: "string",
      required: true,
      description: "Location ID",
      env: "HIGHLEVEL_LOCATION_ID",
    },
  });

  // ── Contact ─────────────────────────────────────────

  rl.registerAction("contact.upsert", {
    access: "write",
    description: "Create or update a contact (upsert by email/phone)",
    inputSchema: tb.Object(
      {
        email: tb.Optional(tb.String()),
        phone: tb.Optional(tb.String()),
        firstName: tb.Optional(tb.String()),
        lastName: tb.Optional(tb.String()),
        name: tb.Optional(tb.String()),
        address1: tb.Optional(tb.String()),
        city: tb.Optional(tb.String()),
        state: tb.Optional(tb.String()),
        postalCode: tb.Optional(tb.String()),
        website: tb.Optional(tb.String()),
        tags: tb.Optional(tb.Union([tb.String(), tb.Array(tb.Unknown())], { description: "Array of tag strings" })),
        timezone: tb.Optional(tb.String()),
        dnd: tb.Optional(tb.Boolean()),
        source: tb.Optional(tb.String()),
        customFields: tb.Optional(tb.Array(tb.Unknown(), { description: "Array of {id, field_value}" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const locationId = locationOf(ctx);
      const body: Record<string, unknown> = {
        ...(input as Record<string, unknown>),
        locationId,
      };
      if (typeof body.tags === "string")
        body.tags = (body.tags as string)
          .split(",")
          .map((t: string) => t.trim());
      const res = (await api(ctx, "POST", "contacts/upsert/", body)) as Record<
        string,
        unknown
      >;
      return res.contact ?? res;
    },
  });

  rl.registerAction("contact.get", {
    access: "read",
    description: "Get a contact by ID",
    inputSchema: tb.Object(
      {
        id: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const res = (await api(
        ctx,
        "GET",
        `contacts/${pathSegment((input as Record<string, unknown>).id)}/`,
      )) as Record<string, unknown>;
      return res.contact ?? res;
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List contacts",
    inputSchema: tb.Object(
      {
        limit: tb.Optional(tb.Number()),
        query: tb.Optional(tb.String({ description: "Search by name, phone, email, tags, company" })),
        sortBy: tb.Optional(tb.String({ description: "date_added or date_updated" })),
        order: tb.Optional(tb.String({ description: "asc or desc" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const locationId = locationOf(ctx);
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { locationId };
      if (p.limit) qs.limit = p.limit;
      if (p.query) qs.query = p.query;
      if (p.sortBy) qs.sortBy = p.sortBy;
      if (p.order) qs.order = p.order;
      const res = (await api(ctx, "GET", "contacts/", undefined, qs)) as Record<
        string,
        unknown
      >;
      return res.contacts ?? res;
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact",
    inputSchema: tb.Object(
      {
        id: tb.String(),
        email: tb.Optional(tb.String()),
        phone: tb.Optional(tb.String()),
        firstName: tb.Optional(tb.String()),
        lastName: tb.Optional(tb.String()),
        name: tb.Optional(tb.String()),
        address1: tb.Optional(tb.String()),
        city: tb.Optional(tb.String()),
        state: tb.Optional(tb.String()),
        postalCode: tb.Optional(tb.String()),
        website: tb.Optional(tb.String()),
        tags: tb.Optional(tb.Union([tb.String(), tb.Array(tb.Unknown())])),
        timezone: tb.Optional(tb.String()),
        customFields: tb.Optional(tb.Array(tb.Unknown())),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...body } = input as Record<string, unknown>;
      if (typeof body.tags === "string")
        body.tags = (body.tags as string)
          .split(",")
          .map((t: string) => t.trim());
      const res = (await api(
        ctx,
        "PUT",
        `contacts/${pathSegment(id)}/`,
        body,
      )) as Record<string, unknown>;
      return res.contact ?? res;
    },
  });

  rl.registerAction("contact.delete", {
    access: "write",
    description: "Delete a contact",
    inputSchema: tb.Object(
      {
        id: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "DELETE",
        `contacts/${pathSegment((input as Record<string, unknown>).id)}/`,
      );
      return { success: true };
    },
  });

  // ── Opportunity ─────────────────────────────────────

  rl.registerAction("opportunity.create", {
    access: "write",
    description: "Create an opportunity",
    inputSchema: tb.Object(
      {
        contactId: tb.String(),
        name: tb.String(),
        status: tb.String({ description: "open, won, lost, or abandoned" }),
        pipelineId: tb.String(),
        stageId: tb.Optional(tb.String({ description: "Pipeline stage ID" })),
        monetaryValue: tb.Optional(tb.Number()),
        assignedTo: tb.Optional(tb.String()),
        companyName: tb.Optional(tb.String()),
        tags: tb.Optional(tb.Union([tb.String(), tb.Array(tb.Unknown())])),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const locationId = locationOf(ctx);
      const body: Record<string, unknown> = {
        ...(input as Record<string, unknown>),
        locationId,
      };
      if (body.stageId) {
        body.pipelineStageId = body.stageId;
        delete body.stageId;
      }
      if (typeof body.tags === "string")
        body.tags = (body.tags as string)
          .split(",")
          .map((t: string) => t.trim());
      return api(ctx, "POST", "opportunities/", body);
    },
  });

  rl.registerAction("opportunity.get", {
    access: "read",
    description: "Get an opportunity",
    inputSchema: tb.Object(
      {
        id: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "GET",
        `opportunities/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction("opportunity.list", {
    access: "read",
    description: "List opportunities",
    inputSchema: tb.Object(
      {
        limit: tb.Optional(tb.Number()),
        pipelineId: tb.Optional(tb.String()),
        stageId: tb.Optional(tb.String()),
        status: tb.Optional(tb.String()),
        assignedTo: tb.Optional(tb.String()),
        query: tb.Optional(tb.String()),
        startDate: tb.Optional(tb.String()),
        endDate: tb.Optional(tb.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const locationId = locationOf(ctx);
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { location_id: locationId };
      if (p.limit) qs.limit = p.limit;
      if (p.pipelineId) qs.pipeline_id = p.pipelineId;
      if (p.stageId) qs.pipeline_stage_id = p.stageId;
      if (p.status) qs.status = p.status;
      if (p.assignedTo) qs.assigned_to = p.assignedTo;
      if (p.query) qs.q = p.query;
      if (p.startDate) qs.startDate = new Date(p.startDate as string).getTime();
      if (p.endDate) qs.endDate = new Date(p.endDate as string).getTime();
      const res = (await api(
        ctx,
        "GET",
        "opportunities/search",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return res.opportunities ?? res;
    },
  });

  rl.registerAction("opportunity.update", {
    access: "write",
    description: "Update an opportunity",
    inputSchema: tb.Object(
      {
        id: tb.String(),
        name: tb.Optional(tb.String()),
        status: tb.Optional(tb.String()),
        pipelineId: tb.Optional(tb.String()),
        stageId: tb.Optional(tb.String()),
        monetaryValue: tb.Optional(tb.Number()),
        assignedTo: tb.Optional(tb.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...body } = input as Record<string, unknown>;
      if (body.stageId) {
        body.pipelineStageId = body.stageId;
        delete body.stageId;
      }
      return api(ctx, "PUT", `opportunities/${pathSegment(id)}`, body);
    },
  });

  rl.registerAction("opportunity.delete", {
    access: "write",
    description: "Delete an opportunity",
    inputSchema: tb.Object(
      {
        id: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "DELETE",
        `opportunities/${pathSegment((input as Record<string, unknown>).id)}`,
      );
      return { success: true };
    },
  });

  // ── Task (scoped to contact) ────────────────────────

  rl.registerAction("task.create", {
    access: "write",
    description: "Create a task for a contact",
    inputSchema: tb.Object(
      {
        contactId: tb.String(),
        title: tb.String(),
        dueDate: tb.String({ description: "ISO datetime" }),
        completed: tb.Optional(tb.Boolean()),
        body: tb.Optional(tb.String()),
        assignedTo: tb.Optional(tb.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, ...body } = input as Record<string, unknown>;
      return api(
        ctx,
        "POST",
        `contacts/${pathSegment(contactId)}/tasks/`,
        body,
      );
    },
  });

  rl.registerAction("task.get", {
    access: "read",
    description: "Get a task",
    inputSchema: tb.Object(
      {
        contactId: tb.String(),
        taskId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "GET",
        `contacts/${pathSegment(p.contactId)}/tasks/${pathSegment(p.taskId)}/`,
      );
    },
  });

  rl.registerAction("task.list", {
    access: "read",
    description: "List tasks for a contact",
    inputSchema: tb.Object(
      {
        contactId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const res = (await api(
        ctx,
        "GET",
        `contacts/${pathSegment((input as Record<string, unknown>).contactId)}/tasks/`,
      )) as Record<string, unknown>;
      return res.tasks ?? res;
    },
  });

  rl.registerAction("task.update", {
    access: "write",
    description: "Update a task",
    inputSchema: tb.Object(
      {
        contactId: tb.String(),
        taskId: tb.String(),
        title: tb.Optional(tb.String()),
        dueDate: tb.Optional(tb.String()),
        completed: tb.Optional(tb.Boolean()),
        body: tb.Optional(tb.String()),
        assignedTo: tb.Optional(tb.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, taskId, ...body } = input as Record<string, unknown>;
      return api(
        ctx,
        "PUT",
        `contacts/${pathSegment(contactId)}/tasks/${pathSegment(taskId)}/`,
        body,
      );
    },
  });

  rl.registerAction("task.delete", {
    access: "write",
    description: "Delete a task",
    inputSchema: tb.Object(
      {
        contactId: tb.String(),
        taskId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      await api(
        ctx,
        "DELETE",
        `contacts/${pathSegment(p.contactId)}/tasks/${pathSegment(p.taskId)}/`,
      );
      return { success: true };
    },
  });

  // ── Calendar ────────────────────────────────────────

  rl.registerAction("calendar.bookAppointment", {
    access: "write",
    description: "Book a calendar appointment",
    inputSchema: tb.Object(
      {
        calendarId: tb.String(),
        locationId: tb.String(),
        contactId: tb.String(),
        startTime: tb.String({ description: "ISO datetime with timezone offset" }),
        endTime: tb.Optional(tb.String()),
        title: tb.Optional(tb.String()),
        appointmentStatus: tb.Optional(tb.String({ description: "new, confirmed, cancelled, showed, noshow, invalid" })),
        assignedUserId: tb.Optional(tb.String()),
        address: tb.Optional(tb.String()),
        toNotify: tb.Optional(tb.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        "calendars/events/appointments",
        input as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("calendar.getFreeSlots", {
    access: "read",
    description: "Get free slots for a calendar",
    inputSchema: tb.Object(
      {
        calendarId: tb.String(),
        startDate: tb.Number({ description: "Start date as epoch ms" }),
        endDate: tb.Number({ description: "End date as epoch ms" }),
        timezone: tb.Optional(tb.String()),
        userId: tb.Optional(tb.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {
        startDate: p.startDate,
        endDate: p.endDate,
      };
      if (p.timezone) qs.timezone = p.timezone;
      if (p.userId) qs.userId = p.userId;
      return api(
        ctx,
        "GET",
        `calendars/${pathSegment(p.calendarId)}/free-slots`,
        undefined,
        qs,
      );
    },
  });
}
