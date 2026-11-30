import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { HIGHLEVEL_VERSION, highlevelCredential } from "./credentials.js";
import * as t from "typebox";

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
    inputSchema: t.Object(
      {
        email: t.Optional(t.String()),
        phone: t.Optional(t.String()),
        firstName: t.Optional(t.String()),
        lastName: t.Optional(t.String()),
        name: t.Optional(t.String()),
        address1: t.Optional(t.String()),
        city: t.Optional(t.String()),
        state: t.Optional(t.String()),
        postalCode: t.Optional(t.String()),
        website: t.Optional(t.String()),
        tags: t.Optional(t.Union([t.String(), t.Array(t.Unknown())], { description: "Tag strings, as an array or one comma-separated string" })),
        timezone: t.Optional(t.String()),
        dnd: t.Optional(t.Boolean()),
        source: t.Optional(t.String()),
        customFields: t.Optional(t.Array(t.Unknown(), { description: "Array of {id, field_value}" })),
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
          .map((tag: string) => tag.trim());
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
    inputSchema: t.Object(
      {
        id: t.String(),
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
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        query: t.Optional(t.String({ description: "Search by name, phone, email, tags, company" })),
        sortBy: t.Optional(t.String({ description: "date_added or date_updated" })),
        order: t.Optional(t.String({ description: "asc or desc" })),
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
    inputSchema: t.Object(
      {
        id: t.String(),
        email: t.Optional(t.String()),
        phone: t.Optional(t.String()),
        firstName: t.Optional(t.String()),
        lastName: t.Optional(t.String()),
        name: t.Optional(t.String()),
        address1: t.Optional(t.String()),
        city: t.Optional(t.String()),
        state: t.Optional(t.String()),
        postalCode: t.Optional(t.String()),
        website: t.Optional(t.String()),
        tags: t.Optional(t.Union([t.String(), t.Array(t.Unknown())])),
        timezone: t.Optional(t.String()),
        customFields: t.Optional(t.Array(t.Unknown())),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...body } = input as Record<string, unknown>;
      if (typeof body.tags === "string")
        body.tags = (body.tags as string)
          .split(",")
          .map((tag: string) => tag.trim());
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
    inputSchema: t.Object(
      {
        id: t.String(),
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
    inputSchema: t.Object(
      {
        contactId: t.String(),
        name: t.String(),
        status: t.String({ description: "open, won, lost, or abandoned" }),
        pipelineId: t.String(),
        stageId: t.Optional(t.String({ description: "Pipeline stage ID" })),
        monetaryValue: t.Optional(t.Number()),
        assignedTo: t.Optional(t.String()),
        companyName: t.Optional(t.String()),
        tags: t.Optional(t.Union([t.String(), t.Array(t.Unknown())])),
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
          .map((tag: string) => tag.trim());
      return api(ctx, "POST", "opportunities/", body);
    },
  });

  rl.registerAction("opportunity.get", {
    access: "read",
    description: "Get an opportunity",
    inputSchema: t.Object(
      {
        id: t.String(),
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
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        pipelineId: t.Optional(t.String()),
        stageId: t.Optional(t.String()),
        status: t.Optional(t.String()),
        assignedTo: t.Optional(t.String()),
        query: t.Optional(t.String()),
        startDate: t.Optional(t.String()),
        endDate: t.Optional(t.String()),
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
    inputSchema: t.Object(
      {
        id: t.String(),
        name: t.Optional(t.String()),
        status: t.Optional(t.String()),
        pipelineId: t.Optional(t.String()),
        stageId: t.Optional(t.String()),
        monetaryValue: t.Optional(t.Number()),
        assignedTo: t.Optional(t.String()),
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
    inputSchema: t.Object(
      {
        id: t.String(),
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
    inputSchema: t.Object(
      {
        contactId: t.String(),
        title: t.String(),
        dueDate: t.String({ description: "ISO datetime" }),
        completed: t.Optional(t.Boolean()),
        body: t.Optional(t.String()),
        assignedTo: t.Optional(t.String()),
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
    inputSchema: t.Object(
      {
        contactId: t.String(),
        taskId: t.String(),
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
    inputSchema: t.Object(
      {
        contactId: t.String(),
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
    inputSchema: t.Object(
      {
        contactId: t.String(),
        taskId: t.String(),
        title: t.Optional(t.String()),
        dueDate: t.Optional(t.String()),
        completed: t.Optional(t.Boolean()),
        body: t.Optional(t.String()),
        assignedTo: t.Optional(t.String()),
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
    inputSchema: t.Object(
      {
        contactId: t.String(),
        taskId: t.String(),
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
    inputSchema: t.Object(
      {
        calendarId: t.String(),
        locationId: t.String(),
        contactId: t.String(),
        startTime: t.String({ description: "ISO datetime with timezone offset" }),
        endTime: t.Optional(t.String()),
        title: t.Optional(t.String()),
        appointmentStatus: t.Optional(t.String({ description: "new, confirmed, cancelled, showed, noshow, invalid" })),
        assignedUserId: t.Optional(t.String()),
        address: t.Optional(t.String()),
        toNotify: t.Optional(t.Boolean()),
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
    inputSchema: t.Object(
      {
        calendarId: t.String(),
        startDate: t.Number({ description: "Start date as epoch ms" }),
        endDate: t.Number({ description: "End date as epoch ms" }),
        timezone: t.Optional(t.String()),
        userId: t.Optional(t.String()),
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
