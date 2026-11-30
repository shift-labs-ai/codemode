import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { clickupCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  // ClickUp's array parameters use the `key[]` convention.
  const query: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(qs ?? {}))
    query[Array.isArray(v) ? `${k}[]` : k] = v;
  return credentialJson(ctx, clickupCredential, "clickup", {
    target: "api",
    path: endpoint,
    method,
    query,
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

async function paginateAll(
  ctx: ActionContext,
  endpoint: string,
  property: string,
  qs?: Record<string, unknown>,
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let page = 0;
  while (true) {
    const data = (await apiRequest(ctx, "GET", endpoint, undefined, {
      ...qs,
      page,
    })) as Record<string, unknown>;
    const items = (data[property] as unknown[]) ?? [];
    results.push(...items);
    if (limit && results.length >= limit) return results.slice(0, limit);
    if (items.length === 0 || (data.last_page as boolean)) break;
    page++;
  }
  return results;
}

export default function clickup(rl: CodemodePluginAPI) {
  rl.setName("clickup");
  rl.setVersion("0.1.0");
  rl.setCredential(clickupCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "ClickUp API token (personal or OAuth2 access token)",
      env: "CLICKUP_ACCESS_TOKEN",
    },
  });

  // ── Checklist ───────────────────────────────────────

  rl.registerAction("checklist.create", {
    access: "write",
    description: "Create a checklist on a task",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        name: t.String({ description: "Checklist name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, name } = input as { taskId: string; name: string };
      const data = (await apiRequest(
        ctx,
        "POST",
        `task/${pathSegment(taskId)}/checklist`,
        { name },
      )) as Record<string, unknown>;
      return data.checklist;
    },
  });

  rl.registerAction("checklist.update", {
    access: "write",
    description: "Update a checklist",
    inputSchema: t.Object(
      {
        checklistId: t.String({ description: "Checklist ID" }),
        name: t.Optional(t.String({ description: "New name" })),
        position: t.Optional(t.Number({ description: "Position" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { checklistId, ...body } = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "PUT",
        `checklist/${pathSegment(checklistId)}`,
        body,
      )) as Record<string, unknown>;
      return data.checklist;
    },
  });

  rl.registerAction("checklist.delete", {
    access: "write",
    description: "Delete a checklist",
    inputSchema: t.Object(
      {
        checklistId: t.String({ description: "Checklist ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { checklistId } = input as { checklistId: string };
      await apiRequest(ctx, "DELETE", `checklist/${pathSegment(checklistId)}`);
      return { success: true };
    },
  });

  // ── Checklist Item ──────────────────────────────────

  rl.registerAction("checklistItem.create", {
    access: "write",
    description: "Create a checklist item",
    inputSchema: t.Object(
      {
        checklistId: t.String({ description: "Checklist ID" }),
        name: t.String({ description: "Item name" }),
        assignee: t.Optional(t.Number({ description: "Assignee user ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { checklistId, name, assignee } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { name };
      if (assignee) body.assignee = assignee;
      const data = (await apiRequest(
        ctx,
        "POST",
        `checklist/${pathSegment(checklistId)}/checklist_item`,
        body,
      )) as Record<string, unknown>;
      return data.checklist;
    },
  });

  rl.registerAction("checklistItem.update", {
    access: "write",
    description: "Update a checklist item",
    inputSchema: t.Object(
      {
        checklistId: t.String({ description: "Checklist ID" }),
        checklistItemId: t.String({ description: "Checklist item ID" }),
        name: t.Optional(t.String({ description: "Name" })),
        assignee: t.Optional(t.Number({ description: "Assignee" })),
        resolved: t.Optional(t.Boolean({ description: "Resolved" })),
        parent: t.Optional(t.String({ description: "Parent checklist item ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { checklistId, checklistItemId, ...body } = input as Record<
        string,
        unknown
      >;
      const data = (await apiRequest(
        ctx,
        "PUT",
        `checklist/${pathSegment(checklistId)}/checklist_item/${pathSegment(checklistItemId)}`,
        body,
      )) as Record<string, unknown>;
      return data.checklist;
    },
  });

  rl.registerAction("checklistItem.delete", {
    access: "write",
    description: "Delete a checklist item",
    inputSchema: t.Object(
      {
        checklistId: t.String({ description: "Checklist ID" }),
        checklistItemId: t.String({ description: "Checklist item ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { checklistId, checklistItemId } = input as {
        checklistId: string;
        checklistItemId: string;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `checklist/${pathSegment(checklistId)}/checklist_item/${pathSegment(checklistItemId)}`,
      );
      return { success: true };
    },
  });

  // ── Comment ─────────────────────────────────────────

  rl.registerAction("comment.create", {
    access: "write",
    description: "Create a comment on a task, view, or list",
    inputSchema: t.Object(
      {
        commentOn: t.String({ description: "Resource type: task, view, or list" }),
        id: t.String({ description: "Resource ID" }),
        commentText: t.String({ description: "Comment text" }),
        assignee: t.Optional(t.Number({ description: "Assignee user ID" })),
        notifyAll: t.Optional(t.Boolean({ description: "Notify all assignees" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { commentOn, id, commentText, assignee, notifyAll } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { comment_text: commentText };
      if (assignee) body.assignee = assignee;
      if (notifyAll) body.notify_all = notifyAll;
      return apiRequest(
        ctx,
        "POST",
        `${pathSegment(commentOn)}/${pathSegment(id)}/comment`,
        body,
      );
    },
  });

  rl.registerAction("comment.list", {
    access: "read",
    description: "List comments on a task, view, or list",
    inputSchema: t.Object(
      {
        commentsOn: t.String({ description: "Resource type: task, view, or list" }),
        id: t.String({ description: "Resource ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { commentsOn, id, limit } = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "GET",
        `${pathSegment(commentsOn)}/${pathSegment(id)}/comment`,
      )) as Record<string, unknown>;
      const comments = (data.comments as unknown[]) ?? [];
      if (limit) return comments.slice(0, limit as number);
      return comments;
    },
  });

  rl.registerAction("comment.update", {
    access: "write",
    description: "Update a comment",
    inputSchema: t.Object(
      {
        commentId: t.String({ description: "Comment ID" }),
        commentText: t.Optional(t.String({ description: "New text" })),
        assignee: t.Optional(t.Number({ description: "Assignee" })),
        resolved: t.Optional(t.Boolean({ description: "Resolved" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { commentId, commentText, assignee, resolved } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (commentText) body.comment_text = commentText;
      if (assignee) body.assignee = assignee;
      if (resolved !== undefined) body.resolved = resolved;
      await apiRequest(ctx, "PUT", `comment/${pathSegment(commentId)}`, body);
      return { success: true };
    },
  });

  rl.registerAction("comment.delete", {
    access: "write",
    description: "Delete a comment",
    inputSchema: t.Object(
      {
        commentId: t.String({ description: "Comment ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { commentId } = input as { commentId: string };
      await apiRequest(ctx, "DELETE", `comment/${pathSegment(commentId)}`);
      return { success: true };
    },
  });

  // ── Folder ──────────────────────────────────────────

  rl.registerAction("folder.create", {
    access: "write",
    description: "Create a folder in a space",
    inputSchema: t.Object(
      {
        spaceId: t.String({ description: "Space ID" }),
        name: t.String({ description: "Folder name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { spaceId, name } = input as { spaceId: string; name: string };
      return apiRequest(ctx, "POST", `space/${pathSegment(spaceId)}/folder`, {
        name,
      });
    },
  });

  rl.registerAction("folder.get", {
    access: "read",
    description: "Get a folder",
    inputSchema: t.Object(
      {
        folderId: t.String({ description: "Folder ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `folder/${pathSegment((input as { folderId: string }).folderId)}`,
      );
    },
  });

  rl.registerAction("folder.list", {
    access: "read",
    description: "List folders in a space",
    inputSchema: t.Object(
      {
        spaceId: t.String({ description: "Space ID" }),
        archived: t.Optional(t.Boolean({ description: "Include archived" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { spaceId, archived, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (archived) qs.archived = archived;
      const data = (await apiRequest(
        ctx,
        "GET",
        `space/${pathSegment(spaceId)}/folder`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      const folders = (data.folders as unknown[]) ?? [];
      if (limit) return folders.slice(0, limit as number);
      return folders;
    },
  });

  rl.registerAction("folder.update", {
    access: "write",
    description: "Update a folder",
    inputSchema: t.Object(
      {
        folderId: t.String({ description: "Folder ID" }),
        name: t.Optional(t.String({ description: "New name" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { folderId, ...body } = input as Record<string, unknown>;
      return apiRequest(ctx, "PUT", `folder/${pathSegment(folderId)}`, body);
    },
  });

  rl.registerAction("folder.delete", {
    access: "write",
    description: "Delete a folder",
    inputSchema: t.Object(
      {
        folderId: t.String({ description: "Folder ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `folder/${pathSegment((input as { folderId: string }).folderId)}`,
      );
      return { success: true };
    },
  });

  // ── Goal ────────────────────────────────────────────

  rl.registerAction("goal.create", {
    access: "write",
    description: "Create a goal",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        name: t.String({ description: "Goal name" }),
        dueDate: t.Optional(t.String({ description: "Due date (ISO 8601)" })),
        description: t.Optional(t.String({ description: "Description" })),
        color: t.Optional(t.String({ description: "Color hex" })),
        owners: t.Optional(t.Array(t.Unknown(), { description: "Array of owner user IDs" })),
        multipleOwners: t.Optional(t.Boolean({ description: "Allow multiple owners" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        teamId,
        name,
        dueDate,
        description,
        color,
        owners,
        multipleOwners,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { name };
      if (dueDate) body.due_date = new Date(dueDate as string).getTime();
      if (description) body.description = description;
      if (color) body.color = color;
      if (owners) body.owners = owners;
      if (multipleOwners !== undefined) body.multiple_owners = multipleOwners;
      const data = (await apiRequest(
        ctx,
        "POST",
        `team/${pathSegment(teamId)}/goal`,
        body,
      )) as Record<string, unknown>;
      return data.goal;
    },
  });

  rl.registerAction("goal.get", {
    access: "read",
    description: "Get a goal",
    inputSchema: t.Object(
      {
        goalId: t.String({ description: "Goal ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(
        ctx,
        "GET",
        `goal/${pathSegment((input as { goalId: string }).goalId)}`,
      )) as Record<string, unknown>;
      return data.goal;
    },
  });

  rl.registerAction("goal.list", {
    access: "read",
    description: "List goals for a team",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, limit } = input as { teamId: string; limit?: number };
      const data = (await apiRequest(
        ctx,
        "GET",
        `team/${pathSegment(teamId)}/goal`,
      )) as Record<string, unknown>;
      const goals = (data.goals as unknown[]) ?? [];
      if (limit) return goals.slice(0, limit);
      return goals;
    },
  });

  rl.registerAction("goal.update", {
    access: "write",
    description: "Update a goal",
    inputSchema: t.Object(
      {
        goalId: t.String({ description: "Goal ID" }),
        name: t.Optional(t.String({ description: "Name" })),
        dueDate: t.Optional(t.String({ description: "Due date" })),
        description: t.Optional(t.String({ description: "Description" })),
        color: t.Optional(t.String({ description: "Color" })),
        addOwners: t.Optional(t.Array(t.Unknown(), { description: "User IDs to add as owners" })),
        removeOwners: t.Optional(t.Array(t.Unknown(), { description: "User IDs to remove" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalId, dueDate, addOwners, removeOwners, ...rest } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { ...rest };
      if (dueDate) body.due_date = new Date(dueDate as string).getTime();
      if (addOwners) body.add_owners = addOwners;
      if (removeOwners) body.rem_owners = removeOwners;
      const data = (await apiRequest(
        ctx,
        "PUT",
        `goal/${pathSegment(goalId)}`,
        body,
      )) as Record<string, unknown>;
      return data.goal;
    },
  });

  rl.registerAction("goal.delete", {
    access: "write",
    description: "Delete a goal",
    inputSchema: t.Object(
      {
        goalId: t.String({ description: "Goal ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `goal/${pathSegment((input as { goalId: string }).goalId)}`,
      );
      return { success: true };
    },
  });

  // ── Goal Key Result ─────────────────────────────────

  rl.registerAction("goalKeyResult.create", {
    access: "write",
    description: "Create a key result for a goal",
    inputSchema: t.Object(
      {
        goalId: t.String({ description: "Goal ID" }),
        name: t.String({ description: "Key result name" }),
        type: t.String({ description: "Type: number, currency, boolean, percentage, automatic" }),
        unit: t.Optional(t.String({ description: "Unit (for number/currency)" })),
        stepsStart: t.Optional(t.Number({ description: "Start value" })),
        stepsEnd: t.Optional(t.Number({ description: "End value" })),
        taskIds: t.Optional(t.Array(t.Unknown(), { description: "Task IDs (for automatic type)" })),
        listIds: t.Optional(t.Array(t.Unknown(), { description: "List IDs (for automatic type)" })),
        owners: t.Optional(t.Array(t.Unknown(), { description: "Owner user IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { goalId, stepsStart, stepsEnd, taskIds, listIds, ...rest } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { ...rest };
      if (stepsStart !== undefined) body.steps_start = stepsStart;
      if (stepsEnd !== undefined) body.steps_end = stepsEnd;
      if (taskIds) body.task_ids = taskIds;
      if (listIds) body.list_ids = listIds;
      const data = (await apiRequest(
        ctx,
        "POST",
        `goal/${pathSegment(goalId)}/key_result`,
        body,
      )) as Record<string, unknown>;
      return data.key_result;
    },
  });

  rl.registerAction("goalKeyResult.update", {
    access: "write",
    description: "Update a key result",
    inputSchema: t.Object(
      {
        keyResultId: t.String({ description: "Key result ID" }),
        name: t.Optional(t.String({ description: "Name" })),
        note: t.Optional(t.String({ description: "Note" })),
        stepsCurrent: t.Optional(t.Number({ description: "Current steps" })),
        stepsStart: t.Optional(t.Number({ description: "Start steps" })),
        stepsEnd: t.Optional(t.Number({ description: "End steps" })),
        unit: t.Optional(t.String({ description: "Unit" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { keyResultId, stepsCurrent, stepsStart, stepsEnd, ...rest } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { ...rest };
      if (stepsCurrent !== undefined) body.steps_current = stepsCurrent;
      if (stepsStart !== undefined) body.steps_start = stepsStart;
      if (stepsEnd !== undefined) body.steps_end = stepsEnd;
      const data = (await apiRequest(
        ctx,
        "PUT",
        `key_result/${pathSegment(keyResultId)}`,
        body,
      )) as Record<string, unknown>;
      return data.key_result;
    },
  });

  rl.registerAction("goalKeyResult.delete", {
    access: "write",
    description: "Delete a key result",
    inputSchema: t.Object(
      {
        keyResultId: t.String({ description: "Key result ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `key_result/${pathSegment((input as { keyResultId: string }).keyResultId)}`,
      );
      return { success: true };
    },
  });

  // ── Guest ───────────────────────────────────────────

  rl.registerAction("guest.create", {
    access: "write",
    description: "Invite a guest to a workspace",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        email: t.String({ description: "Guest email" }),
        canEditTags: t.Optional(t.Boolean({ description: "Can edit tags" })),
        canSeeTimeSpend: t.Optional(t.Boolean({ description: "Can see time spent" })),
        canSeeTimeEstimated: t.Optional(t.Boolean({ description: "Can see time estimated" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        teamId,
        email,
        canEditTags,
        canSeeTimeSpend,
        canSeeTimeEstimated,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { email };
      if (canEditTags !== undefined) body.can_edit_tags = canEditTags;
      if (canSeeTimeSpend !== undefined)
        body.can_see_time_spend = canSeeTimeSpend;
      if (canSeeTimeEstimated !== undefined)
        body.can_see_time_estimated = canSeeTimeEstimated;
      const data = (await apiRequest(
        ctx,
        "POST",
        `team/${pathSegment(teamId)}/guest`,
        body,
      )) as Record<string, unknown>;
      return data.team;
    },
  });

  rl.registerAction("guest.get", {
    access: "read",
    description: "Get a guest",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        guestId: t.String({ description: "Guest ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, guestId } = input as { teamId: string; guestId: string };
      const data = (await apiRequest(
        ctx,
        "GET",
        `team/${pathSegment(teamId)}/guest/${pathSegment(guestId)}`,
      )) as Record<string, unknown>;
      return data.team;
    },
  });

  rl.registerAction("guest.update", {
    access: "write",
    description: "Update a guest",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        guestId: t.String({ description: "Guest ID" }),
        username: t.Optional(t.String({ description: "Username" })),
        canEditTags: t.Optional(t.Boolean({ description: "Can edit tags" })),
        canSeeTimeSpend: t.Optional(t.Boolean({ description: "Can see time spent" })),
        canSeeTimeEstimated: t.Optional(t.Boolean({ description: "Can see time estimated" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, guestId, ...body } = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "PUT",
        `team/${pathSegment(teamId)}/guest/${pathSegment(guestId)}`,
        body,
      )) as Record<string, unknown>;
      return data.team;
    },
  });

  rl.registerAction("guest.delete", {
    access: "write",
    description: "Remove a guest",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        guestId: t.String({ description: "Guest ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, guestId } = input as { teamId: string; guestId: string };
      await apiRequest(
        ctx,
        "DELETE",
        `team/${pathSegment(teamId)}/guest/${pathSegment(guestId)}`,
      );
      return { success: true };
    },
  });

  // ── Task ────────────────────────────────────────────

  rl.registerAction("task.create", {
    access: "write",
    description: "Create a task in a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        name: t.String({ description: "Task name" }),
        content: t.Optional(t.String({ description: "Task description" })),
        markdownContent: t.Optional(t.String({ description: "Markdown description" })),
        assignees: t.Optional(t.Array(t.Unknown(), { description: "Assignee user IDs" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Tag names" })),
        status: t.Optional(t.String({ description: "Status" })),
        priority: t.Optional(t.Number({ description: "Priority (1=urgent, 2=high, 3=normal, 4=low)" })),
        dueDate: t.Optional(t.String({ description: "Due date (ISO 8601)" })),
        startDate: t.Optional(t.String({ description: "Start date (ISO 8601)" })),
        timeEstimate: t.Optional(t.Number({ description: "Time estimate in minutes" })),
        notifyAll: t.Optional(t.Boolean({ description: "Notify all assignees" })),
        parentId: t.Optional(t.String({ description: "Parent task ID (for subtask)" })),
        customFields: t.Optional(t.Array(t.Unknown(), { description: "Custom fields array [{id, value}]" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        listId,
        dueDate,
        startDate,
        timeEstimate,
        markdownContent,
        parentId,
        customFields,
        ...rest
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { ...rest };
      if (dueDate) body.due_date = new Date(dueDate as string).getTime();
      if (startDate) body.start_date = new Date(startDate as string).getTime();
      if (timeEstimate) body.time_estimate = (timeEstimate as number) * 60000;
      if (markdownContent) {
        body.markdown_content = markdownContent;
        delete body.content;
      }
      if (parentId) body.parent = parentId;
      if (customFields) body.custom_fields = customFields;
      return apiRequest(ctx, "POST", `list/${pathSegment(listId)}/task`, body);
    },
  });

  rl.registerAction("task.get", {
    access: "read",
    description: "Get a task",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        includeSubtasks: t.Optional(t.Boolean({ description: "Include subtasks" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, includeSubtasks } = input as {
        taskId: string;
        includeSubtasks?: boolean;
      };
      const qs: Record<string, unknown> = {};
      if (includeSubtasks) qs.include_subtasks = true;
      return apiRequest(
        ctx,
        "GET",
        `task/${pathSegment(taskId)}`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("task.list", {
    access: "read",
    description: "List tasks in a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        archived: t.Optional(t.Boolean({ description: "Include archived" })),
        subtasks: t.Optional(t.Boolean({ description: "Include subtasks" })),
        includeClosed: t.Optional(t.Boolean({ description: "Include closed" })),
        orderBy: t.Optional(t.String({ description: "Order by field" })),
        statuses: t.Optional(t.Array(t.Unknown(), { description: "Filter by statuses" })),
        assignees: t.Optional(t.Array(t.Unknown(), { description: "Filter by assignee IDs" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Filter by tags" })),
        limit: t.Optional(t.Number({ description: "Max results (omit for all)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, limit, ...filters } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (filters.archived) qs.archived = filters.archived;
      if (filters.subtasks) qs.subtasks = filters.subtasks;
      if (filters.includeClosed) qs.include_closed = filters.includeClosed;
      if (filters.orderBy) qs.order_by = filters.orderBy;
      if (filters.statuses) qs.statuses = filters.statuses;
      if (filters.assignees) qs.assignees = filters.assignees;
      if (filters.tags) qs.tags = filters.tags;
      return paginateAll(
        ctx,
        `list/${pathSegment(listId)}/task`,
        "tasks",
        qs,
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("task.update", {
    access: "write",
    description: "Update a task",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        name: t.Optional(t.String({ description: "Name" })),
        content: t.Optional(t.String({ description: "Description" })),
        status: t.Optional(t.String({ description: "Status" })),
        priority: t.Optional(t.Number({ description: "Priority" })),
        dueDate: t.Optional(t.String({ description: "Due date" })),
        startDate: t.Optional(t.String({ description: "Start date" })),
        timeEstimate: t.Optional(t.Number({ description: "Time estimate (minutes)" })),
        addAssignees: t.Optional(t.Array(t.Unknown(), { description: "User IDs to add" })),
        removeAssignees: t.Optional(t.Array(t.Unknown(), { description: "User IDs to remove" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        taskId,
        dueDate,
        startDate,
        timeEstimate,
        addAssignees,
        removeAssignees,
        ...rest
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { ...rest };
      if (dueDate) body.due_date = new Date(dueDate as string).getTime();
      if (startDate) body.start_date = new Date(startDate as string).getTime();
      if (timeEstimate) body.time_estimate = (timeEstimate as number) * 60000;
      body.assignees = { add: addAssignees ?? [], rem: removeAssignees ?? [] };
      return apiRequest(ctx, "PUT", `task/${pathSegment(taskId)}`, body);
    },
  });

  rl.registerAction("task.delete", {
    access: "write",
    description: "Delete a task",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `task/${pathSegment((input as { taskId: string }).taskId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("task.getMembers", {
    access: "read",
    description: "Get task members",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, limit } = input as { taskId: string; limit?: number };
      const data = (await apiRequest(
        ctx,
        "GET",
        `task/${pathSegment(taskId)}/member`,
      )) as Record<string, unknown>;
      const members = (data.members as unknown[]) ?? [];
      if (limit) return members.slice(0, limit);
      return members;
    },
  });

  rl.registerAction("task.setCustomField", {
    access: "write",
    description: "Set a custom field value on a task",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        fieldId: t.String({ description: "Custom field ID" }),
        value: t.Unknown({ description: "Value (string, number, or JSON)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, fieldId, value } = input as {
        taskId: string;
        fieldId: string;
        value: unknown;
      };
      return apiRequest(
        ctx,
        "POST",
        `task/${pathSegment(taskId)}/field/${pathSegment(fieldId)}`,
        { value },
      );
    },
  });

  // ── Task Tag ────────────────────────────────────────

  rl.registerAction("taskTag.add", {
    access: "write",
    description: "Add a tag to a task",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        tagName: t.String({ description: "Tag name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, tagName } = input as { taskId: string; tagName: string };
      await apiRequest(
        ctx,
        "POST",
        `task/${pathSegment(taskId)}/tag/${pathSegment(tagName)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("taskTag.remove", {
    access: "write",
    description: "Remove a tag from a task",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        tagName: t.String({ description: "Tag name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, tagName } = input as { taskId: string; tagName: string };
      await apiRequest(
        ctx,
        "DELETE",
        `task/${pathSegment(taskId)}/tag/${pathSegment(tagName)}`,
      );
      return { success: true };
    },
  });

  // ── Task List ───────────────────────────────────────

  rl.registerAction("taskList.add", {
    access: "write",
    description: "Add a task to a list",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        listId: t.String({ description: "List ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, listId } = input as { taskId: string; listId: string };
      await apiRequest(
        ctx,
        "POST",
        `list/${pathSegment(listId)}/task/${pathSegment(taskId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("taskList.remove", {
    access: "write",
    description: "Remove a task from a list",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        listId: t.String({ description: "List ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, listId } = input as { taskId: string; listId: string };
      await apiRequest(
        ctx,
        "DELETE",
        `list/${pathSegment(listId)}/task/${pathSegment(taskId)}`,
      );
      return { success: true };
    },
  });

  // ── Task Dependency ─────────────────────────────────

  rl.registerAction("taskDependency.create", {
    access: "write",
    description: "Add a dependency to a task",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        dependsOnTaskId: t.String({ description: "Task this depends on" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, dependsOnTaskId } = input as {
        taskId: string;
        dependsOnTaskId: string;
      };
      await apiRequest(ctx, "POST", `task/${pathSegment(taskId)}/dependency`, {
        depends_on: dependsOnTaskId,
      });
      return { success: true };
    },
  });

  rl.registerAction("taskDependency.delete", {
    access: "write",
    description: "Remove a dependency from a task",
    inputSchema: t.Object(
      {
        taskId: t.String({ description: "Task ID" }),
        dependsOnTaskId: t.String({ description: "Dependent task ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, dependsOnTaskId } = input as {
        taskId: string;
        dependsOnTaskId: string;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `task/${pathSegment(taskId)}/dependency`,
        undefined,
        { depends_on: dependsOnTaskId },
      );
      return { success: true };
    },
  });

  // ── Space Tag ───────────────────────────────────────

  rl.registerAction("spaceTag.create", {
    access: "write",
    description: "Create a tag in a space",
    inputSchema: t.Object(
      {
        spaceId: t.String({ description: "Space ID" }),
        name: t.String({ description: "Tag name" }),
        foregroundColor: t.String({ description: "Text color hex" }),
        backgroundColor: t.String({ description: "Background color hex" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { spaceId, name, foregroundColor, backgroundColor } =
        input as Record<string, string>;
      await apiRequest(ctx, "POST", `space/${pathSegment(spaceId)}/tag`, {
        tag: { name, tag_fg: foregroundColor, tag_bg: backgroundColor },
      });
      return { success: true };
    },
  });

  rl.registerAction("spaceTag.list", {
    access: "read",
    description: "List tags in a space",
    inputSchema: t.Object(
      {
        spaceId: t.String({ description: "Space ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { spaceId, limit } = input as { spaceId: string; limit?: number };
      const data = (await apiRequest(
        ctx,
        "GET",
        `space/${pathSegment(spaceId)}/tag`,
      )) as Record<string, unknown>;
      const tags = (data.tags as unknown[]) ?? [];
      if (limit) return tags.slice(0, limit);
      return tags;
    },
  });

  rl.registerAction("spaceTag.update", {
    access: "write",
    description: "Update a space tag",
    inputSchema: t.Object(
      {
        spaceId: t.String({ description: "Space ID" }),
        tagName: t.String({ description: "Current tag name" }),
        newName: t.String({ description: "New tag name" }),
        foregroundColor: t.String({ description: "Text color hex" }),
        backgroundColor: t.String({ description: "Background color hex" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { spaceId, tagName, newName, foregroundColor, backgroundColor } =
        input as Record<string, string>;
      await apiRequest(
        ctx,
        "PUT",
        `space/${pathSegment(spaceId)}/tag/${pathSegment(tagName)}`,
        {
          tag: {
            name: newName,
            tag_fg: foregroundColor,
            tag_bg: backgroundColor,
          },
        },
      );
      return { success: true };
    },
  });

  rl.registerAction("spaceTag.delete", {
    access: "write",
    description: "Delete a space tag",
    inputSchema: t.Object(
      {
        spaceId: t.String({ description: "Space ID" }),
        tagName: t.String({ description: "Tag name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { spaceId, tagName } = input as {
        spaceId: string;
        tagName: string;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `space/${pathSegment(spaceId)}/tag/${pathSegment(tagName)}`,
      );
      return { success: true };
    },
  });

  // ── List ────────────────────────────────────────────

  rl.registerAction("list.create", {
    access: "write",
    description: "Create a list (in a folder or folderless in a space)",
    inputSchema: t.Object(
      {
        name: t.String({ description: "List name" }),
        spaceId: t.Optional(t.String({ description: "Space ID (for folderless list)" })),
        folderId: t.Optional(t.String({ description: "Folder ID (for list in folder)" })),
        content: t.Optional(t.String({ description: "Description" })),
        dueDate: t.Optional(t.String({ description: "Due date" })),
        priority: t.Optional(t.Number({ description: "Priority" })),
        assignee: t.Optional(t.Number({ description: "Assignee user ID" })),
        status: t.Optional(t.String({ description: "Status" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, spaceId, folderId, dueDate, ...rest } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { name, ...rest };
      if (dueDate) body.due_date = new Date(dueDate as string).getTime();
      const endpoint = folderId
        ? `folder/${pathSegment(folderId)}/list`
        : `space/${pathSegment(spaceId)}/list`;
      return apiRequest(ctx, "POST", endpoint, body);
    },
  });

  rl.registerAction("list.get", {
    access: "read",
    description: "Get a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `list/${pathSegment((input as { listId: string }).listId)}`,
      );
    },
  });

  rl.registerAction("list.list", {
    access: "read",
    description: "List lists in a folder or space",
    inputSchema: t.Object(
      {
        spaceId: t.Optional(t.String({ description: "Space ID (for folderless)" })),
        folderId: t.Optional(t.String({ description: "Folder ID" })),
        archived: t.Optional(t.Boolean({ description: "Include archived" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { spaceId, folderId, archived, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (archived) qs.archived = archived;
      const endpoint = folderId
        ? `folder/${pathSegment(folderId)}/list`
        : `space/${pathSegment(spaceId)}/list`;
      const data = (await apiRequest(
        ctx,
        "GET",
        endpoint,
        undefined,
        qs,
      )) as Record<string, unknown>;
      const lists = (data.lists as unknown[]) ?? [];
      if (limit) return lists.slice(0, limit as number);
      return lists;
    },
  });

  rl.registerAction("list.update", {
    access: "write",
    description: "Update a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        name: t.Optional(t.String({ description: "Name" })),
        content: t.Optional(t.String({ description: "Description" })),
        dueDate: t.Optional(t.String({ description: "Due date" })),
        priority: t.Optional(t.Number({ description: "Priority" })),
        assignee: t.Optional(t.Number({ description: "Assignee" })),
        unsetStatus: t.Optional(t.Boolean({ description: "Unset status" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, dueDate, ...rest } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { ...rest };
      if (dueDate) body.due_date = new Date(dueDate as string).getTime();
      return apiRequest(ctx, "PUT", `list/${pathSegment(listId)}`, body);
    },
  });

  rl.registerAction("list.delete", {
    access: "write",
    description: "Delete a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `list/${pathSegment((input as { listId: string }).listId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("list.getMembers", {
    access: "read",
    description: "Get list members",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, limit } = input as { listId: string; limit?: number };
      const data = (await apiRequest(
        ctx,
        "GET",
        `list/${pathSegment(listId)}/member`,
      )) as Record<string, unknown>;
      const members = (data.members as unknown[]) ?? [];
      if (limit) return members.slice(0, limit);
      return members;
    },
  });

  rl.registerAction("list.getCustomFields", {
    access: "read",
    description: "Get custom fields for a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(
        ctx,
        "GET",
        `list/${pathSegment((input as { listId: string }).listId)}/field`,
      )) as Record<string, unknown>;
      return data.fields;
    },
  });

  // ── Time Entry ──────────────────────────────────────

  rl.registerAction("timeEntry.create", {
    access: "write",
    description: "Create a time entry",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        taskId: t.String({ description: "Task ID" }),
        start: t.String({ description: "Start time (ISO 8601)" }),
        duration: t.Number({ description: "Duration in minutes" }),
        description: t.Optional(t.String({ description: "Description" })),
        billable: t.Optional(t.Boolean({ description: "Billable" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, taskId, start, duration, ...rest } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {
        tid: taskId,
        start: new Date(start as string).getTime(),
        duration: (duration as number) * 60000,
        ...rest,
      };
      const data = (await apiRequest(
        ctx,
        "POST",
        `team/${pathSegment(teamId)}/time_entries`,
        body,
      )) as Record<string, unknown>;
      return data.data;
    },
  });

  rl.registerAction("timeEntry.get", {
    access: "read",
    description: "Get a time entry (or current running timer)",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        timeEntryId: t.Optional(t.String({ description: "Time entry ID (omit for current)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, timeEntryId } = input as {
        teamId: string;
        timeEntryId?: string;
      };
      const endpoint = timeEntryId
        ? `team/${pathSegment(teamId)}/time_entries/${pathSegment(timeEntryId)}`
        : `team/${pathSegment(teamId)}/time_entries/current`;
      const data = (await apiRequest(ctx, "GET", endpoint)) as Record<
        string,
        unknown
      >;
      return data.data;
    },
  });

  rl.registerAction("timeEntry.list", {
    access: "read",
    description: "List time entries for a team",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        startDate: t.Optional(t.String({ description: "Start date filter" })),
        endDate: t.Optional(t.String({ description: "End date filter" })),
        assignee: t.Optional(t.Array(t.Unknown(), { description: "Assignee user IDs" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, startDate, endDate, assignee, limit } = (input ??
        {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (startDate) qs.start_date = new Date(startDate as string).getTime();
      if (endDate) qs.end_date = new Date(endDate as string).getTime();
      if (assignee) qs.assignee = assignee;
      const data = (await apiRequest(
        ctx,
        "GET",
        `team/${pathSegment(teamId)}/time_entries`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      const entries = (data.data as unknown[]) ?? [];
      if (limit) return entries.slice(0, limit as number);
      return entries;
    },
  });

  rl.registerAction("timeEntry.update", {
    access: "write",
    description: "Update a time entry",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        timeEntryId: t.String({ description: "Time entry ID" }),
        start: t.Optional(t.String({ description: "Start time" })),
        duration: t.Optional(t.Number({ description: "Duration in minutes" })),
        description: t.Optional(t.String({ description: "Description" })),
        billable: t.Optional(t.Boolean({ description: "Billable" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, timeEntryId, start, duration, ...rest } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { ...rest };
      if (start) body.start = new Date(start as string).getTime();
      if (duration) body.duration = (duration as number) * 60000;
      const data = (await apiRequest(
        ctx,
        "PUT",
        `team/${pathSegment(teamId)}/time_entries/${pathSegment(timeEntryId)}`,
        body,
      )) as Record<string, unknown>;
      return data.data;
    },
  });

  rl.registerAction("timeEntry.start", {
    access: "write",
    description: "Start a timer on a task",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        taskId: t.String({ description: "Task ID" }),
        description: t.Optional(t.String({ description: "Description" })),
        billable: t.Optional(t.Boolean({ description: "Billable" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, taskId, ...rest } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { tid: taskId, ...rest };
      const data = (await apiRequest(
        ctx,
        "POST",
        `team/${pathSegment(teamId)}/time_entries/start`,
        body,
      )) as Record<string, unknown>;
      return data.data;
    },
  });

  rl.registerAction("timeEntry.stop", {
    access: "write",
    description: "Stop the running timer",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId } = input as { teamId: string };
      const data = (await apiRequest(
        ctx,
        "POST",
        `team/${pathSegment(teamId)}/time_entries/stop`,
      )) as Record<string, unknown>;
      return data.data;
    },
  });

  rl.registerAction("timeEntry.delete", {
    access: "write",
    description: "Delete a time entry",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        timeEntryId: t.String({ description: "Time entry ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, timeEntryId } = input as {
        teamId: string;
        timeEntryId: string;
      };
      const data = (await apiRequest(
        ctx,
        "DELETE",
        `team/${pathSegment(teamId)}/time_entries/${pathSegment(timeEntryId)}`,
      )) as Record<string, unknown>;
      return data.data;
    },
  });

  // ── Time Entry Tag ──────────────────────────────────

  rl.registerAction("timeEntryTag.add", {
    access: "write",
    description: "Add tags to time entries",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        timeEntryIds: t.Array(t.Unknown(), { description: "Array of time entry IDs" }),
        tags: t.Array(t.Unknown(), { description: "Array of {name, tag_bg, tag_fg} objects" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, timeEntryIds, tags } = input as Record<string, unknown>;
      await apiRequest(
        ctx,
        "POST",
        `team/${pathSegment(teamId)}/time_entries/tags`,
        {
          time_entry_ids: timeEntryIds,
          tags,
        },
      );
      return { success: true };
    },
  });

  rl.registerAction("timeEntryTag.list", {
    access: "read",
    description: "List time entry tags for a team",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, limit } = input as { teamId: string; limit?: number };
      const data = (await apiRequest(
        ctx,
        "GET",
        `team/${pathSegment(teamId)}/time_entries/tags`,
      )) as Record<string, unknown>;
      const tags = (data.data as unknown[]) ?? [];
      if (limit) return tags.slice(0, limit);
      return tags;
    },
  });

  rl.registerAction("timeEntryTag.remove", {
    access: "write",
    description: "Remove tags from time entries",
    inputSchema: t.Object(
      {
        teamId: t.String({ description: "Team ID" }),
        timeEntryIds: t.Array(t.Unknown(), { description: "Array of time entry IDs" }),
        tagNames: t.Array(t.Unknown(), { description: "Array of tag names to remove" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, timeEntryIds, tagNames } = input as Record<
        string,
        unknown
      >;
      await apiRequest(
        ctx,
        "DELETE",
        `team/${pathSegment(teamId)}/time_entries/tags`,
        {
          time_entry_ids: timeEntryIds,
          tags: tagNames,
        },
      );
      return { success: true };
    },
  });
}
