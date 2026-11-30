import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  pathWithin,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { kobotoolboxCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, kobotoolboxCredential, "kobotoolbox", {
    target: "api",
    path: endpoint,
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

async function paginate(
  ctx: ActionContext,
  endpoint: string,
  qs: Record<string, unknown> = {},
): Promise<unknown[]> {
  const all: unknown[] = [];
  qs.limit = 3000;
  let path: string | undefined = endpoint;
  let query: Record<string, unknown> | undefined = qs;
  while (path) {
    const data = (await apiRequest(ctx, "GET", path, undefined, query)) as
      | Record<string, unknown>
      | unknown[];
    query = undefined;
    if (!Array.isArray(data) && data.results && Array.isArray(data.results)) {
      all.push(...(data.results as unknown[]));
      const next = data.next as string | null | undefined;
      path = next
        ? pathWithin(ctx, kobotoolboxCredential, "api", next)
        : undefined;
    } else {
      // Non-paginated response
      return Array.isArray(data) ? data : [data];
    }
  }
  return all;
}

export default function kobotoolbox(rl: CodemodePluginAPI) {
  rl.setName("kobotoolbox");
  rl.setVersion("0.1.0");
  rl.setCredential(kobotoolboxCredential);

  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "KoBoToolbox server URL (e.g. https://kf.kobotoolbox.org)",
      env: "KOBOTOOLBOX_URL",
    },
    token: {
      type: "string",
      required: true,
      description: "API token",
      env: "KOBOTOOLBOX_TOKEN",
    },
  });

  // ── Form ────────────────────────────────────────────

  rl.registerAction("form.get", {
    access: "read",
    description: "Get a form (asset) by ID",
    inputSchema: t.Object(
      {
        formId: t.String({ description: "Form/asset UID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `assets/${pathSegment((input as { formId: string }).formId)}`,
      );
    },
  });

  rl.registerAction("form.list", {
    access: "read",
    description: "List all forms/assets",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        filter: t.Optional(t.String({ description: "Search query (q parameter)" })),
        ordering: t.Optional(t.String({ description: "Field to sort by" })),
        descending: t.Optional(t.Boolean({ description: "Sort descending" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.filter) qs.q = p.filter;
      if (p.ordering) qs.ordering = (p.descending ? "-" : "") + p.ordering;
      if (p.limit) {
        qs.limit = p.limit;
        return apiRequest(ctx, "GET", "assets/", undefined, qs);
      }
      return paginate(ctx, "assets/", qs);
    },
  });

  rl.registerAction("form.redeploy", {
    access: "write",
    description: "Redeploy a form",
    inputSchema: t.Object(
      {
        formId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "PATCH",
        `assets/${pathSegment((input as { formId: string }).formId)}/deployment/`,
      );
    },
  });

  // ── Submission ──────────────────────────────────────

  rl.registerAction("submission.get", {
    access: "read",
    description: "Get a submission by ID",
    inputSchema: t.Object(
      {
        formId: t.String(),
        submissionId: t.String(),
        fields: t.Optional(t.Array(t.Unknown(), { description: "Fields to include" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, submissionId, fields } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (fields && Array.isArray(fields)) qs.fields = JSON.stringify(fields);
      return apiRequest(
        ctx,
        "GET",
        `assets/${pathSegment(formId)}/data/${pathSegment(submissionId)}`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("submission.list", {
    access: "read",
    description: "List submissions for a form",
    inputSchema: t.Object(
      {
        formId: t.String(),
        limit: t.Optional(t.Number()),
        query: t.Optional(t.String({ description: "JSON filter query" })),
        sort: t.Optional(t.String({ description: "Sort JSON" })),
        fields: t.Optional(t.Array(t.Unknown(), { description: "Fields to include" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.query) qs.query = p.query;
      if (p.sort) qs.sort = p.sort;
      if (p.fields && Array.isArray(p.fields))
        qs.fields = JSON.stringify(p.fields);
      if (p.limit) {
        qs.limit = p.limit;
        const data = (await apiRequest(
          ctx,
          "GET",
          `assets/${pathSegment(p.formId)}/data/`,
          undefined,
          qs,
        )) as Record<string, unknown>;
        return data.results ?? data;
      }
      return paginate(ctx, `assets/${pathSegment(p.formId)}/data/`, qs);
    },
  });

  rl.registerAction("submission.delete", {
    access: "write",
    description: "Delete a submission",
    inputSchema: t.Object(
      {
        formId: t.String(),
        submissionId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, submissionId } = input as Record<string, unknown>;
      await apiRequest(
        ctx,
        "DELETE",
        `assets/${pathSegment(formId)}/data/${pathSegment(submissionId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("submission.getValidation", {
    access: "read",
    description: "Get the validation status of a submission",
    inputSchema: t.Object(
      {
        formId: t.String(),
        submissionId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, submissionId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `assets/${pathSegment(formId)}/data/${pathSegment(submissionId)}/validation_status/`,
      );
    },
  });

  rl.registerAction("submission.setValidation", {
    access: "write",
    description: "Set the validation status of a submission",
    inputSchema: t.Object(
      {
        formId: t.String(),
        submissionId: t.String(),
        validationStatus: t.String({ description: "validation_status_not_approved, validation_status_approved, validation_status_on_hold" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, submissionId, validationStatus } = input as Record<
        string,
        unknown
      >;
      return apiRequest(
        ctx,
        "PATCH",
        `assets/${pathSegment(formId)}/data/${pathSegment(submissionId)}/validation_status/`,
        { "validation_status.uid": validationStatus },
      );
    },
  });

  // ── Hook ────────────────────────────────────────────

  rl.registerAction("hook.get", {
    access: "read",
    description: "Get a hook by ID",
    inputSchema: t.Object(
      {
        formId: t.String(),
        hookId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, hookId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `assets/${pathSegment(formId)}/hooks/${pathSegment(hookId)}`,
      );
    },
  });

  rl.registerAction("hook.list", {
    access: "read",
    description: "List hooks for a form",
    inputSchema: t.Object(
      {
        formId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, limit } = input as Record<string, unknown>;
      if (limit)
        return apiRequest(
          ctx,
          "GET",
          `assets/${pathSegment(formId)}/hooks/`,
          undefined,
          { limit },
        );
      return paginate(ctx, `assets/${pathSegment(formId)}/hooks/`);
    },
  });

  rl.registerAction("hook.retryAll", {
    access: "write",
    description: "Retry all failed attempts for a hook",
    inputSchema: t.Object(
      {
        formId: t.String(),
        hookId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, hookId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PATCH",
        `assets/${pathSegment(formId)}/hooks/${pathSegment(hookId)}/retry/`,
      );
    },
  });

  rl.registerAction("hook.getLogs", {
    access: "read",
    description: "Get logs for a hook",
    inputSchema: t.Object(
      {
        formId: t.String(),
        hookId: t.String(),
        startDate: t.Optional(t.String({ description: "Start date filter" })),
        endDate: t.Optional(t.String({ description: "End date filter" })),
        status: t.Optional(t.Number({ description: "HTTP status code filter" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, hookId, startDate, endDate, status } = input as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (startDate) qs.start = startDate;
      if (endDate) qs.end = endDate;
      if (status) qs.status = status;
      return apiRequest(
        ctx,
        "GET",
        `assets/${pathSegment(formId)}/hooks/${pathSegment(hookId)}/logs/`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("hook.retryOne", {
    access: "write",
    description: "Retry a single failed hook log entry",
    inputSchema: t.Object(
      {
        formId: t.String(),
        hookId: t.String(),
        logId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, hookId, logId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PATCH",
        `assets/${pathSegment(formId)}/hooks/${pathSegment(hookId)}/logs/${pathSegment(logId)}/retry/`,
      );
    },
  });

  // ── File ────────────────────────────────────────────

  rl.registerAction("file.list", {
    access: "read",
    description: "List media files for a form",
    inputSchema: t.Object(
      {
        formId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return paginate(
        ctx,
        `assets/${pathSegment((input as { formId: string }).formId)}/files`,
        { file_type: "form_media" },
      );
    },
  });

  rl.registerAction("file.get", {
    access: "read",
    description: "Get a file's metadata",
    inputSchema: t.Object(
      {
        formId: t.String(),
        fileId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, fileId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `assets/${pathSegment(formId)}/files/${pathSegment(fileId)}`,
      );
    },
  });

  rl.registerAction("file.delete", {
    access: "write",
    description: "Delete a file",
    inputSchema: t.Object(
      {
        formId: t.String(),
        fileId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, fileId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "DELETE",
        `assets/${pathSegment(formId)}/files/${pathSegment(fileId)}`,
      );
    },
  });

  rl.registerAction("file.createFromUrl", {
    access: "write",
    description: "Create a file from a URL (redirect-based media)",
    inputSchema: t.Object(
      {
        formId: t.String(),
        redirectUrl: t.String({ description: "URL of the file" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, redirectUrl } = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", `assets/${pathSegment(formId)}/files/`, {
        description: "Uploaded file",
        file_type: "form_media",
        metadata: { redirect_url: redirectUrl },
      });
    },
  });
}
