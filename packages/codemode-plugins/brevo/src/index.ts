import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { brevoCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, brevoCredential, "brevo", {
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

export default function brevo(rl: CodemodePluginAPI) {
  rl.setName("brevo");
  rl.setVersion("0.1.0");
  rl.setCredential(brevoCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Brevo (Sendinblue) API key",
      env: "BREVO_API_KEY",
    },
  });

  // ── Contact ─────────────────────────────────────────

  rl.registerAction("contact.create", {
    access: "write",
    description: "Create a contact",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Contact email" }),
        attributes: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Contact attributes as key-value pairs" })),
        listIds: t.Optional(t.Array(t.Unknown(), { description: "Array of list IDs to add contact to" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { email, attributes, listIds } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { email };
      if (attributes) body.attributes = attributes;
      if (listIds) body.listIds = listIds;
      return apiRequest(ctx, "POST", "contacts", body);
    },
  });

  rl.registerAction("contact.upsert", {
    access: "write",
    description: "Create or update a contact",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Contact email" }),
        attributes: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Contact attributes" })),
        listIds: t.Optional(t.Array(t.Unknown(), { description: "List IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { email, attributes, listIds } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { email, updateEnabled: true };
      if (attributes) body.attributes = attributes;
      if (listIds) body.listIds = listIds;
      return apiRequest(ctx, "POST", "contacts", body);
    },
  });

  rl.registerAction("contact.get", {
    access: "read",
    description: "Get a contact by email or ID",
    inputSchema: t.Object(
      {
        identifier: t.String({ description: "Email or contact ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { identifier } = input as { identifier: string };
      return apiRequest(ctx, "GET", `contacts/${pathSegment(identifier)}`);
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List contacts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results (default: 50, max: 1000)" })),
        offset: t.Optional(t.Number({ description: "Offset for pagination" })),
        sort: t.Optional(t.String({ description: "Sort order: asc or desc" })),
        modifiedSince: t.Optional(t.String({ description: "Filter by modification date (ISO 8601)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, offset, sort, modifiedSince } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (limit) qs.limit = limit;
      if (offset) qs.offset = offset;
      if (sort) qs.sort = sort;
      if (modifiedSince) qs.modifiedSince = modifiedSince;
      const data = (await apiRequest(
        ctx,
        "GET",
        "contacts",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.contacts ?? [];
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact",
    inputSchema: t.Object(
      {
        identifier: t.String({ description: "Email or contact ID" }),
        attributes: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Attributes to update" })),
        listIds: t.Optional(t.Array(t.Unknown(), { description: "List IDs to add" })),
        unlinkListIds: t.Optional(t.Array(t.Unknown(), { description: "List IDs to remove" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { identifier, attributes, listIds, unlinkListIds } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (attributes) body.attributes = attributes;
      if (listIds) body.listIds = listIds;
      if (unlinkListIds) body.unlinkListIds = unlinkListIds;
      await apiRequest(ctx, "PUT", `contacts/${pathSegment(identifier)}`, body);
      return { success: true };
    },
  });

  rl.registerAction("contact.delete", {
    access: "write",
    description: "Delete a contact",
    inputSchema: t.Object(
      {
        identifier: t.String({ description: "Email or contact ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { identifier } = input as { identifier: string };
      await apiRequest(ctx, "DELETE", `contacts/${pathSegment(identifier)}`);
      return { success: true };
    },
  });

  // ── Attribute ───────────────────────────────────────

  rl.registerAction("attribute.create", {
    access: "write",
    description: "Create a contact attribute",
    inputSchema: t.Object(
      {
        category: t.String({ description: "Category: normal, transactional, category, calculated, global" }),
        name: t.String({ description: "Attribute name" }),
        type: t.Optional(t.String({ description: "Type (for normal): text, date, float, boolean" })),
        value: t.Optional(t.String({ description: "Value (for calculated/global)" })),
        enumeration: t.Optional(t.Array(t.Unknown(), { description: "Array of {value, label} for category type" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { category, name, type, value, enumeration } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (type) body.type = type;
      if (value) body.value = value;
      if (enumeration) body.enumeration = enumeration;
      await apiRequest(
        ctx,
        "POST",
        `contacts/attributes/${pathSegment(category)}/${pathSegment(name)}`,
        body,
      );
      return { success: true };
    },
  });

  rl.registerAction("attribute.update", {
    access: "write",
    description: "Update a contact attribute",
    inputSchema: t.Object(
      {
        category: t.String({ description: "Category: calculated, category, global" }),
        name: t.String({ description: "Attribute name" }),
        value: t.Optional(t.String({ description: "New value" })),
        enumeration: t.Optional(t.Array(t.Unknown(), { description: "Array of {value, label}" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { category, name, value, enumeration } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (value) body.value = value;
      if (enumeration) body.enumeration = enumeration;
      return apiRequest(
        ctx,
        "PUT",
        `contacts/attributes/${pathSegment(category)}/${pathSegment(name)}`,
        body,
      );
    },
  });

  rl.registerAction("attribute.delete", {
    access: "write",
    description: "Delete a contact attribute",
    inputSchema: t.Object(
      {
        category: t.String({ description: "Category" }),
        name: t.String({ description: "Attribute name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { category, name } = input as { category: string; name: string };
      await apiRequest(
        ctx,
        "DELETE",
        `contacts/attributes/${pathSegment(category)}/${pathSegment(name)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("attribute.list", {
    access: "read",
    description: "List all contact attributes",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await apiRequest(
        ctx,
        "GET",
        "contacts/attributes",
      )) as Record<string, unknown>;
      const attrs = (data.attributes as unknown[]) ?? [];
      if (limit) return attrs.slice(0, limit);
      return attrs;
    },
  });

  // ── Email ───────────────────────────────────────────

  rl.registerAction("email.send", {
    access: "write",
    description: "Send a transactional email",
    inputSchema: t.Object(
      {
        sender: t.String({ description: "Sender email address" }),
        to: t.Array(t.Unknown(), { description: "Array of recipient emails (or {email, name} objects)" }),
        subject: t.String({ description: "Email subject" }),
        htmlContent: t.Optional(t.String({ description: "HTML body" })),
        textContent: t.Optional(t.String({ description: "Plain text body" })),
        cc: t.Optional(t.Array(t.Unknown(), { description: "CC recipients" })),
        bcc: t.Optional(t.Array(t.Unknown(), { description: "BCC recipients" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Email tags" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sender, to, subject, htmlContent, textContent, cc, bcc, tags } =
        input as Record<string, unknown>;

      const toList = (to as unknown[]).map((r) =>
        typeof r === "string" ? { email: r } : r,
      );
      const senderObj = typeof sender === "string" ? { email: sender } : sender;

      const body: Record<string, unknown> = {
        sender: senderObj,
        to: toList,
        subject,
      };
      if (htmlContent) body.htmlContent = htmlContent;
      if (textContent) body.textContent = textContent;
      if (cc)
        body.cc = (cc as unknown[]).map((r) =>
          typeof r === "string" ? { email: r } : r,
        );
      if (bcc)
        body.bcc = (bcc as unknown[]).map((r) =>
          typeof r === "string" ? { email: r } : r,
        );
      if (tags) body.tags = tags;

      return apiRequest(ctx, "POST", "smtp/email", body);
    },
  });

  rl.registerAction("email.sendTemplate", {
    access: "write",
    description: "Send an email using a template",
    inputSchema: t.Object(
      {
        templateId: t.Number({ description: "Template ID" }),
        to: t.Array(t.Unknown(), { description: "Array of recipient emails (or {email, name} objects)" }),
        params: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Template parameters as key-value pairs" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Email tags" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { templateId, to, params, tags } = input as Record<string, unknown>;
      const toList = (to as unknown[]).map((r) =>
        typeof r === "string" ? { email: r } : r,
      );
      const body: Record<string, unknown> = { templateId, to: toList };
      if (params) body.params = params;
      if (tags) body.tags = tags;
      return apiRequest(ctx, "POST", "smtp/email", body);
    },
  });

  // ── Sender ──────────────────────────────────────────

  rl.registerAction("sender.create", {
    access: "write",
    description: "Create a sender",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Sender name" }),
        email: t.String({ description: "Sender email" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, email } = input as { name: string; email: string };
      return apiRequest(ctx, "POST", "senders", { name, email });
    },
  });

  rl.registerAction("sender.delete", {
    access: "write",
    description: "Delete a sender",
    inputSchema: t.Object(
      {
        id: t.String({ description: "Sender ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id } = input as { id: string };
      await apiRequest(ctx, "DELETE", `senders/${pathSegment(id)}`);
      return { success: true };
    },
  });

  rl.registerAction("sender.list", {
    access: "read",
    description: "List all senders",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await apiRequest(ctx, "GET", "senders")) as Record<
        string,
        unknown
      >;
      const senders = (data.senders as unknown[]) ?? [];
      if (limit) return senders.slice(0, limit);
      return senders;
    },
  });
}
