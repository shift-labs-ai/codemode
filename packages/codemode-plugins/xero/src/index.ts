import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { xeroCredential } from "./credentials.js";
import * as t from "typebox";

function api(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, xeroCredential, "xero", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    headers: { "Xero-tenant-id": ctx.connection.config.tenantId as string },
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function xero(rl: CodemodePluginAPI) {
  rl.setName("xero");
  rl.setVersion("0.1.0");
  rl.setCredential(xeroCredential);
  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Xero OAuth2 access token",
      env: "XERO_ACCESS_TOKEN",
    },
    tenantId: {
      type: "string",
      required: true,
      description: "Xero tenant/organization ID",
      env: "XERO_TENANT_ID",
    },
  });

  // ── Invoice ─────────────────────────────────────────

  rl.registerAction("invoice.create", {
    access: "write",
    description: "Create an invoice",
    inputSchema: t.Object(
      {
        Type: t.String({ description: "ACCREC (sales) or ACCPAY (bills)" }),
        ContactID: t.String(),
        LineItems: t.Optional(t.Array(t.Unknown(), { description: "Array of line items" })),
        Status: t.Optional(t.String({ description: "DRAFT, SUBMITTED, AUTHORISED" })),
        Date: t.Optional(t.String()),
        DueDate: t.Optional(t.String()),
        Reference: t.Optional(t.String()),
        CurrencyCode: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        Type: p.Type,
        Contact: { ContactID: p.ContactID },
      };
      if (p.LineItems) body.LineItems = p.LineItems;
      if (p.Status) body.Status = p.Status;
      if (p.Date) body.Date = p.Date;
      if (p.DueDate) body.DueDate = p.DueDate;
      if (p.Reference) body.Reference = p.Reference;
      if (p.CurrencyCode) body.CurrencyCode = p.CurrencyCode;
      const data = (await api(ctx, "POST", "Invoices", body)) as Record<
        string,
        unknown
      >;
      return data.Invoices;
    },
  });

  rl.registerAction("invoice.get", {
    access: "read",
    description: "Get an invoice by ID",
    inputSchema: t.Object(
      {
        invoiceId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(
        ctx,
        "GET",
        `Invoices/${pathSegment((input as Record<string, unknown>).invoiceId)}`,
      )) as Record<string, unknown>;
      return data.Invoices;
    },
  });

  rl.registerAction("invoice.list", {
    access: "read",
    description: "List invoices",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        statuses: t.Optional(t.String({ description: "Comma-separated statuses" })),
        where: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.statuses) qs.statuses = p.statuses;
      if (p.where) qs.where = p.where;
      const data = (await api(ctx, "GET", "Invoices", undefined, qs)) as Record<
        string,
        unknown
      >;
      const invoices = data.Invoices as unknown[];
      return p.limit ? invoices.slice(0, p.limit as number) : invoices;
    },
  });

  rl.registerAction("invoice.update", {
    access: "write",
    description: "Update an invoice",
    inputSchema: t.Object(
      {
        invoiceId: t.String(),
        data: t.Record(t.String(), t.Unknown(), { description: "Fields to update (Xero API format)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const result = (await api(
        ctx,
        "POST",
        `Invoices/${pathSegment(p.invoiceId)}`,
        p.data as Record<string, unknown>,
      )) as Record<string, unknown>;
      return result.Invoices;
    },
  });

  // ── Contact ─────────────────────────────────────────

  rl.registerAction("contact.create", {
    access: "write",
    description: "Create a contact",
    inputSchema: t.Object(
      {
        Name: t.String(),
        EmailAddress: t.Optional(t.String()),
        FirstName: t.Optional(t.String()),
        LastName: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { Contacts: [p] };
      const data = (await api(ctx, "POST", "Contacts", body)) as Record<
        string,
        unknown
      >;
      return data.Contacts;
    },
  });

  rl.registerAction("contact.get", {
    access: "read",
    description: "Get a contact by ID",
    inputSchema: t.Object(
      {
        contactId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await api(
        ctx,
        "GET",
        `Contacts/${pathSegment((input as Record<string, unknown>).contactId)}`,
      )) as Record<string, unknown>;
      return data.Contacts;
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List contacts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        where: t.Optional(t.String()),
        includeArchived: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.where) qs.where = p.where;
      if (p.includeArchived) qs.includeArchived = "true";
      const data = (await api(ctx, "GET", "Contacts", undefined, qs)) as Record<
        string,
        unknown
      >;
      const contacts = data.Contacts as unknown[];
      return p.limit ? contacts.slice(0, p.limit as number) : contacts;
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact",
    inputSchema: t.Object(
      {
        contactId: t.String(),
        data: t.Record(t.String(), t.Unknown(), { description: "Fields to update (Xero API format)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { Contacts: [p.data] };
      const result = (await api(
        ctx,
        "POST",
        `Contacts/${pathSegment(p.contactId)}`,
        body,
      )) as Record<string, unknown>;
      return result.Contacts;
    },
  });
}
