import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { jiraCredential } from "./credentials.js";
import * as t from "typebox";

function jr(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, jiraCredential, "jira", {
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

export default function jira(rl: CodemodePluginAPI) {
  rl.setName("jira");
  rl.setVersion("0.1.0");
  rl.setCredential(jiraCredential);

  rl.setConnectionSchema({
    domain: {
      type: "string",
      required: true,
      description: "Jira domain (e.g. https://mycompany.atlassian.net)",
      env: "JIRA_DOMAIN",
    },
    email: {
      type: "string",
      required: true,
      description: "Jira account email",
      env: "JIRA_EMAIL",
    },
    apiToken: {
      type: "string",
      required: true,
      description: "Jira API token",
      env: "JIRA_API_TOKEN",
    },
  });

  // ── Issue ───────────────────────────────────────────

  rl.registerAction("issue.create", {
    access: "write",
    description: "Create an issue",
    inputSchema: t.Object(
      {
        projectKey: t.String({ description: "Project key (e.g. PROJ)" }),
        issueType: t.String({ description: "Issue type (Bug, Task, Story, Epic...)" }),
        summary: t.String({ description: "Issue summary" }),
        description: t.Optional(t.String({ description: "Description" })),
        assigneeId: t.Optional(t.String({ description: "Assignee account ID" })),
        priority: t.Optional(t.String({ description: "Priority name (Highest, High, Medium, Low, Lowest)" })),
        labels: t.Optional(t.Array(t.Unknown(), { description: "Labels" })),
        parentKey: t.Optional(t.String({ description: "Parent issue key (for subtasks)" })),
        customFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom fields" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        projectKey,
        issueType,
        summary,
        description: desc,
        assigneeId,
        priority,
        labels,
        parentKey,
        customFields,
      } = input as Record<string, unknown>;
      const fields: Record<string, unknown> = {
        project: { key: projectKey },
        issuetype: { name: issueType },
        summary,
      };
      if (desc) fields.description = desc;
      if (assigneeId) fields.assignee = { accountId: assigneeId };
      if (priority) fields.priority = { name: priority };
      if (labels) fields.labels = labels;
      if (parentKey) fields.parent = { key: parentKey };
      if (customFields) Object.assign(fields, customFields);
      return jr(ctx, "POST", "api/2/issue", { fields });
    },
  });

  rl.registerAction("issue.get", {
    access: "read",
    description: "Get an issue",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key (e.g. PROJ-123)" }),
        fields: t.Optional(t.String({ description: "Comma-separated fields to return" })),
        expand: t.Optional(t.String({ description: "Comma-separated expansions" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { issueKey, fields, expand } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (fields) qs.fields = fields;
      if (expand) qs.expand = expand;
      return jr(
        ctx,
        "GET",
        `api/2/issue/${pathSegment(issueKey)}`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("issue.search", {
    access: "read",
    description:
      "Search issues using JQL (uses /rest/api/3/search/jql; pagination is cursor-based via nextPageToken)",
    inputSchema: t.Object(
      {
        jql: t.String({ description: "JQL query" }),
        fields: t.Optional(t.Array(t.Unknown(), { description: "Fields to return (e.g. ['summary','status']). Defaults to ['*all'] to match the legacy /search behavior." })),
        maxResults: t.Optional(t.Number({ description: "Max results per page (server caps at 100)" })),
        nextPageToken: t.Optional(t.String({ description: "Cursor returned by the previous response. Pass to fetch the next page." })),
        expand: t.Optional(t.String({ description: "Comma-separated expansions" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { jql, fields, maxResults, nextPageToken, expand } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        jql,
        // The endpoint returns only id+key by default; ask for all fields
        // unless the caller narrows the list.
        fields: Array.isArray(fields) ? fields : ["*all"],
      };
      if (maxResults) body.maxResults = maxResults;
      if (nextPageToken) body.nextPageToken = nextPageToken;
      if (expand) body.expand = expand;
      // POST api/3/search/jql is Atlassian's JQL search endpoint
      // (CHANGE-2046), with cursor-based pagination.
      return jr(ctx, "POST", "api/3/search/jql", body);
    },
  });

  rl.registerAction("issue.update", {
    access: "write",
    description: "Update an issue",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
        fields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Fields to set" })),
        update: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Update operations" })),
        transition: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Transition {id}" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { issueKey, fields, update, transition } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (fields) body.fields = fields;
      if (update) body.update = update;
      if (transition) body.transition = transition;
      return jr(ctx, "PUT", `api/2/issue/${pathSegment(issueKey)}`, body);
    },
  });

  rl.registerAction("issue.delete", {
    access: "write",
    description: "Delete an issue",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await jr(
        ctx,
        "DELETE",
        `api/2/issue/${pathSegment((input as { issueKey: string }).issueKey)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("issue.transition", {
    access: "write",
    description: "Transition an issue to a new status",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
        transitionId: t.String({ description: "Transition ID" }),
        comment: t.Optional(t.String({ description: "Comment to add" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { issueKey, transitionId, comment } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {
        transition: { id: transitionId },
      };
      if (comment) body.update = { comment: [{ add: { body: comment } }] };
      return jr(
        ctx,
        "POST",
        `api/2/issue/${pathSegment(issueKey)}/transitions`,
        body,
      );
    },
  });

  rl.registerAction("issue.getTransitions", {
    access: "read",
    description: "Get available transitions for an issue",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return jr(
        ctx,
        "GET",
        `api/2/issue/${pathSegment((input as { issueKey: string }).issueKey)}/transitions`,
      );
    },
  });

  rl.registerAction("issue.getChangelog", {
    access: "read",
    description: "Get issue changelog",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return jr(
        ctx,
        "GET",
        `api/2/issue/${pathSegment((input as { issueKey: string }).issueKey)}/changelog`,
      );
    },
  });

  rl.registerAction("issue.notify", {
    access: "write",
    description: "Send notification about an issue",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
        subject: t.String({ description: "Email subject" }),
        htmlBody: t.String({ description: "HTML body" }),
        to: t.Record(t.String(), t.Unknown(), { description: "{users: [{accountId}], groups: [{name}]}" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { issueKey, subject, htmlBody, to } = input as Record<
        string,
        unknown
      >;
      return jr(ctx, "POST", `api/2/issue/${pathSegment(issueKey)}/notify`, {
        subject,
        htmlBody,
        to,
      });
    },
  });

  // ── Issue Comment ───────────────────────────────────

  rl.registerAction("issueComment.add", {
    access: "write",
    description: "Add a comment to an issue",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
        body: t.String({ description: "Comment body" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { issueKey, body: commentBody } = input as Record<string, unknown>;
      return jr(ctx, "POST", `api/2/issue/${pathSegment(issueKey)}/comment`, {
        body: commentBody,
      });
    },
  });

  rl.registerAction("issueComment.get", {
    access: "read",
    description: "Get a comment",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
        commentId: t.String({ description: "Comment ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { issueKey, commentId } = input as Record<string, unknown>;
      return jr(
        ctx,
        "GET",
        `api/2/issue/${pathSegment(issueKey)}/comment/${pathSegment(commentId)}`,
      );
    },
  });

  rl.registerAction("issueComment.list", {
    access: "read",
    description: "List comments on an issue",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return jr(
        ctx,
        "GET",
        `api/2/issue/${pathSegment((input as { issueKey: string }).issueKey)}/comment`,
      );
    },
  });

  rl.registerAction("issueComment.update", {
    access: "write",
    description: "Update a comment",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
        commentId: t.String({ description: "Comment ID" }),
        body: t.String({ description: "New body" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { issueKey, commentId, body: b } = input as Record<string, unknown>;
      return jr(
        ctx,
        "PUT",
        `api/2/issue/${pathSegment(issueKey)}/comment/${pathSegment(commentId)}`,
        {
          body: b,
        },
      );
    },
  });

  rl.registerAction("issueComment.delete", {
    access: "write",
    description: "Delete a comment",
    inputSchema: t.Object(
      {
        issueKey: t.String({ description: "Issue key" }),
        commentId: t.String({ description: "Comment ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { issueKey, commentId } = input as Record<string, unknown>;
      await jr(
        ctx,
        "DELETE",
        `api/2/issue/${pathSegment(issueKey)}/comment/${pathSegment(commentId)}`,
      );
      return { success: true };
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.get", {
    access: "read",
    description: "Get a user by account ID",
    inputSchema: t.Object(
      {
        accountId: t.String({ description: "Account ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return jr(ctx, "GET", "api/2/user", undefined, {
        accountId: (input as { accountId: string }).accountId,
      });
    },
  });

  rl.registerAction("user.search", {
    access: "read",
    description: "Search users",
    inputSchema: t.Object(
      {
        query: t.String({ description: "Search query" }),
        maxResults: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { query, maxResults } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { query };
      if (maxResults) qs.maxResults = maxResults;
      return jr(ctx, "GET", "api/2/user/search", undefined, qs);
    },
  });
}
