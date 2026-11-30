import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { currentsCredential } from "./credentials.js";
import * as t from "typebox";

function api(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  // Currents expects array parameters as repeated `key[]` entries.
  const query: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(qs ?? {})) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) query[`${k}[]`] = v;
    else query[k] = v;
  }
  return credentialJson(ctx, currentsCredential, "currents", {
    target: "api",
    path,
    method,
    query,
    ...(body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? { json: body }
      : {}),
  });
}

function unwrapData(response: unknown): unknown {
  if (
    response &&
    typeof response === "object" &&
    "data" in (response as Record<string, unknown>)
  ) {
    return (response as Record<string, unknown>).data;
  }
  return response;
}

export default function currents(rl: CodemodePluginAPI) {
  rl.setName("currents");
  rl.setVersion("0.1.0");
  rl.setCredential(currentsCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Currents API key",
      env: "CURRENTS_API_KEY",
    },
  });

  // ── Action ──────────────────────────────────────────

  rl.registerAction("action.create", {
    access: "write",
    description: "Create a new action (skip, quarantine, or tag rule)",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID" }),
        name: t.String({ description: "Action name" }),
        actionType: t.String({ description: "Type: skip, quarantine, or tag" }),
        matcherType: t.String({ description: "Matcher: titleContains, titleEquals, specContains, specEquals, signature" }),
        matcherValue: t.String({ description: "Value to match against" }),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Tags to apply (for tag action type)" })),
        description: t.Optional(t.String({ description: "Description" })),
        expiresAfter: t.Optional(t.String({ description: "Expiration date (ISO 8601)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        projectId,
        name,
        actionType,
        matcherType,
        matcherValue,
        tags,
        description: desc,
        expiresAfter,
      } = input as Record<string, unknown>;

      const typeMap: Record<string, string> = {
        titleContains: "title",
        titleEquals: "title",
        specContains: "file",
        specEquals: "file",
        signature: "testId",
      };
      const opMap: Record<string, string> = {
        titleContains: "inc",
        titleEquals: "eq",
        specContains: "inc",
        specEquals: "eq",
        signature: "eq",
      };

      const action =
        actionType === "tag" && tags
          ? [{ op: "tag", details: { tags } }]
          : [{ op: actionType }];

      const body: Record<string, unknown> = {
        name,
        action,
        matcher: {
          op: "AND",
          cond: [
            {
              type: typeMap[matcherType as string],
              op: opMap[matcherType as string],
              value: matcherValue,
            },
          ],
        },
      };
      if (desc) body.description = desc;
      if (expiresAfter) body.expiresAfter = expiresAfter;

      return api(ctx, "POST", "actions", body, { projectId });
    },
  });

  rl.registerAction("action.get", {
    access: "read",
    description: "Get an action by ID",
    inputSchema: t.Object(
      {
        actionId: t.String({ description: "Action ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return unwrapData(
        await api(
          ctx,
          "GET",
          `actions/${pathSegment((input as { actionId: string }).actionId)}`,
        ),
      );
    },
  });

  rl.registerAction("action.list", {
    access: "read",
    description: "List actions for a project",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID" }),
        search: t.Optional(t.String({ description: "Search by name" })),
        status: t.Optional(t.Array(t.Unknown(), { description: "Filter by status: active, disabled, archived, expired" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { projectId, search, status } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = { projectId };
      if (search) qs.search = search;
      if (status) qs.status = status;
      return unwrapData(await api(ctx, "GET", "actions", undefined, qs));
    },
  });

  rl.registerAction("action.update", {
    access: "write",
    description: "Update an action",
    inputSchema: t.Object(
      {
        actionId: t.String({ description: "Action ID" }),
        name: t.Optional(t.String({ description: "New name" })),
        description: t.Optional(t.String({ description: "New description" })),
        expiresAfter: t.Optional(t.String({ description: "Expiration date" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { actionId, ...body } = input as Record<string, unknown>;
      return api(ctx, "PUT", `actions/${pathSegment(actionId)}`, body);
    },
  });

  rl.registerAction("action.enable", {
    access: "write",
    description: "Enable a disabled action",
    inputSchema: t.Object(
      {
        actionId: t.String({ description: "Action ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "PUT",
        `actions/${pathSegment((input as { actionId: string }).actionId)}/enable`,
      );
    },
  });

  rl.registerAction("action.disable", {
    access: "write",
    description: "Disable an active action",
    inputSchema: t.Object(
      {
        actionId: t.String({ description: "Action ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "PUT",
        `actions/${pathSegment((input as { actionId: string }).actionId)}/disable`,
      );
    },
  });

  rl.registerAction("action.delete", {
    access: "write",
    description: "Archive (soft delete) an action",
    inputSchema: t.Object(
      {
        actionId: t.String({ description: "Action ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "DELETE",
        `actions/${pathSegment((input as { actionId: string }).actionId)}`,
      );
      return { success: true };
    },
  });

  // ── Instance ────────────────────────────────────────

  rl.registerAction("instance.get", {
    access: "read",
    description: "Get a spec file execution instance with full test results",
    inputSchema: t.Object(
      {
        instanceId: t.String({ description: "Instance ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return unwrapData(
        await api(
          ctx,
          "GET",
          `instances/${pathSegment((input as { instanceId: string }).instanceId)}`,
        ),
      );
    },
  });

  // ── Project ─────────────────────────────────────────

  rl.registerAction("project.get", {
    access: "read",
    description: "Get a project by ID",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "GET",
        `projects/${pathSegment((input as { projectId: string }).projectId)}`,
      );
    },
  });

  rl.registerAction("project.list", {
    access: "read",
    description: "List projects",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs: Record<string, unknown> = {};
      const { limit } = (input ?? {}) as { limit?: number };
      if (limit) qs.limit = limit;
      return unwrapData(await api(ctx, "GET", "projects", undefined, qs));
    },
  });

  rl.registerAction("project.getInsights", {
    access: "read",
    description: "Get project insights and metrics",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID" }),
        dateStart: t.String({ description: "Start date (ISO 8601)" }),
        dateEnd: t.String({ description: "End date (ISO 8601)" }),
        resolution: t.Optional(t.String({ description: "Resolution: 1h, 1d (default), 1w" })),
        branches: t.Optional(t.Array(t.Unknown(), { description: "Filter by branches" })),
        authors: t.Optional(t.Array(t.Unknown(), { description: "Filter by authors" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Filter by tags" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        projectId,
        dateStart,
        dateEnd,
        resolution,
        branches,
        authors,
        tags,
      } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {
        date_start: dateStart,
        date_end: dateEnd,
      };
      if (resolution) qs.resolution = resolution;
      if (branches) qs.branches = branches;
      if (authors) qs.authors = authors;
      if (tags) qs.tags = tags;
      return unwrapData(
        await api(
          ctx,
          "GET",
          `projects/${pathSegment(projectId)}/insights`,
          undefined,
          qs,
        ),
      );
    },
  });

  // ── Run ─────────────────────────────────────────────

  rl.registerAction("run.get", {
    access: "read",
    description: "Get a run by ID",
    inputSchema: t.Object(
      {
        runId: t.String({ description: "Run ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return unwrapData(
        await api(
          ctx,
          "GET",
          `runs/${pathSegment((input as { runId: string }).runId)}`,
        ),
      );
    },
  });

  rl.registerAction("run.list", {
    access: "read",
    description: "List runs for a project",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID" }),
        limit: t.Optional(t.Number({ description: "Max results (default: 10, max: 50)" })),
        search: t.Optional(t.String({ description: "Search by ciBuildId or commit message" })),
        status: t.Optional(t.Array(t.Unknown(), { description: "Filter by status" })),
        completionState: t.Optional(t.Array(t.Unknown(), { description: "Filter by completion state" })),
        branches: t.Optional(t.Array(t.Unknown(), { description: "Filter by branches" })),
        authors: t.Optional(t.Array(t.Unknown(), { description: "Filter by authors" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Filter by tags" })),
        dateStart: t.Optional(t.String({ description: "Start date" })),
        dateEnd: t.Optional(t.String({ description: "End date" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        projectId,
        limit,
        search,
        status,
        completionState,
        branches,
        authors,
        tags,
        dateStart,
        dateEnd,
      } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (limit) qs.limit = limit;
      if (search) qs.search = search;
      if (status) qs.status = status;
      if (completionState) qs.completion_state = completionState;
      if (branches) qs.branches = branches;
      if (authors) qs.authors = authors;
      if (tags) qs.tags = tags;
      if (dateStart) qs.date_start = dateStart;
      if (dateEnd) qs.date_end = dateEnd;
      return unwrapData(
        await api(
          ctx,
          "GET",
          `projects/${pathSegment(projectId)}/runs`,
          undefined,
          qs,
        ),
      );
    },
  });

  rl.registerAction("run.find", {
    access: "read",
    description: "Find a run by project and filters",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID" }),
        branch: t.Optional(t.String({ description: "Filter by branch" })),
        ciBuildId: t.Optional(t.String({ description: "Filter by CI build ID" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Filter by tags" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { projectId, branch, ciBuildId, tags } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = { projectId };
      if (branch) qs.branch = branch;
      if (ciBuildId) qs.ciBuildId = ciBuildId;
      if (tags) qs.tags = tags;
      return unwrapData(await api(ctx, "GET", "runs/find", undefined, qs));
    },
  });

  rl.registerAction("run.cancel", {
    access: "write",
    description: "Cancel a run in progress",
    inputSchema: t.Object(
      {
        runId: t.String({ description: "Run ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "PUT",
        `runs/${pathSegment((input as { runId: string }).runId)}/cancel`,
      );
    },
  });

  rl.registerAction("run.cancelGithub", {
    access: "write",
    description: "Cancel a run by GitHub Actions workflow run ID",
    inputSchema: t.Object(
      {
        githubRunId: t.String({ description: "GitHub Actions workflow run ID" }),
        githubRunAttempt: t.Number({ description: "Workflow attempt number" }),
        projectId: t.Optional(t.String({ description: "Limit to specific project" })),
        ciBuildId: t.Optional(t.String({ description: "Limit to specific CI build" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const body = input as Record<string, unknown>;
      return api(ctx, "PUT", "runs/cancel-ci/github", body);
    },
  });

  rl.registerAction("run.reset", {
    access: "write",
    description: "Reset failed specs for re-execution on specified machines",
    inputSchema: t.Object(
      {
        runId: t.String({ description: "Run ID" }),
        machineIds: t.Array(t.Unknown(), { description: "Array of machine identifiers to reset" }),
        isBatchedOr8n: t.Optional(t.Boolean({ description: "Enable batched orchestration" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { runId, machineIds, isBatchedOr8n } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { machineId: machineIds };
      if (isBatchedOr8n) body.isBatchedOr8n = true;
      return api(ctx, "PUT", `runs/${pathSegment(runId)}/reset`, body);
    },
  });

  rl.registerAction("run.delete", {
    access: "write",
    description: "Delete a run and all associated data",
    inputSchema: t.Object(
      {
        runId: t.String({ description: "Run ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "DELETE",
        `runs/${pathSegment((input as { runId: string }).runId)}`,
      );
      return { success: true };
    },
  });

  // ── Signature ───────────────────────────────────────

  rl.registerAction("signature.generate", {
    access: "write",
    description: "Generate a unique test signature",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID" }),
        specFilePath: t.String({ description: "Full spec file path" }),
        testTitle: t.String({ description: "Test title (use ' > ' for nested describes)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return unwrapData(
        await api(
          ctx,
          "POST",
          "signature/test",
          input as Record<string, unknown>,
        ),
      );
    },
  });

  // ── Spec File ───────────────────────────────────────

  rl.registerAction("specFile.list", {
    access: "read",
    description: "Get aggregated spec file metrics for a project",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID" }),
        dateStart: t.String({ description: "Start date (ISO 8601)" }),
        dateEnd: t.String({ description: "End date (ISO 8601)" }),
        limit: t.Optional(t.Number({ description: "Max results (default: 50)" })),
        order: t.Optional(t.String({ description: "Order by field" })),
        dir: t.Optional(t.String({ description: "Sort direction: asc or desc" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { projectId, dateStart, dateEnd, limit, order, dir } =
        input as Record<string, unknown>;
      const qs: Record<string, unknown> = {
        date_start: dateStart,
        date_end: dateEnd,
      };
      if (limit) qs.limit = limit;
      if (order) qs.order = order;
      if (dir) qs.dir = dir;
      return unwrapData(
        await api(
          ctx,
          "GET",
          `spec-files/${pathSegment(projectId)}`,
          undefined,
          qs,
        ),
      );
    },
  });

  // ── Test ────────────────────────────────────────────

  rl.registerAction("test.list", {
    access: "read",
    description: "Get aggregated test metrics for a project",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID" }),
        dateStart: t.String({ description: "Start date (ISO 8601)" }),
        dateEnd: t.String({ description: "End date (ISO 8601)" }),
        limit: t.Optional(t.Number({ description: "Max results (default: 50)" })),
        order: t.Optional(t.String({ description: "Order by field" })),
        dir: t.Optional(t.String({ description: "Sort direction: asc or desc" })),
        title: t.Optional(t.String({ description: "Filter by test title" })),
        spec: t.Optional(t.String({ description: "Filter by spec file" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { projectId, dateStart, dateEnd, limit, order, dir, title, spec } =
        (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {
        date_start: dateStart,
        date_end: dateEnd,
      };
      if (limit) qs.limit = limit;
      if (order) qs.order = order;
      if (dir) qs.dir = dir;
      if (title) qs.title = title;
      if (spec) qs.spec = spec;
      return unwrapData(
        await api(ctx, "GET", `tests/${pathSegment(projectId)}`, undefined, qs),
      );
    },
  });

  // ── Test Result ─────────────────────────────────────

  rl.registerAction("testResult.list", {
    access: "read",
    description: "Get historical test execution results for a test signature",
    inputSchema: t.Object(
      {
        signature: t.String({ description: "Test signature" }),
        dateStart: t.String({ description: "Start date (ISO 8601)" }),
        dateEnd: t.String({ description: "End date (ISO 8601)" }),
        limit: t.Optional(t.Number({ description: "Max results (default: 10, max: 100)" })),
        status: t.Optional(t.Array(t.Unknown(), { description: "Filter by status: passed, failed, pending, skipped" })),
        branches: t.Optional(t.Array(t.Unknown(), { description: "Filter by branches" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { signature, dateStart, dateEnd, limit, status, branches } =
        input as Record<string, unknown>;
      const qs: Record<string, unknown> = {
        date_start: dateStart,
        date_end: dateEnd,
      };
      if (limit) qs.limit = limit;
      if (status) qs.status = status;
      if (branches) qs.branches = branches;
      return unwrapData(
        await api(
          ctx,
          "GET",
          `test-results/${pathSegment(signature)}`,
          undefined,
          qs,
        ),
      );
    },
  });
}
