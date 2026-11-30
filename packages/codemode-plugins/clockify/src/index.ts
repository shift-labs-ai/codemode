import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { clockifyCredential } from "./credentials.js";
import * as t from "typebox";

async function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, clockifyCredential, "clockify", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? { json: body }
      : {}),
  });
}

async function paginateAll(
  ctx: ActionContext,
  path: string,
  qs?: Record<string, unknown>,
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let page = 1;
  const size = 50;
  while (true) {
    const data = (await apiRequest(ctx, "GET", path, undefined, {
      ...qs,
      page,
      "page-size": size,
    })) as unknown[];
    if (!Array.isArray(data)) break;
    results.push(...data);
    if (limit && results.length >= limit) return results.slice(0, limit);
    if (data.length < size) break;
    page++;
  }
  return results;
}

export default function clockify(rl: CodemodePluginAPI) {
  rl.setName("clockify");
  rl.setVersion("0.1.0");
  rl.setCredential(clockifyCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Clockify API key",
      env: "CLOCKIFY_API_KEY",
    },
  });

  // ── Client ──────────────────────────────────────────

  rl.registerAction("client.create", {
    access: "write",
    description: "Create a client",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        name: t.String({ description: "Client name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, name } = input as {
        workspaceId: string;
        name: string;
      };
      return apiRequest(
        ctx,
        "POST",
        `workspaces/${pathSegment(workspaceId)}/clients`,
        {
          name,
        },
      );
    },
  });

  rl.registerAction("client.get", {
    access: "read",
    description: "Get a client",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        clientId: t.String({ description: "Client ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, clientId } = input as {
        workspaceId: string;
        clientId: string;
      };
      return apiRequest(
        ctx,
        "GET",
        `workspaces/${pathSegment(workspaceId)}/clients/${pathSegment(clientId)}`,
      );
    },
  });

  rl.registerAction("client.list", {
    access: "read",
    description: "List clients in a workspace",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        name: t.Optional(t.String({ description: "Filter by name" })),
        archived: t.Optional(t.Boolean({ description: "Include archived" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, name, archived, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (name) qs.name = name;
      if (archived !== undefined) qs.archived = archived;
      return paginateAll(
        ctx,
        `workspaces/${pathSegment(workspaceId)}/clients`,
        qs,
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("client.update", {
    access: "write",
    description: "Update a client",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        clientId: t.String({ description: "Client ID" }),
        name: t.String({ description: "Client name" }),
        archived: t.Optional(t.Boolean({ description: "Archived" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, clientId, ...body } = input as Record<
        string,
        unknown
      >;
      return apiRequest(
        ctx,
        "PUT",
        `workspaces/${pathSegment(workspaceId)}/clients/${pathSegment(clientId)}`,
        body,
      );
    },
  });

  rl.registerAction("client.delete", {
    access: "write",
    description: "Delete a client",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        clientId: t.String({ description: "Client ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, clientId } = input as {
        workspaceId: string;
        clientId: string;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `workspaces/${pathSegment(workspaceId)}/clients/${pathSegment(clientId)}`,
      );
      return { success: true };
    },
  });

  // ── Project ─────────────────────────────────────────

  rl.registerAction("project.create", {
    access: "write",
    description: "Create a project",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        name: t.String({ description: "Project name" }),
        clientId: t.Optional(t.String({ description: "Client ID" })),
        isPublic: t.Optional(t.Boolean({ description: "Public project" })),
        billable: t.Optional(t.Boolean({ description: "Billable" })),
        color: t.Optional(t.String({ description: "Color hex" })),
        note: t.Optional(t.String({ description: "Note" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, ...body } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `workspaces/${pathSegment(workspaceId)}/projects`,
        body,
      );
    },
  });

  rl.registerAction("project.get", {
    access: "read",
    description: "Get a project",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        projectId: t.String({ description: "Project ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, projectId } = input as {
        workspaceId: string;
        projectId: string;
      };
      return apiRequest(
        ctx,
        "GET",
        `workspaces/${pathSegment(workspaceId)}/projects/${pathSegment(projectId)}`,
      );
    },
  });

  rl.registerAction("project.list", {
    access: "read",
    description: "List projects in a workspace",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        name: t.Optional(t.String({ description: "Filter by name" })),
        archived: t.Optional(t.Boolean({ description: "Include archived" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, name, archived, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (name) qs.name = name;
      if (archived !== undefined) qs.archived = archived;
      return paginateAll(
        ctx,
        `workspaces/${pathSegment(workspaceId)}/projects`,
        qs,
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("project.update", {
    access: "write",
    description: "Update a project",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        projectId: t.String({ description: "Project ID" }),
        name: t.Optional(t.String({ description: "Name" })),
        clientId: t.Optional(t.String({ description: "Client ID" })),
        isPublic: t.Optional(t.Boolean({ description: "Public" })),
        billable: t.Optional(t.Boolean({ description: "Billable" })),
        color: t.Optional(t.String({ description: "Color" })),
        note: t.Optional(t.String({ description: "Note" })),
        archived: t.Optional(t.Boolean({ description: "Archived" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, projectId, ...body } = input as Record<
        string,
        unknown
      >;
      return apiRequest(
        ctx,
        "PUT",
        `workspaces/${pathSegment(workspaceId)}/projects/${pathSegment(projectId)}`,
        body,
      );
    },
  });

  rl.registerAction("project.delete", {
    access: "write",
    description: "Delete a project",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        projectId: t.String({ description: "Project ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, projectId } = input as {
        workspaceId: string;
        projectId: string;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `workspaces/${pathSegment(workspaceId)}/projects/${pathSegment(projectId)}`,
      );
      return { success: true };
    },
  });

  // ── Tag ─────────────────────────────────────────────

  rl.registerAction("tag.create", {
    access: "write",
    description: "Create a tag",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        name: t.String({ description: "Tag name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, name } = input as {
        workspaceId: string;
        name: string;
      };
      return apiRequest(
        ctx,
        "POST",
        `workspaces/${pathSegment(workspaceId)}/tags`,
        {
          name,
        },
      );
    },
  });

  rl.registerAction("tag.list", {
    access: "read",
    description: "List tags in a workspace",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        name: t.Optional(t.String({ description: "Filter by name" })),
        archived: t.Optional(t.Boolean({ description: "Include archived" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, name, archived, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (name) qs.name = name;
      if (archived !== undefined) qs.archived = archived;
      return paginateAll(
        ctx,
        `workspaces/${pathSegment(workspaceId)}/tags`,
        qs,
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("tag.update", {
    access: "write",
    description: "Update a tag",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        tagId: t.String({ description: "Tag ID" }),
        name: t.Optional(t.String({ description: "Name" })),
        archived: t.Optional(t.Boolean({ description: "Archived" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, tagId, ...body } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PUT",
        `workspaces/${pathSegment(workspaceId)}/tags/${pathSegment(tagId)}`,
        body,
      );
    },
  });

  rl.registerAction("tag.delete", {
    access: "write",
    description: "Delete a tag",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        tagId: t.String({ description: "Tag ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, tagId } = input as {
        workspaceId: string;
        tagId: string;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `workspaces/${pathSegment(workspaceId)}/tags/${pathSegment(tagId)}`,
      );
      return { success: true };
    },
  });

  // ── Task ────────────────────────────────────────────

  rl.registerAction("task.create", {
    access: "write",
    description: "Create a task in a project",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        projectId: t.String({ description: "Project ID" }),
        name: t.String({ description: "Task name" }),
        assigneeIds: t.Optional(t.Array(t.Unknown(), { description: "Assignee user IDs" })),
        estimate: t.Optional(t.String({ description: "Estimate (HH:MM format)" })),
        status: t.Optional(t.String({ description: "Status: ACTIVE or DONE" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, projectId, estimate, ...body } = input as Record<
        string,
        unknown
      >;
      if (estimate) {
        const [h, m] = (estimate as string).split(":");
        body.estimate = `PT${h}H${m}M`;
      }
      return apiRequest(
        ctx,
        "POST",
        `workspaces/${pathSegment(workspaceId)}/projects/${pathSegment(projectId)}/tasks`,
        body,
      );
    },
  });

  rl.registerAction("task.get", {
    access: "read",
    description: "Get a task",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        projectId: t.String({ description: "Project ID" }),
        taskId: t.String({ description: "Task ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, projectId, taskId } = input as Record<
        string,
        string
      >;
      return apiRequest(
        ctx,
        "GET",
        `workspaces/${pathSegment(workspaceId)}/projects/${pathSegment(projectId)}/tasks/${pathSegment(taskId)}`,
      );
    },
  });

  rl.registerAction("task.list", {
    access: "read",
    description: "List tasks in a project",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        projectId: t.String({ description: "Project ID" }),
        isActive: t.Optional(t.Boolean({ description: "Filter active tasks" })),
        name: t.Optional(t.String({ description: "Filter by name" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, projectId, isActive, name, limit } = (input ??
        {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (isActive !== undefined) qs["is-active"] = isActive;
      if (name) qs.name = name;
      if (limit) {
        qs["page-size"] = limit;
        return apiRequest(
          ctx,
          "GET",
          `workspaces/${pathSegment(workspaceId)}/projects/${pathSegment(projectId)}/tasks`,
          undefined,
          qs,
        );
      }
      return paginateAll(
        ctx,
        `workspaces/${pathSegment(workspaceId)}/projects/${pathSegment(projectId)}/tasks`,
        qs,
      );
    },
  });

  rl.registerAction("task.update", {
    access: "write",
    description: "Update a task",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        projectId: t.String({ description: "Project ID" }),
        taskId: t.String({ description: "Task ID" }),
        name: t.Optional(t.String({ description: "Name" })),
        assigneeIds: t.Optional(t.Array(t.Unknown(), { description: "Assignee IDs" })),
        estimate: t.Optional(t.String({ description: "Estimate (HH:MM)" })),
        status: t.Optional(t.String({ description: "Status" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, projectId, taskId, estimate, ...body } =
        input as Record<string, unknown>;
      if (estimate) {
        const [h, m] = (estimate as string).split(":");
        body.estimate = `PT${h}H${m}M`;
      }
      return apiRequest(
        ctx,
        "PUT",
        `workspaces/${pathSegment(workspaceId)}/projects/${pathSegment(projectId)}/tasks/${pathSegment(taskId)}`,
        body,
      );
    },
  });

  rl.registerAction("task.delete", {
    access: "write",
    description: "Delete a task",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        projectId: t.String({ description: "Project ID" }),
        taskId: t.String({ description: "Task ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, projectId, taskId } = input as Record<
        string,
        string
      >;
      await apiRequest(
        ctx,
        "DELETE",
        `workspaces/${pathSegment(workspaceId)}/projects/${pathSegment(projectId)}/tasks/${pathSegment(taskId)}`,
      );
      return { success: true };
    },
  });

  // ── Time Entry ──────────────────────────────────────

  rl.registerAction("timeEntry.create", {
    access: "write",
    description: "Create a time entry",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        start: t.String({ description: "Start time (ISO 8601)" }),
        end: t.Optional(t.String({ description: "End time (ISO 8601)" })),
        description: t.Optional(t.String({ description: "Description" })),
        projectId: t.Optional(t.String({ description: "Project ID" })),
        taskId: t.Optional(t.String({ description: "Task ID" })),
        tagIds: t.Optional(t.Array(t.Unknown(), { description: "Tag IDs" })),
        billable: t.Optional(t.Boolean({ description: "Billable" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, ...body } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `workspaces/${pathSegment(workspaceId)}/time-entries`,
        body,
      );
    },
  });

  rl.registerAction("timeEntry.get", {
    access: "read",
    description: "Get a time entry",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        timeEntryId: t.String({ description: "Time entry ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, timeEntryId } = input as {
        workspaceId: string;
        timeEntryId: string;
      };
      return apiRequest(
        ctx,
        "GET",
        `workspaces/${pathSegment(workspaceId)}/time-entries/${pathSegment(timeEntryId)}`,
      );
    },
  });

  rl.registerAction("timeEntry.update", {
    access: "write",
    description: "Update a time entry",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        timeEntryId: t.String({ description: "Time entry ID" }),
        start: t.Optional(t.String({ description: "Start time" })),
        end: t.Optional(t.String({ description: "End time" })),
        description: t.Optional(t.String({ description: "Description" })),
        projectId: t.Optional(t.String({ description: "Project ID" })),
        taskId: t.Optional(t.String({ description: "Task ID" })),
        tagIds: t.Optional(t.Array(t.Unknown(), { description: "Tag IDs" })),
        billable: t.Optional(t.Boolean({ description: "Billable" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, timeEntryId, ...body } = input as Record<
        string,
        unknown
      >;
      // start is required by API — fetch current if not set
      if (!body.start) {
        const current = (await apiRequest(
          ctx,
          "GET",
          `workspaces/${pathSegment(workspaceId)}/time-entries/${pathSegment(timeEntryId)}`,
        )) as Record<string, unknown>;
        const interval = current.timeInterval as Record<string, unknown>;
        body.start = interval.start;
      }
      return apiRequest(
        ctx,
        "PUT",
        `workspaces/${pathSegment(workspaceId)}/time-entries/${pathSegment(timeEntryId)}`,
        body,
      );
    },
  });

  rl.registerAction("timeEntry.delete", {
    access: "write",
    description: "Delete a time entry",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        timeEntryId: t.String({ description: "Time entry ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, timeEntryId } = input as {
        workspaceId: string;
        timeEntryId: string;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `workspaces/${pathSegment(workspaceId)}/time-entries/${pathSegment(timeEntryId)}`,
      );
      return { success: true };
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.list", {
    access: "read",
    description: "List users in a workspace",
    inputSchema: t.Object(
      {
        workspaceId: t.String({ description: "Workspace ID" }),
        email: t.Optional(t.String({ description: "Filter by email" })),
        status: t.Optional(t.String({ description: "Filter by status: ACTIVE, PENDING, DECLINED" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { workspaceId, email, status, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (email) qs.email = email;
      if (status) qs.status = status;
      return paginateAll(
        ctx,
        `workspaces/${pathSegment(workspaceId)}/users`,
        qs,
        limit as number | undefined,
      );
    },
  });

  // ── Workspace ───────────────────────────────────────

  rl.registerAction("workspace.list", {
    access: "read",
    description: "List all workspaces",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await apiRequest(ctx, "GET", "workspaces")) as unknown[];
      if (limit) return data.slice(0, limit);
      return data;
    },
  });
}
