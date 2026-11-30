import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { thehiveCredential } from "./credentials.js";
import * as t from "typebox";

async function api(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, thehiveCredential, "thehive", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function thehive(rl: CodemodePluginAPI) {
  rl.setName("thehive");
  rl.setVersion("0.1.0");
  rl.setCredential(thehiveCredential);
  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "TheHive instance URL",
      env: "THEHIVE_URL",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "TheHive API key",
      env: "THEHIVE_API_KEY",
    },
  });

  // ── Alert ───────────────────────────────────────────

  rl.registerAction("alert.create", {
    access: "write",
    description: "Create an alert",
    inputSchema: t.Object(
      {
        title: t.String(),
        description: t.String(),
        severity: t.Number({ description: "1-4" }),
        type: t.String(),
        source: t.String(),
        sourceRef: t.String(),
        tlp: t.Optional(t.Number()),
        tags: t.Optional(t.String({ description: "Comma-separated" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { ...p, date: Date.now() };
      if (p.tags)
        body.tags = (p.tags as string).split(",").map((tag) => tag.trim());
      return api(ctx, "POST", "alert", body);
    },
  });

  rl.registerAction("alert.get", {
    access: "read",
    description: "Get an alert by ID",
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
        `alert/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction("alert.list", {
    access: "read",
    description: "List alerts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body = { query: [{ _name: "listAlert" }] } as Record<
        string,
        unknown
      >;
      if (p.limit)
        (body.query as unknown[]).push({ _name: "page", from: 0, to: p.limit });
      return api(ctx, "POST", "v1/query", body, { name: "alerts" });
    },
  });

  rl.registerAction("alert.update", {
    access: "write",
    description: "Update an alert",
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "PATCH",
        `alert/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("alert.markAsRead", {
    access: "write",
    description: "Mark an alert as read",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        `alert/${pathSegment((input as Record<string, unknown>).id)}/markAsRead`,
      );
    },
  });

  rl.registerAction("alert.markAsUnread", {
    access: "write",
    description: "Mark an alert as unread",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        `alert/${pathSegment((input as Record<string, unknown>).id)}/markAsUnread`,
      );
    },
  });

  rl.registerAction("alert.promote", {
    access: "write",
    description: "Promote an alert to a case",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        `alert/${pathSegment((input as Record<string, unknown>).id)}/createCase`,
      );
    },
  });

  rl.registerAction("alert.merge", {
    access: "write",
    description: "Merge an alert into an existing case",
    inputSchema: t.Object(
      {
        alertId: t.String(),
        caseId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "POST",
        `alert/${pathSegment(p.alertId)}/merge/${pathSegment(p.caseId)}`,
      );
    },
  });

  // ── Case ────────────────────────────────────────────

  rl.registerAction("case.create", {
    access: "write",
    description: "Create a case",
    inputSchema: t.Object(
      {
        title: t.String(),
        description: t.String(),
        severity: t.Number(),
        tlp: t.Optional(t.Number()),
        tags: t.Optional(t.String({ description: "Comma-separated" })),
        owner: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { ...p, startDate: Date.now() };
      if (p.tags)
        body.tags = (p.tags as string).split(",").map((tag) => tag.trim());
      return api(ctx, "POST", "case", body);
    },
  });

  rl.registerAction("case.get", {
    access: "read",
    description: "Get a case",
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
        `case/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction("case.list", {
    access: "read",
    description: "List cases",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body = { query: [{ _name: "listCase" }] } as Record<
        string,
        unknown
      >;
      if (p.limit)
        (body.query as unknown[]).push({ _name: "page", from: 0, to: p.limit });
      return api(ctx, "POST", "v1/query", body, { name: "cases" });
    },
  });

  rl.registerAction("case.update", {
    access: "write",
    description: "Update a case",
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "PATCH",
        `case/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  // ── Observable ──────────────────────────────────────

  rl.registerAction("observable.create", {
    access: "write",
    description: "Create an observable on a case",
    inputSchema: t.Object(
      {
        caseId: t.String(),
        dataType: t.String(),
        data: t.String(),
        message: t.Optional(t.String()),
        tlp: t.Optional(t.Number()),
        ioc: t.Optional(t.Boolean()),
        sighted: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { caseId, ...body } = input as Record<string, unknown>;
      return api(ctx, "POST", `case/${pathSegment(caseId)}/artifact`, body);
    },
  });

  rl.registerAction("observable.get", {
    access: "read",
    description: "Get an observable",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        "v1/query",
        {
          query: [
            {
              _name: "getObservable",
              idOrName: (input as Record<string, unknown>).id,
            },
          ],
        },
        { name: "get-observable" },
      );
    },
  });

  rl.registerAction("observable.list", {
    access: "read",
    description: "List observables for a case",
    inputSchema: t.Object(
      {
        caseId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body = {
        query: [
          { _name: "getCase", idOrName: p.caseId },
          { _name: "observables" },
        ],
      } as Record<string, unknown>;
      if (p.limit)
        (body.query as unknown[]).push({ _name: "page", from: 0, to: p.limit });
      return api(ctx, "POST", "v1/query", body, {
        name: "observables",
      });
    },
  });

  rl.registerAction("observable.update", {
    access: "write",
    description: "Update an observable",
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "PATCH",
        `case/artifact/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  // ── Task ────────────────────────────────────────────

  rl.registerAction("task.create", {
    access: "write",
    description: "Create a task on a case",
    inputSchema: t.Object(
      {
        caseId: t.String(),
        title: t.String(),
        status: t.Optional(t.String({ description: "Waiting, InProgress, Completed, Cancel" })),
        flag: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { caseId, ...body } = input as Record<string, unknown>;
      return api(ctx, "POST", `case/${pathSegment(caseId)}/task`, body);
    },
  });

  rl.registerAction("task.get", {
    access: "read",
    description: "Get a task",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        "v1/query",
        {
          query: [
            {
              _name: "getTask",
              idOrName: (input as Record<string, unknown>).id,
            },
          ],
        },
        { name: "get-task" },
      );
    },
  });

  rl.registerAction("task.list", {
    access: "read",
    description: "List tasks for a case",
    inputSchema: t.Object(
      {
        caseId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body = {
        query: [{ _name: "getCase", idOrName: p.caseId }, { _name: "tasks" }],
      } as Record<string, unknown>;
      if (p.limit)
        (body.query as unknown[]).push({ _name: "page", from: 0, to: p.limit });
      return api(ctx, "POST", "v1/query", body, {
        name: "case-tasks",
      });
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
      return api(
        ctx,
        "PATCH",
        `case/task/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  // ── Log ─────────────────────────────────────────────

  rl.registerAction("log.create", {
    access: "write",
    description: "Create a log entry on a task",
    inputSchema: t.Object(
      {
        taskId: t.String(),
        message: t.String(),
        status: t.Optional(t.String({ description: "Ok, Deleted" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { taskId, ...body } = input as Record<string, unknown>;
      (body as Record<string, unknown>).startDate = Date.now();
      return api(ctx, "POST", `case/task/${pathSegment(taskId)}/log`, body);
    },
  });

  rl.registerAction("log.get", {
    access: "read",
    description: "Get a log entry",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        "v1/query",
        {
          query: [
            {
              _name: "getLog",
              idOrName: (input as Record<string, unknown>).id,
            },
          ],
        },
        { name: "get-log" },
      );
    },
  });

  rl.registerAction("log.list", {
    access: "read",
    description: "List logs for a task",
    inputSchema: t.Object(
      {
        taskId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body = {
        query: [{ _name: "getTask", idOrName: p.taskId }, { _name: "logs" }],
      } as Record<string, unknown>;
      if (p.limit)
        (body.query as unknown[]).push({ _name: "page", from: 0, to: p.limit });
      return api(ctx, "POST", "v1/query", body, {
        name: "case-task-logs",
      });
    },
  });
}
