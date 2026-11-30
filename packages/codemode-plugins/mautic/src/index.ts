import {
  type ActionContext,
  answerFailed,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { mauticCredential } from "./credentials.js";
import * as t from "typebox";

async function req(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  const data = (await credentialJson(ctx, mauticCredential, "mautic", {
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
  })) as Record<string, unknown>;
  if (data.errors) {
    const first = (Array.isArray(data.errors) ? data.errors[0] : undefined) as
      | { code?: unknown; message?: unknown }
      | undefined;
    throw answerFailed("mautic", {
      code: first?.code,
      message: first?.message,
    });
  }
  return data;
}

async function pagAll(
  ctx: ActionContext,
  propertyName: string,
  path: string,
  qs: Record<string, unknown> = {},
): Promise<unknown[]> {
  const all: unknown[] = [];
  qs.limit = 30;
  qs.start = 0;
  let data: Record<string, unknown>;
  do {
    data = (await req(ctx, "GET", path, undefined, qs)) as Record<
      string,
      unknown
    >;
    const values = Object.values(
      (data[propertyName] ?? {}) as Record<string, unknown>,
    );
    all.push(...values);
    (qs.start as number) += qs.limit as number;
  } while (
    data.total !== undefined &&
    all.length < Number.parseInt(data.total as string, 10)
  );
  return all;
}

export default function mautic(rl: CodemodePluginAPI) {
  rl.setName("mautic");
  rl.setVersion("0.1.0");
  rl.setCredential(mauticCredential);

  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Mautic instance URL (e.g. https://mautic.example.com)",
      env: "MAUTIC_URL",
    },
    username: {
      type: "string",
      required: true,
      description: "Mautic username",
      env: "MAUTIC_USERNAME",
    },
    password: {
      type: "string",
      required: true,
      description: "Mautic password",
      env: "MAUTIC_PASSWORD",
    },
  });

  // ── Company ─────────────────────────────────────────

  rl.registerAction("company.create", {
    access: "write",
    description: "Create a company",
    inputSchema: t.Object(
      {
        companyname: t.String(),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "companyemail, companyfax, companyindustry, companyphone, companywebsite, companyannual_revenue, companydescription, companynumber_of_employees, companyaddress1, companyaddress2, companycity, companystate, companycountry, companyzipcode, custom fields" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { companyname, additionalFields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { companyname };
      if (additionalFields) Object.assign(body, additionalFields);
      const data = (await req(ctx, "POST", "companies/new", body)) as Record<
        string,
        unknown
      >;
      return data.company;
    },
  });

  rl.registerAction("company.update", {
    access: "write",
    description: "Update a company",
    inputSchema: t.Object(
      {
        companyId: t.String(),
        updateFields: t.Record(t.String(), t.Unknown(), { description: "Fields to update (same keys as create)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { companyId, updateFields } = input as Record<string, unknown>;
      const data = (await req(
        ctx,
        "PATCH",
        `companies/${pathSegment(companyId)}/edit`,
        updateFields as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.company;
    },
  });

  rl.registerAction("company.get", {
    access: "read",
    description: "Get a company by ID",
    inputSchema: t.Object(
      {
        companyId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "GET",
        `companies/${pathSegment((input as { companyId: string }).companyId)}`,
      )) as Record<string, unknown>;
      return data.company;
    },
  });

  rl.registerAction("company.list", {
    access: "read",
    description: "List companies",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        search: t.Optional(t.String()),
        orderBy: t.Optional(t.String()),
        orderByDir: t.Optional(t.String({ description: "ASC or DESC" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.search) qs.search = p.search;
      if (p.orderBy) qs.orderBy = p.orderBy;
      if (p.orderByDir) qs.orderByDir = p.orderByDir;
      if (p.limit) {
        qs.limit = p.limit;
        qs.start = 0;
        const data = (await req(
          ctx,
          "GET",
          "companies",
          undefined,
          qs,
        )) as Record<string, unknown>;
        return Object.values((data.companies ?? {}) as Record<string, unknown>);
      }
      return pagAll(ctx, "companies", "companies", qs);
    },
  });

  rl.registerAction("company.delete", {
    access: "write",
    description: "Delete a company",
    inputSchema: t.Object(
      {
        companyId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "DELETE",
        `companies/${pathSegment((input as { companyId: string }).companyId)}/delete`,
      )) as Record<string, unknown>;
      return data.company;
    },
  });

  // ── Contact ─────────────────────────────────────────

  rl.registerAction("contact.create", {
    access: "write",
    description: "Create a contact",
    inputSchema: t.Object(
      {
        email: t.Optional(t.String()),
        firstname: t.Optional(t.String()),
        lastname: t.Optional(t.String()),
        company: t.Optional(t.String()),
        position: t.Optional(t.String()),
        title: t.Optional(t.String()),
        phone: t.Optional(t.String()),
        mobile: t.Optional(t.String()),
        website: t.Optional(t.String()),
        tags: t.Optional(t.String({ description: "Comma-separated tags" })),
        stage: t.Optional(t.String({ description: "Stage ID" })),
        owner: t.Optional(t.String({ description: "Owner user ID" })),
        ipAddress: t.Optional(t.String()),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom fields, address fields (address1, address2, city, state, country, zipcode), social (facebook, twitter, linkedin, skype, instagram, foursquare)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { additionalFields, ...rest } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rest)) {
        if (v !== undefined && v !== null && v !== "") body[k] = v;
      }
      if (additionalFields) Object.assign(body, additionalFields);
      const data = (await req(ctx, "POST", "contacts/new", body)) as Record<
        string,
        unknown
      >;
      return data.contact;
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact",
    inputSchema: t.Object(
      {
        contactId: t.String(),
        updateFields: t.Record(t.String(), t.Unknown(), { description: "Fields to update (email, firstname, lastname, company, position, title, phone, mobile, address fields, social fields, custom fields, tags, stage, owner, etc.)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, updateFields } = input as Record<string, unknown>;
      const data = (await req(
        ctx,
        "PATCH",
        `contacts/${pathSegment(contactId)}/edit`,
        updateFields as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.contact;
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
      const data = (await req(
        ctx,
        "GET",
        `contacts/${pathSegment((input as { contactId: string }).contactId)}`,
      )) as Record<string, unknown>;
      return data.contact;
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List contacts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        search: t.Optional(t.String()),
        orderBy: t.Optional(t.String({ description: "Field to order by (snake_case)" })),
        orderByDir: t.Optional(t.String({ description: "ASC or DESC" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.search) qs.search = p.search;
      if (p.orderBy) qs.orderBy = p.orderBy;
      if (p.orderByDir) qs.orderByDir = p.orderByDir;
      if (p.limit) {
        qs.limit = p.limit;
        qs.start = 0;
        const data = (await req(
          ctx,
          "GET",
          "contacts",
          undefined,
          qs,
        )) as Record<string, unknown>;
        return Object.values((data.contacts ?? {}) as Record<string, unknown>);
      }
      return pagAll(ctx, "contacts", "contacts", qs);
    },
  });

  rl.registerAction("contact.delete", {
    access: "write",
    description: "Delete a contact",
    inputSchema: t.Object(
      {
        contactId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "DELETE",
        `contacts/${pathSegment((input as { contactId: string }).contactId)}/delete`,
      )) as Record<string, unknown>;
      return data.contact;
    },
  });

  rl.registerAction("contact.sendEmail", {
    access: "write",
    description: "Send a campaign/template email to a contact",
    inputSchema: t.Object(
      {
        contactId: t.String(),
        emailId: t.String({ description: "Campaign email ID (template type)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, emailId } = input as Record<string, unknown>;
      return req(
        ctx,
        "POST",
        `emails/${pathSegment(emailId)}/contact/${pathSegment(contactId)}/send`,
      );
    },
  });

  rl.registerAction("contact.editDoNotContact", {
    access: "write",
    description: "Add or remove a contact from the Do Not Contact list",
    inputSchema: t.Object(
      {
        contactId: t.String(),
        channel: t.String({ description: "email, sms, etc." }),
        action: t.String({ description: "'add' or 'remove'" }),
        reason: t.Optional(t.Number({ description: "DNC reason (1=contacted, 2=unsubscribed, 3=bounced, 4=manual)" })),
        comments: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, channel, action, reason, comments } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (reason) body.reason = reason;
      if (comments) body.comments = comments;
      const data = (await req(
        ctx,
        "POST",
        `contacts/${pathSegment(contactId)}/dnc/${pathSegment(channel)}/${pathSegment(action)}`,
        body,
      )) as Record<string, unknown>;
      return data.contact;
    },
  });

  rl.registerAction("contact.editPoints", {
    access: "write",
    description: "Add or subtract points from a contact",
    inputSchema: t.Object(
      {
        contactId: t.String(),
        action: t.String({ description: "'add' or 'subtract'" }),
        points: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, action, points } = input as Record<string, unknown>;
      const path = action === "add" ? "plus" : "minus";
      return req(
        ctx,
        "POST",
        `contacts/${pathSegment(contactId)}/points/${pathSegment(path)}/${pathSegment(points)}`,
      );
    },
  });

  // ── Contact Segment ─────────────────────────────────

  rl.registerAction("contactSegment.add", {
    access: "write",
    description: "Add a contact to a segment",
    inputSchema: t.Object(
      {
        segmentId: t.String(),
        contactId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { segmentId, contactId } = input as Record<string, unknown>;
      return req(
        ctx,
        "POST",
        `segments/${pathSegment(segmentId)}/contact/${pathSegment(contactId)}/add`,
      );
    },
  });

  rl.registerAction("contactSegment.remove", {
    access: "write",
    description: "Remove a contact from a segment",
    inputSchema: t.Object(
      {
        segmentId: t.String(),
        contactId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { segmentId, contactId } = input as Record<string, unknown>;
      return req(
        ctx,
        "POST",
        `segments/${pathSegment(segmentId)}/contact/${pathSegment(contactId)}/remove`,
      );
    },
  });

  // ── Campaign Contact ────────────────────────────────

  rl.registerAction("campaignContact.add", {
    access: "write",
    description: "Add a contact to a campaign",
    inputSchema: t.Object(
      {
        campaignId: t.String(),
        contactId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { campaignId, contactId } = input as Record<string, unknown>;
      return req(
        ctx,
        "POST",
        `campaigns/${pathSegment(campaignId)}/contact/${pathSegment(contactId)}/add`,
      );
    },
  });

  rl.registerAction("campaignContact.remove", {
    access: "write",
    description: "Remove a contact from a campaign",
    inputSchema: t.Object(
      {
        campaignId: t.String(),
        contactId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { campaignId, contactId } = input as Record<string, unknown>;
      return req(
        ctx,
        "POST",
        `campaigns/${pathSegment(campaignId)}/contact/${pathSegment(contactId)}/remove`,
      );
    },
  });

  // ── Company Contact ─────────────────────────────────

  rl.registerAction("companyContact.add", {
    access: "write",
    description: "Add a contact to a company",
    inputSchema: t.Object(
      {
        companyId: t.String(),
        contactId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { companyId, contactId } = input as Record<string, unknown>;
      return req(
        ctx,
        "POST",
        `companies/${pathSegment(companyId)}/contact/${pathSegment(contactId)}/add`,
      );
    },
  });

  rl.registerAction("companyContact.remove", {
    access: "write",
    description: "Remove a contact from a company",
    inputSchema: t.Object(
      {
        companyId: t.String(),
        contactId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { companyId, contactId } = input as Record<string, unknown>;
      return req(
        ctx,
        "POST",
        `companies/${pathSegment(companyId)}/contact/${pathSegment(contactId)}/remove`,
      );
    },
  });

  // ── Segment Email ───────────────────────────────────

  rl.registerAction("segmentEmail.send", {
    access: "write",
    description: "Send a segment (list) email",
    inputSchema: t.Object(
      {
        emailId: t.String({ description: "Segment email ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "POST",
        `emails/${pathSegment((input as { emailId: string }).emailId)}/send`,
      );
    },
  });
}
