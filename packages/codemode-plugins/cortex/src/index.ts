import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { cortexCredential, MAX_WAIT_SECONDS } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  options: {
    target?: "api" | "wait";
    json?: Record<string, unknown>;
    query?: Record<string, unknown>;
  } = {},
): Promise<unknown> {
  return credentialJson(ctx, cortexCredential, "cortex", {
    target: options.target ?? "api",
    path,
    method,
    query: options.query,
    ...(options.json && Object.keys(options.json).length > 0
      ? { json: options.json }
      : {}),
  });
}

export default function cortex(rl: CodemodePluginAPI) {
  rl.setName("cortex");
  rl.setVersion("0.1.0");
  rl.setCredential(cortexCredential);

  rl.setConnectionSchema({
    host: {
      type: "string",
      required: true,
      description: "Cortex instance URL (e.g. https://cortex.example.com)",
      env: "CORTEX_HOST",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "Cortex API key",
      env: "CORTEX_API_KEY",
    },
  });

  // ── Analyzer ────────────────────────────────────────

  rl.registerAction("analyzer.execute", {
    access: "write",
    description: "Run an analyzer on an observable",
    inputSchema: t.Object(
      {
        analyzerId: t.String({ description: "Analyzer ID" }),
        dataType: t.String({ description: "Observable type (domain, ip, url, mail, hash, filename, fqdn, uri_path, user-agent, regexp, registry, mail_subject, other)" }),
        data: t.String({ description: "Observable value" }),
        tlp: t.Optional(t.Number({ description: "TLP level: 0=white, 1=green, 2=amber (default), 3=red" })),
        force: t.Optional(t.Boolean({ description: "Bypass cache" })),
        timeout: t.Optional(t.Number({ description: "Wait for report (seconds, at most 540). If set, blocks until " +
          "the report is ready." })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        analyzerId,
        dataType,
        data,
        tlp = 2,
        force,
        timeout,
      } = input as Record<string, unknown>;

      const result = (await apiRequest(
        ctx,
        "POST",
        `analyzer/${pathSegment(analyzerId)}/run`,
        {
          json: { dataType, data, tlp },
          ...(force ? { query: { force: true } } : {}),
        },
      )) as Record<string, unknown>;

      if (timeout && result.id) {
        // The wait target's declared deadline covers the longest atMost.
        const atMost = Math.min(Number(timeout), MAX_WAIT_SECONDS);
        return apiRequest(
          ctx,
          "GET",
          `job/${pathSegment(result.id)}/waitreport`,
          { target: "wait", query: { atMost: `${atMost}second` } },
        );
      }
      return result;
    },
  });

  // ── Job ─────────────────────────────────────────────

  rl.registerAction("job.get", {
    access: "read",
    description: "Get job details",
    inputSchema: t.Object(
      {
        jobId: t.String({ description: "Job ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { jobId } = input as { jobId: string };
      return apiRequest(ctx, "GET", `job/${pathSegment(jobId)}`);
    },
  });

  rl.registerAction("job.getReport", {
    access: "read",
    description: "Get job report",
    inputSchema: t.Object(
      {
        jobId: t.String({ description: "Job ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { jobId } = input as { jobId: string };
      return apiRequest(ctx, "GET", `job/${pathSegment(jobId)}/report`);
    },
  });

  // ── Responder ───────────────────────────────────────

  rl.registerAction("responder.execute", {
    access: "write",
    description: "Run a responder on an entity",
    inputSchema: t.Object(
      {
        responderId: t.String({ description: "Responder ID" }),
        entityType: t.String({ description: "Entity type: case, alert, case_artifact, case_task, case_task_log" }),
        data: t.Record(t.String(), t.Unknown(), { description: "Entity data object (must include _type matching entityType)" }),
        tlp: t.Optional(t.Number({ description: "TLP level (default: 2)" })),
        pap: t.Optional(t.Number({ description: "PAP level (default: 2)" })),
        message: t.Optional(t.String({ description: "Message" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        responderId,
        entityType,
        data,
        tlp = 2,
        pap = 2,
        message,
      } = input as Record<string, unknown>;
      const entityData: Record<string, unknown> = {
        _type: entityType,
        ...(data as Record<string, unknown>),
      };

      const body: Record<string, unknown> = {
        responderId,
        dataType: `thehive:${entityType}`,
        data: entityData,
        tlp,
        pap,
        message: message ?? "",
        parameters: [],
      };

      // Generate label based on entity type
      let label = "";
      switch (entityType) {
        case "case":
          label = `#${entityData.caseId} ${entityData.title}`;
          break;
        case "alert":
          label = `[${entityData.source}:${entityData.sourceRef}] ${entityData.title}`;
          break;
        case "case_artifact":
          label = `[${entityData.dataType}] ${entityData.data ?? ""}`;
          break;
        case "case_task":
          label = `${entityData.title} (${entityData.status})`;
          break;
        case "case_task_log":
          label = `${entityData.message} from ${entityData.createdBy}`;
          break;
      }
      body.label = label;

      return apiRequest(
        ctx,
        "POST",
        `responder/${pathSegment(responderId)}/run`,
        {
          json: body,
        },
      );
    },
  });
}
