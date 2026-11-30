import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { intercomCredential } from "./credentials.js";
import * as t from "typebox";

function api(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, intercomCredential, "intercom", {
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

export default function intercom(rl: CodemodePluginAPI) {
  rl.setName("intercom");
  rl.setVersion("0.1.0");
  rl.setCredential(intercomCredential);
  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Intercom access token",
      env: "INTERCOM_ACCESS_TOKEN",
    },
  });

  // ── Contact (unified leads + users in v2) ───────────

  rl.registerAction("contact.create", {
    access: "write",
    description: "Create a contact (lead or user)",
    inputSchema: t.Object(
      {
        role: t.String({ description: "lead or user" }),
        email: t.Optional(t.String({ description: "Email" })),
        name: t.Optional(t.String({ description: "Full name" })),
        phone: t.Optional(t.String({ description: "Phone" })),
        externalId: t.Optional(t.String({ description: "External ID (for users)" })),
        customAttributes: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom attributes" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { role, email, name, phone, externalId, customAttributes } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { role };
      if (email) body.email = email;
      if (name) body.name = name;
      if (phone) body.phone = phone;
      if (externalId) body.external_id = externalId;
      if (customAttributes) body.custom_attributes = customAttributes;
      return api(ctx, "POST", "contacts", body);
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
      return api(
        ctx,
        "GET",
        `contacts/${pathSegment((input as { contactId: string }).contactId)}`,
      );
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List contacts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
        startingAfter: t.Optional(t.String({ description: "Pagination cursor" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, startingAfter } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (limit) qs.per_page = limit;
      if (startingAfter) qs.starting_after = startingAfter;
      return api(ctx, "GET", "contacts", undefined, qs);
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        email: t.Optional(t.String({ description: "Email" })),
        name: t.Optional(t.String({ description: "Name" })),
        phone: t.Optional(t.String({ description: "Phone" })),
        customAttributes: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom attributes" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, email, name, phone, customAttributes } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (email) body.email = email;
      if (name) body.name = name;
      if (phone) body.phone = phone;
      if (customAttributes) body.custom_attributes = customAttributes;
      return api(ctx, "PUT", `contacts/${pathSegment(contactId)}`, body);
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
      return api(
        ctx,
        "DELETE",
        `contacts/${pathSegment((input as { contactId: string }).contactId)}`,
      );
    },
  });

  rl.registerAction("contact.search", {
    access: "read",
    description: "Search contacts",
    inputSchema: t.Object(
      {
        query: t.Record(t.String(), t.Unknown(), { description: "Search query object (Intercom search format)" }),
        limit: t.Optional(t.Number({ description: "Max results per page" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { query, limit } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { query };
      if (limit) body.pagination = { per_page: limit };
      return api(ctx, "POST", "contacts/search", body);
    },
  });

  // ── Company ─────────────────────────────────────────

  rl.registerAction("company.create", {
    access: "write",
    description: "Create or update a company",
    inputSchema: t.Object(
      {
        companyId: t.String({ description: "Company ID (your identifier)" }),
        name: t.Optional(t.String({ description: "Company name" })),
        plan: t.Optional(t.String({ description: "Plan name" })),
        customAttributes: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom attributes" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { companyId, name, plan, customAttributes } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { company_id: companyId };
      if (name) body.name = name;
      if (plan) body.plan = plan;
      if (customAttributes) body.custom_attributes = customAttributes;
      return api(ctx, "POST", "companies", body);
    },
  });

  rl.registerAction("company.get", {
    access: "read",
    description: "Get a company",
    inputSchema: t.Object(
      {
        companyId: t.String({ description: "Intercom company ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "GET",
        `companies/${pathSegment((input as { companyId: string }).companyId)}`,
      );
    },
  });

  rl.registerAction("company.list", {
    access: "read",
    description: "List companies",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
        page: t.Optional(t.Number({ description: "Page" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, page } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (limit) qs.per_page = limit;
      if (page) qs.page = page;
      return api(ctx, "GET", "companies", undefined, qs);
    },
  });

  rl.registerAction("company.listUsers", {
    access: "read",
    description: "List users of a company",
    inputSchema: t.Object(
      {
        companyId: t.String({ description: "Company ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "GET",
        `companies/${pathSegment((input as { companyId: string }).companyId)}/contacts`,
      );
    },
  });
}
