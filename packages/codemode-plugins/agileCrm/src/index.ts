import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { agileCrmCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: unknown,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, agileCrmCredential, "agileCrm", {
    target: "api",
    path,
    method,
    query,
    ...(body && method !== "GET" && method !== "DELETE" ? { json: body } : {}),
  });
}

async function paginateAll(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
  limit?: number,
  sendCursorInBody?: boolean,
): Promise<unknown[]> {
  const results: unknown[] = [];
  const _body = { ...body };
  const _qs = { ...qs };

  while (true) {
    const data = (await apiRequest(
      ctx,
      method,
      path,
      Object.keys(_body).length > 0 ? _body : undefined,
      Object.keys(_qs).length > 0 ? _qs : undefined,
    )) as Array<Record<string, unknown>>;

    if (!Array.isArray(data) || data.length === 0) break;
    results.push(...data);

    if (limit && results.length >= limit) return results.slice(0, limit);

    const last = data[data.length - 1];
    if (!last.cursor) break;

    if (sendCursorInBody) {
      _body.cursor = last.cursor;
    } else {
      _qs.cursor = last.cursor;
    }
  }

  return results;
}

export default function agileCrm(rl: CodemodePluginAPI) {
  rl.setName("agileCrm");
  rl.setVersion("0.1.0");
  rl.setCredential(agileCrmCredential);

  rl.setConnectionSchema({
    subdomain: {
      type: "string",
      required: true,
      description:
        "Agile CRM subdomain (e.g. 'mycompany' for mycompany.agilecrm.com)",
      env: "AGILE_CRM_SUBDOMAIN",
    },
    email: {
      type: "string",
      required: true,
      description: "Account email address",
      env: "AGILE_CRM_EMAIL",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "Agile CRM REST API key",
      env: "AGILE_CRM_API_KEY",
    },
  });

  // ── Contact ─────────────────────────────────────────

  rl.registerAction("contact.create", {
    access: "write",
    description: "Create a new contact",
    inputSchema: t.Object(
      {
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        email: t.Optional(t.String({ description: "Email address" })),
        company: t.Optional(t.String({ description: "Company name" })),
        title: t.Optional(t.String({ description: "Job title" })),
        phone: t.Optional(t.String({ description: "Phone number" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of tag strings" })),
        starValue: t.Optional(t.Number({ description: "Star rating (0-5)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        firstName,
        lastName,
        email,
        company,
        title,
        phone,
        tags,
        starValue,
      } = input as Record<string, unknown>;

      const properties: Array<Record<string, unknown>> = [];
      if (firstName)
        properties.push({
          type: "SYSTEM",
          name: "first_name",
          value: firstName,
        });
      if (lastName)
        properties.push({ type: "SYSTEM", name: "last_name", value: lastName });
      if (email)
        properties.push({ type: "SYSTEM", name: "email", value: email });
      if (company)
        properties.push({ type: "SYSTEM", name: "company", value: company });
      if (title)
        properties.push({ type: "SYSTEM", name: "title", value: title });
      if (phone)
        properties.push({ type: "SYSTEM", name: "phone", value: phone });

      const body: Record<string, unknown> = { properties };
      if (tags) body.tags = tags;
      if (starValue !== undefined) body.star_value = starValue;

      return apiRequest(ctx, "POST", "api/contacts", body);
    },
  });

  rl.registerAction("contact.get", {
    access: "read",
    description: "Get a contact by ID",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId } = input as { contactId: string };
      return apiRequest(ctx, "GET", `api/contacts/${pathSegment(contactId)}`);
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List/filter contacts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      const body = {
        page_size: limit ?? 100,
        filterJson: JSON.stringify({ contact_type: "PERSON" }),
      };
      return paginateAll(
        ctx,
        "POST",
        "api/filters/filter/dynamic-filter",
        body,
        undefined,
        limit,
        true,
      );
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact's properties",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        email: t.Optional(t.String({ description: "Email address" })),
        company: t.Optional(t.String({ description: "Company name" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of tag strings" })),
        starValue: t.Optional(t.Number({ description: "Star rating (0-5)" })),
        leadScore: t.Optional(t.Number({ description: "Lead score" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        contactId,
        firstName,
        lastName,
        email: contactEmail,
        company,
        tags,
        starValue,
        leadScore,
      } = input as Record<string, unknown>;

      const properties: Array<Record<string, unknown>> = [];
      if (firstName)
        properties.push({
          type: "SYSTEM",
          name: "first_name",
          value: firstName,
        });
      if (lastName)
        properties.push({ type: "SYSTEM", name: "last_name", value: lastName });
      if (contactEmail)
        properties.push({ type: "SYSTEM", name: "email", value: contactEmail });
      if (company)
        properties.push({ type: "SYSTEM", name: "company", value: company });

      let result: unknown;
      if (properties.length > 0) {
        result = await apiRequest(ctx, "PUT", "api/contacts/edit-properties", {
          id: contactId,
          properties,
        });
      }
      if (leadScore !== undefined) {
        result = await apiRequest(ctx, "PUT", "api/contacts/edit/lead-score", {
          id: contactId,
          lead_score: leadScore,
        });
      }
      if (tags) {
        result = await apiRequest(ctx, "PUT", "api/contacts/edit/tags", {
          id: contactId,
          tags,
        });
      }
      if (starValue !== undefined) {
        result = await apiRequest(ctx, "PUT", "api/contacts/edit/add-star", {
          id: contactId,
          star_value: starValue,
        });
      }

      return result ?? { success: true };
    },
  });

  rl.registerAction("contact.delete", {
    access: "write",
    description: "Delete a contact",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId } = input as { contactId: string };
      return apiRequest(
        ctx,
        "DELETE",
        `api/contacts/${pathSegment(contactId)}`,
      );
    },
  });

  // ── Company ─────────────────────────────────────────

  rl.registerAction("company.create", {
    access: "write",
    description: "Create a new company",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Company name" }),
        email: t.Optional(t.String({ description: "Company email" })),
        phone: t.Optional(t.String({ description: "Phone number" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of tag strings" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        name,
        email: companyEmail,
        phone,
        tags,
      } = input as Record<string, unknown>;

      const properties: Array<Record<string, unknown>> = [];
      if (name) properties.push({ type: "SYSTEM", name: "name", value: name });
      if (companyEmail)
        properties.push({ type: "SYSTEM", name: "email", value: companyEmail });
      if (phone)
        properties.push({ type: "SYSTEM", name: "phone", value: phone });

      const body: Record<string, unknown> = { type: "COMPANY", properties };
      if (tags) body.tags = tags;

      return apiRequest(ctx, "POST", "api/contacts", body);
    },
  });

  rl.registerAction("company.get", {
    access: "read",
    description: "Get a company by ID",
    inputSchema: t.Object(
      {
        companyId: t.String({ description: "Company ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { companyId } = input as { companyId: string };
      return apiRequest(ctx, "GET", `api/contacts/${pathSegment(companyId)}`);
    },
  });

  rl.registerAction("company.list", {
    access: "read",
    description: "List/filter companies",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      const body = {
        page_size: limit ?? 100,
        filterJson: JSON.stringify({ contact_type: "COMPANY" }),
      };
      return paginateAll(
        ctx,
        "POST",
        "api/filters/filter/dynamic-filter",
        body,
        undefined,
        limit,
        true,
      );
    },
  });

  rl.registerAction("company.update", {
    access: "write",
    description: "Update a company's properties",
    inputSchema: t.Object(
      {
        companyId: t.String({ description: "Company ID" }),
        name: t.Optional(t.String({ description: "Company name" })),
        email: t.Optional(t.String({ description: "Company email" })),
        phone: t.Optional(t.String({ description: "Phone number" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of tag strings" })),
        starValue: t.Optional(t.Number({ description: "Star rating (0-5)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        companyId,
        name,
        email: companyEmail,
        phone,
        tags,
        starValue,
      } = input as Record<string, unknown>;

      const properties: Array<Record<string, unknown>> = [];
      if (name) properties.push({ type: "SYSTEM", name: "name", value: name });
      if (companyEmail)
        properties.push({ type: "SYSTEM", name: "email", value: companyEmail });
      if (phone)
        properties.push({ type: "SYSTEM", name: "phone", value: phone });

      let result: unknown;
      if (properties.length > 0) {
        result = await apiRequest(ctx, "PUT", "api/contacts/edit-properties", {
          id: companyId,
          properties,
        });
      }
      if (tags) {
        result = await apiRequest(ctx, "PUT", "api/contacts/edit/tags", {
          id: companyId,
          tags,
        });
      }
      if (starValue !== undefined) {
        result = await apiRequest(ctx, "PUT", "api/contacts/edit/add-star", {
          id: companyId,
          star_value: starValue,
        });
      }

      return result ?? { success: true };
    },
  });

  rl.registerAction("company.delete", {
    access: "write",
    description: "Delete a company",
    inputSchema: t.Object(
      {
        companyId: t.String({ description: "Company ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { companyId } = input as { companyId: string };
      return apiRequest(
        ctx,
        "DELETE",
        `api/contacts/${pathSegment(companyId)}`,
      );
    },
  });

  // ── Deal ────────────────────────────────────────────

  rl.registerAction("deal.create", {
    access: "write",
    description: "Create a new deal",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Deal name" }),
        expectedValue: t.Number({ description: "Expected value" }),
        probability: t.Number({ description: "Probability (0-100)" }),
        milestone: t.String({ description: "Milestone/stage name" }),
        closeDate: t.String({ description: "Close date (ISO string)" }),
        contactIds: t.Optional(t.Array(t.Unknown(), { description: "Array of contact IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        name,
        expectedValue,
        probability,
        milestone,
        closeDate,
        contactIds,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        name,
        expected_value: expectedValue,
        probability,
        milestone,
        close_date: new Date(closeDate as string).getTime(),
      };
      if (contactIds) body.contactIds = contactIds;
      return apiRequest(ctx, "POST", "api/opportunity", body);
    },
  });

  rl.registerAction("deal.get", {
    access: "read",
    description: "Get a deal by ID",
    inputSchema: t.Object(
      {
        dealId: t.String({ description: "Deal ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { dealId } = input as { dealId: string };
      return apiRequest(ctx, "GET", `api/opportunity/${pathSegment(dealId)}`);
    },
  });

  rl.registerAction("deal.list", {
    access: "read",
    description: "List all deals",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginateAll(
        ctx,
        "GET",
        "api/opportunity",
        undefined,
        { page_size: limit ?? 100 },
        limit,
      );
    },
  });

  rl.registerAction("deal.update", {
    access: "write",
    description: "Update a deal",
    inputSchema: t.Object(
      {
        dealId: t.String({ description: "Deal ID" }),
        name: t.Optional(t.String({ description: "Deal name" })),
        expectedValue: t.Optional(t.Number({ description: "Expected value" })),
        probability: t.Optional(t.Number({ description: "Probability (0-100)" })),
        contactIds: t.Optional(t.Array(t.Unknown(), { description: "Array of contact IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { dealId, name, expectedValue, probability, contactIds } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { id: dealId };
      if (name) body.name = name;
      if (expectedValue !== undefined) body.expected_value = expectedValue;
      if (probability !== undefined) body.probability = probability;
      if (contactIds) body.contactIds = contactIds;
      return apiRequest(ctx, "PUT", "api/opportunity/partial-update", body);
    },
  });

  rl.registerAction("deal.delete", {
    access: "write",
    description: "Delete a deal",
    inputSchema: t.Object(
      {
        dealId: t.String({ description: "Deal ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { dealId } = input as { dealId: string };
      return apiRequest(
        ctx,
        "DELETE",
        `api/opportunity/${pathSegment(dealId)}`,
      );
    },
  });
}
