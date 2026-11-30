import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { lemlistCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, lemlistCredential, "lemlist", {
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

async function paginate(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  qs: Record<string, unknown> = {},
): Promise<unknown[]> {
  const all: unknown[] = [];
  qs.limit = 100;
  qs.offset = 0;
  let data: unknown[];
  do {
    data = (await apiRequest(ctx, method, path, undefined, qs)) as unknown[];
    all.push(...data);
    (qs.offset as number) += qs.limit as number;
  } while (data.length > 0);
  return all;
}

export default function lemlist(rl: CodemodePluginAPI) {
  rl.setName("lemlist");
  rl.setVersion("0.1.0");
  rl.setCredential(lemlistCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Lemlist API key",
      env: "LEMLIST_API_KEY",
    },
  });

  // ── Activity ────────────────────────────────────────

  rl.registerAction("activity.list", {
    access: "read",
    description: "List activities",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
        campaignId: t.Optional(t.String({ description: "Filter by campaign ID" })),
        type: t.Optional(t.String({ description: "Filter by activity type" })),
        isFirst: t.Optional(t.Boolean({ description: "Filter first activities only" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.campaignId) qs.campaignId = p.campaignId;
      if (p.type) qs.type = p.type;
      if (p.isFirst !== undefined) qs.isFirst = p.isFirst;
      if (p.limit) {
        qs.limit = p.limit;
        return apiRequest(ctx, "GET", "activities", undefined, qs);
      }
      return paginate(ctx, "GET", "activities", qs);
    },
  });

  // ── Campaign ────────────────────────────────────────

  rl.registerAction("campaign.list", {
    access: "read",
    description: "List campaigns",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      if (p.limit)
        return apiRequest(ctx, "GET", "campaigns", undefined, {
          limit: p.limit,
        });
      return paginate(ctx, "GET", "campaigns");
    },
  });

  rl.registerAction("campaign.getStats", {
    access: "read",
    description: "Get campaign statistics",
    inputSchema: t.Object(
      {
        campaignId: t.String(),
        startDate: t.String({ description: "Start date (YYYY-MM-DD)" }),
        endDate: t.String({ description: "End date (YYYY-MM-DD)" }),
        timezone: t.String({ description: "Timezone (e.g. America/New_York)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { campaignId, startDate, endDate, timezone } = input as Record<
        string,
        unknown
      >;
      return apiRequest(
        ctx,
        "GET",
        `campaigns/${pathSegment(campaignId)}/stats`,
        undefined,
        { startDate, endDate, timezone } as Record<string, unknown>,
      );
    },
  });

  // ── Lead ────────────────────────────────────────────

  rl.registerAction("lead.create", {
    access: "write",
    description: "Add a lead to a campaign",
    inputSchema: t.Object(
      {
        campaignId: t.String(),
        email: t.String(),
        deduplicate: t.Optional(t.Boolean({ description: "Deduplicate by email" })),
        firstName: t.Optional(t.String()),
        lastName: t.Optional(t.String()),
        companyName: t.Optional(t.String()),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Any extra fields" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        campaignId,
        email,
        deduplicate,
        firstName,
        lastName,
        companyName,
        additionalFields,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (firstName) body.firstName = firstName;
      if (lastName) body.lastName = lastName;
      if (companyName) body.companyName = companyName;
      if (additionalFields) Object.assign(body, additionalFields);
      const qs: Record<string, unknown> = {};
      if (deduplicate !== undefined) qs.deduplicate = deduplicate;
      return apiRequest(
        ctx,
        "POST",
        `campaigns/${pathSegment(campaignId)}/leads/${pathSegment(email)}`,
        body,
        Object.keys(qs).length > 0 ? qs : undefined,
      );
    },
  });

  rl.registerAction("lead.get", {
    access: "read",
    description: "Get a lead by email",
    inputSchema: t.Object(
      {
        email: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `leads/${pathSegment((input as { email: string }).email)}`,
      );
    },
  });

  rl.registerAction("lead.delete", {
    access: "write",
    description:
      "Remove a lead from a campaign (keeps lead in unsubscribe list)",
    inputSchema: t.Object(
      {
        campaignId: t.String(),
        email: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { campaignId, email } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "DELETE",
        `campaigns/${pathSegment(campaignId)}/leads/${pathSegment(email)}`,
        undefined,
        { action: "remove" },
      );
    },
  });

  rl.registerAction("lead.unsubscribe", {
    access: "write",
    description: "Unsubscribe a lead from a campaign",
    inputSchema: t.Object(
      {
        campaignId: t.String(),
        email: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { campaignId, email } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "DELETE",
        `campaigns/${pathSegment(campaignId)}/leads/${pathSegment(email)}`,
      );
    },
  });

  // ── Team ────────────────────────────────────────────

  rl.registerAction("team.get", {
    access: "read",
    description: "Get team information",
    async execute(_input, ctx) {
      return apiRequest(ctx, "GET", "team");
    },
  });

  rl.registerAction("team.getCredits", {
    access: "read",
    description: "Get team credits",
    async execute(_input, ctx) {
      return apiRequest(ctx, "GET", "team/credits");
    },
  });

  // ── Unsubscribe ─────────────────────────────────────

  rl.registerAction("unsubscribe.add", {
    access: "write",
    description: "Add an email to the unsubscribe list",
    inputSchema: t.Object(
      {
        email: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "POST",
        `unsubscribes/${pathSegment((input as { email: string }).email)}`,
      );
    },
  });

  rl.registerAction("unsubscribe.delete", {
    access: "write",
    description: "Remove an email from the unsubscribe list",
    inputSchema: t.Object(
      {
        email: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "DELETE",
        `unsubscribes/${pathSegment((input as { email: string }).email)}`,
      );
    },
  });

  rl.registerAction("unsubscribe.list", {
    access: "read",
    description: "List all unsubscribed emails",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      if (p.limit)
        return apiRequest(ctx, "GET", "unsubscribes", undefined, {
          limit: p.limit,
        });
      return paginate(ctx, "GET", "unsubscribes");
    },
  });

  // ── Enrichment ──────────────────────────────────────

  rl.registerAction("enrich.get", {
    access: "read",
    description: "Get an enrichment result by ID",
    inputSchema: t.Object(
      {
        enrichId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `enrich/${pathSegment((input as { enrichId: string }).enrichId)}`,
      );
    },
  });

  rl.registerAction("enrich.lead", {
    access: "write",
    description: "Enrich a lead by ID",
    inputSchema: t.Object(
      {
        leadId: t.String(),
        findEmail: t.Boolean(),
        verifyEmail: t.Boolean(),
        linkedinEnrichment: t.Boolean(),
        findPhone: t.Boolean(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { leadId, findEmail, verifyEmail, linkedinEnrichment, findPhone } =
        input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `leads/${pathSegment(leadId)}/enrich/`,
        {},
        {
          findEmail,
          verifyEmail,
          linkedinEnrichment,
          findPhone,
        } as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("enrich.person", {
    access: "write",
    description: "Enrich a person (without existing lead)",
    inputSchema: t.Object(
      {
        findEmail: t.Boolean(),
        verifyEmail: t.Boolean(),
        linkedinEnrichment: t.Boolean(),
        findPhone: t.Boolean(),
        email: t.Optional(t.String()),
        firstName: t.Optional(t.String()),
        lastName: t.Optional(t.String()),
        linkedinUrl: t.Optional(t.String()),
        companyName: t.Optional(t.String()),
        companyDomain: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { findEmail, verifyEmail, linkedinEnrichment, findPhone, ...rest } =
        input as Record<string, unknown>;
      const qs: Record<string, unknown> = {
        findEmail,
        verifyEmail,
        linkedinEnrichment,
        findPhone,
      };
      for (const [k, v] of Object.entries(rest)) {
        if (v !== undefined && v !== null) qs[k] = v;
      }
      return apiRequest(ctx, "POST", "enrich/", {}, qs);
    },
  });
}
