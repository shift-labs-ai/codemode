import {
  type ActionContext,
  credentialJson,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { profitwellCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  path: string,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, profitwellCredential, "profitwell", {
    target: "api",
    path,
    query: qs,
  });
}

export default function profitwell(rl: CodemodePluginAPI) {
  rl.setName("profitwell");
  rl.setVersion("0.1.0");
  rl.setCredential(profitwellCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "ProfitWell API access token",
      env: "PROFITWELL_ACCESS_TOKEN",
    },
  });

  rl.registerAction("company.getSettings", {
    access: "read",
    description: "Get company settings",
    inputSchema: t.Object({}, { additionalProperties: false }),
    async execute(_input, ctx) {
      return apiRequest(ctx, "company/settings/");
    },
  });

  rl.registerAction("metric.get", {
    access: "read",
    description: "Get financial metrics (daily or monthly)",
    inputSchema: t.Object(
      {
        type: t.String({ description: "daily or monthly" }),
        month: t.Optional(t.String({ description: "Month (YYYY-MM) — required for daily metrics" })),
        metrics: t.Optional(t.String({ description: "Comma-separated metric names to retrieve" })),
        planId: t.Optional(t.String({ description: "Filter by plan ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.month) qs.month = p.month;
      if (p.metrics) qs.metrics = p.metrics;
      if (p.planId) qs.plan_id = p.planId;
      const data = (await apiRequest(
        ctx,
        `metrics/${pathSegment(p.type)}`,
        qs,
      )) as Record<string, unknown>;
      return data.data;
    },
  });
}
