import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { securityScorecardCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, securityScorecardCredential, "securityScorecard", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function securityScorecard(rl: CodemodePluginAPI) {
  rl.setName("securityScorecard");
  rl.setVersion("0.1.0");
  rl.setCredential(securityScorecardCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "SecurityScorecard API key",
      env: "SECURITYSCORECARD_API_KEY",
    },
  });

  // ── Company ─────────────────────────────────────────

  rl.registerAction("company.getScorecard", {
    access: "read",
    description: "Get a company's scorecard by domain",
    inputSchema: t.Object(
      {
        domain: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `companies/${pathSegment((input as Record<string, unknown>).domain)}`,
      );
    },
  });

  rl.registerAction("company.getFactors", {
    access: "read",
    description: "Get factor scores for a company",
    inputSchema: t.Object(
      {
        domain: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "GET",
        `companies/${pathSegment(p.domain)}/factors`,
      )) as Record<string, unknown>;
      let entries = (data.entries ?? []) as unknown[];
      if (p.limit) entries = entries.slice(0, p.limit as number);
      return entries;
    },
  });

  rl.registerAction("company.getHistoricalScore", {
    access: "read",
    description: "Get historical score data for a company",
    inputSchema: t.Object(
      {
        domain: t.String(),
        from: t.Optional(t.String({ description: "Start date YYYY-MM-DD" })),
        to: t.Optional(t.String({ description: "End date YYYY-MM-DD" })),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.from) qs.from = p.from;
      if (p.to) qs.to = p.to;
      const data = (await apiRequest(
        ctx,
        "GET",
        `companies/${pathSegment(p.domain)}/history/factors/score`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      let entries = (data.entries ?? []) as unknown[];
      if (p.limit) entries = entries.slice(0, p.limit as number);
      return entries;
    },
  });

  rl.registerAction("company.getScorePlan", {
    access: "read",
    description: "Get score improvement plan for a target score",
    inputSchema: t.Object(
      {
        domain: t.String(),
        targetScore: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "GET",
        `companies/${pathSegment(p.domain)}/score-plans/by-target/${pathSegment(p.targetScore)}`,
      )) as Record<string, unknown>;
      return data.entries;
    },
  });

  // ── Industry ────────────────────────────────────────

  rl.registerAction("industry.getScore", {
    access: "read",
    description: "Get an industry's average score",
    inputSchema: t.Object(
      {
        industry: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `industries/${pathSegment((input as Record<string, unknown>).industry)}/score`,
      );
    },
  });

  // ── Portfolio ───────────────────────────────────────

  rl.registerAction("portfolio.create", {
    access: "write",
    description: "Create a portfolio",
    inputSchema: t.Object(
      {
        name: t.String(),
        description: t.String(),
        privacy: t.String({ description: "private or shared" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", "portfolios", {
        name: p.name,
        description: p.description,
        privacy: p.privacy,
      });
    },
  });

  rl.registerAction("portfolio.list", {
    access: "read",
    description: "List all portfolios",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "GET", "portfolios")) as Record<
        string,
        unknown
      >;
      let entries = (data.entries ?? []) as unknown[];
      if ((input as Record<string, unknown>)?.limit)
        entries = entries.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return entries;
    },
  });

  rl.registerAction("portfolio.delete", {
    access: "write",
    description: "Delete a portfolio",
    inputSchema: t.Object(
      {
        portfolioId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `portfolios/${pathSegment((input as Record<string, unknown>).portfolioId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("portfolioCompany.add", {
    access: "write",
    description: "Add a company to a portfolio",
    inputSchema: t.Object(
      {
        portfolioId: t.String(),
        domain: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PUT",
        `portfolios/${pathSegment(p.portfolioId)}/companies/${pathSegment(p.domain)}`,
      );
    },
  });

  rl.registerAction("portfolioCompany.remove", {
    access: "write",
    description: "Remove a company from a portfolio",
    inputSchema: t.Object(
      {
        portfolioId: t.String(),
        domain: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      await apiRequest(
        ctx,
        "DELETE",
        `portfolios/${pathSegment(p.portfolioId)}/companies/${pathSegment(p.domain)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("portfolioCompany.list", {
    access: "read",
    description: "List companies in a portfolio",
    inputSchema: t.Object(
      {
        portfolioId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(
        ctx,
        "GET",
        `portfolios/${pathSegment(p.portfolioId)}/companies`,
      )) as Record<string, unknown>;
      let entries = (data.entries ?? []) as unknown[];
      if (p.limit) entries = entries.slice(0, p.limit as number);
      return entries;
    },
  });

  // ── Invite ──────────────────────────────────────────

  rl.registerAction("invite.create", {
    access: "write",
    description: "Send an invitation",
    inputSchema: t.Object(
      {
        email: t.String(),
        firstName: t.String(),
        lastName: t.String(),
        message: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", "invitations", {
        email: p.email,
        first_name: p.firstName,
        last_name: p.lastName,
        message: p.message,
      });
    },
  });

  // ── Report ──────────────────────────────────────────

  rl.registerAction("report.generate", {
    access: "write",
    description: "Generate a report",
    inputSchema: t.Object(
      {
        reportType: t.String({ description: "Report type: detailed, summary, issues, portfolio, events-json, full-scorecard-json, scorecard-footprint" }),
        scorecardIdentifier: t.Optional(t.String({ description: "Company domain (for non-portfolio reports)" })),
        portfolioId: t.Optional(t.String({ description: "Portfolio ID (for portfolio reports)" })),
        format: t.Optional(t.String({ description: "pdf or csv (for issues/portfolio)" })),
        branding: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.reportType !== "portfolio")
        body.scorecard_identifier = p.scorecardIdentifier;
      else body.portfolio_id = p.portfolioId;
      if (p.format) body.format = p.format;
      if (p.branding) body.branding = p.branding;
      return apiRequest(
        ctx,
        "POST",
        `reports/${pathSegment(p.reportType)}`,
        body,
      );
    },
  });

  rl.registerAction("report.list", {
    access: "read",
    description: "List recent reports",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "GET", "reports/recent")) as Record<
        string,
        unknown
      >;
      let entries = (data.entries ?? []) as unknown[];
      if ((input as Record<string, unknown>)?.limit)
        entries = entries.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return entries;
    },
  });
}
