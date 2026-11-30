import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { keapCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, keapCredential, "keap", {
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

export default function keap(rl: CodemodePluginAPI) {
  rl.setName("keap");
  rl.setVersion("0.1.0");
  rl.setCredential(keapCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Keap OAuth2 access token",
      env: "KEAP_ACCESS_TOKEN",
    },
  });

  // ── Company ─────────────────────────────────────────
  rl.registerAction("company.create", {
    access: "write",
    description: "Create a company",
    inputSchema: t.Object(
      {
        companyName: t.String({ description: "Company name" }),
        address: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Address object (line1, line2, locality, region, zip_code, country_code)" })),
        phone: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Phone object (number, field, type)" })),
        fax: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Fax object (number, type)" })),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Additional company fields (email_address, website, notes, etc.)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { companyName, address, phone, fax, additionalFields } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { company_name: companyName };
      if (additionalFields) Object.assign(body, additionalFields);
      if (address) body.address = address;
      if (phone) body.phone_number = phone;
      if (fax) body.fax_number = fax;
      return apiRequest(ctx, "POST", "companies", body);
    },
  });

  rl.registerAction("company.list", {
    access: "read",
    description: "List companies",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results (default 50)" })),
        offset: t.Optional(t.Number()),
        optionalProperties: t.Optional(t.String({ description: "Comma-separated optional fields to include" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, offset, optionalProperties } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (limit) qs.limit = limit;
      if (offset) qs.offset = offset;
      if (optionalProperties) qs.optional_properties = optionalProperties;
      const data = (await apiRequest(
        ctx,
        "GET",
        "companies",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.companies;
    },
  });

  // ── Contact ─────────────────────────────────────────
  rl.registerAction("contact.upsert", {
    access: "write",
    description:
      "Create or update a contact (PUT). Duplicate matching is controlled by duplicate_option.",
    inputSchema: t.Object(
      {
        duplicateOption: t.String({ description: "How to handle duplicates: 'Email', 'EmailAndName', 'EmailAndNameAndCompany'" }),
        emailAddresses: t.Optional(t.Array(t.Unknown(), { description: "Array of {email, field} objects (field: EMAIL1, EMAIL2, EMAIL3)" })),
        givenName: t.Optional(t.String()),
        familyName: t.Optional(t.String()),
        phoneNumbers: t.Optional(t.Array(t.Unknown(), { description: "Array of {number, field, type} objects" })),
        addresses: t.Optional(t.Array(t.Unknown(), { description: "Array of address objects (line1, line2, locality, region, zip_code, country_code, field)" })),
        faxNumbers: t.Optional(t.Array(t.Unknown(), { description: "Array of {number, type} objects" })),
        socialAccounts: t.Optional(t.Array(t.Unknown(), { description: "Array of {name, type} objects" })),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Additional fields: contact_type, job_title, lead_source_id, middle_name, opt_in_reason, owner_id, preferred_locale, preferred_name, source_type, spouse_name, time_zone, website, anniversary, company (as {id: number}), origin (as {ip_address: string})" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        duplicateOption,
        emailAddresses,
        givenName,
        familyName,
        phoneNumbers,
        addresses,
        faxNumbers,
        socialAccounts,
        additionalFields,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        duplicate_option: duplicateOption,
      };
      if (givenName) body.given_name = givenName;
      if (familyName) body.family_name = familyName;
      if (emailAddresses) body.email_addresses = emailAddresses;
      if (phoneNumbers) body.phone_numbers = phoneNumbers;
      if (addresses) body.addresses = addresses;
      if (faxNumbers) body.fax_numbers = faxNumbers;
      if (socialAccounts) body.social_accounts = socialAccounts;
      if (additionalFields) Object.assign(body, additionalFields);
      return apiRequest(ctx, "PUT", "contacts", body);
    },
  });

  rl.registerAction("contact.get", {
    access: "read",
    description: "Get a contact by ID",
    inputSchema: t.Object(
      {
        contactId: t.Number(),
        optionalProperties: t.Optional(t.String({ description: "Comma-separated optional fields" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, optionalProperties } = input as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (optionalProperties) qs.optional_properties = optionalProperties;
      return apiRequest(
        ctx,
        "GET",
        `contacts/${pathSegment(contactId)}`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List contacts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        email: t.Optional(t.String()),
        givenName: t.Optional(t.String()),
        familyName: t.Optional(t.String()),
        order: t.Optional(t.String()),
        orderDirection: t.Optional(t.String({ description: "ASCENDING or DESCENDING" })),
        since: t.Optional(t.String({ description: "ISO date" })),
        until: t.Optional(t.String({ description: "ISO date" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.limit = p.limit;
      if (p.email) qs.email = p.email;
      if (p.givenName) qs.given_name = p.givenName;
      if (p.familyName) qs.family_name = p.familyName;
      if (p.order) qs.order = p.order;
      if (p.orderDirection) qs.order_direction = p.orderDirection;
      if (p.since) qs.since = p.since;
      if (p.until) qs.until = p.until;
      const data = (await apiRequest(
        ctx,
        "GET",
        "contacts",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.contacts;
    },
  });

  rl.registerAction("contact.delete", {
    access: "write",
    description: "Delete a contact",
    inputSchema: t.Object(
      {
        contactId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `contacts/${pathSegment((input as { contactId: number }).contactId)}`,
      );
      return { success: true };
    },
  });

  // ── Contact Note ────────────────────────────────────
  rl.registerAction("contactNote.create", {
    access: "write",
    description: "Create a note on a contact",
    inputSchema: t.Object(
      {
        userId: t.Number({ description: "Keap user ID who is creating the note" }),
        contactId: t.Number(),
        body: t.Optional(t.String({ description: "Note body text" })),
        title: t.Optional(t.String()),
        type: t.Optional(t.String({ description: "Appointment, Call, Email, Fax, Letter, Other" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        userId,
        contactId,
        body: noteBody,
        title,
        type,
      } = input as Record<string, unknown>;
      const b: Record<string, unknown> = {
        user_id: userId,
        contact_id: contactId,
      };
      if (noteBody) b.body = noteBody;
      if (title) b.title = title;
      if (type) b.type = type;
      return apiRequest(ctx, "POST", "notes", b);
    },
  });

  rl.registerAction("contactNote.get", {
    access: "read",
    description: "Get a note",
    inputSchema: t.Object(
      {
        noteId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `notes/${pathSegment((input as { noteId: number }).noteId)}`,
      );
    },
  });

  rl.registerAction("contactNote.list", {
    access: "read",
    description: "List notes (optionally filtered by contact_id, user_id)",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        contactId: t.Optional(t.Number({ description: "Filter by contact" })),
        userId: t.Optional(t.Number({ description: "Filter by user" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.limit = p.limit;
      if (p.contactId) qs.contact_id = p.contactId;
      if (p.userId) qs.user_id = p.userId;
      const data = (await apiRequest(
        ctx,
        "GET",
        "notes",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.notes;
    },
  });

  rl.registerAction("contactNote.update", {
    access: "write",
    description: "Update a note",
    inputSchema: t.Object(
      {
        noteId: t.Number(),
        body: t.Optional(t.String()),
        title: t.Optional(t.String()),
        type: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { noteId, body: b, title, type } = input as Record<string, unknown>;
      const bd: Record<string, unknown> = {};
      if (b) bd.body = b;
      if (title) bd.title = title;
      if (type) bd.type = type;
      return apiRequest(ctx, "PATCH", `notes/${pathSegment(noteId)}`, bd);
    },
  });

  rl.registerAction("contactNote.delete", {
    access: "write",
    description: "Delete a note",
    inputSchema: t.Object(
      {
        noteId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `notes/${pathSegment((input as { noteId: number }).noteId)}`,
      );
      return { success: true };
    },
  });

  // ── Contact Tag ─────────────────────────────────────
  rl.registerAction("contactTag.add", {
    access: "write",
    description: "Apply tags to a contact",
    inputSchema: t.Object(
      {
        contactId: t.Number(),
        tagIds: t.Array(t.Unknown(), { description: "Array of tag IDs to apply" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, tagIds } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `contacts/${pathSegment(contactId)}/tags`,
        {
          tagIds,
        },
      );
    },
  });

  rl.registerAction("contactTag.remove", {
    access: "write",
    description: "Remove tags from a contact",
    inputSchema: t.Object(
      {
        contactId: t.Number(),
        tagIds: t.String({ description: "Comma-separated tag IDs to remove" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, tagIds } = input as Record<string, unknown>;
      await apiRequest(
        ctx,
        "DELETE",
        `contacts/${pathSegment(contactId)}/tags`,
        undefined,
        { ids: tagIds as string },
      );
      return { success: true };
    },
  });

  rl.registerAction("contactTag.list", {
    access: "read",
    description: "List tags on a contact",
    inputSchema: t.Object(
      {
        contactId: t.Number(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, limit } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (limit) qs.limit = limit;
      const data = (await apiRequest(
        ctx,
        "GET",
        `contacts/${pathSegment(contactId)}/tags`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.tags;
    },
  });

  // ── E-commerce Order ────────────────────────────────
  rl.registerAction("order.create", {
    access: "write",
    description: "Create an order",
    inputSchema: t.Object(
      {
        contactId: t.Number(),
        orderDate: t.String({ description: "ISO date" }),
        orderTitle: t.String(),
        orderType: t.String({ description: "Online, Offline, etc." }),
        orderItems: t.Array(t.Unknown(), { description: "Array of order item objects (product_id, quantity, price, etc.)" }),
        shippingAddress: t.Optional(t.Record(t.String(), t.Unknown())),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "promo_codes (array), lead_affiliate_id, sale_affiliate_id, etc." })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        contactId,
        orderDate,
        orderTitle,
        orderType,
        orderItems,
        shippingAddress,
        additionalFields,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        contact_id: contactId,
        order_date: orderDate,
        order_title: orderTitle,
        order_type: orderType,
        order_items: orderItems,
      };
      if (shippingAddress) body.shipping_address = shippingAddress;
      if (additionalFields) Object.assign(body, additionalFields);
      return apiRequest(ctx, "POST", "orders", body);
    },
  });

  rl.registerAction("order.get", {
    access: "read",
    description: "Get an order",
    inputSchema: t.Object(
      {
        orderId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `orders/${pathSegment((input as { orderId: number }).orderId)}`,
      );
    },
  });

  rl.registerAction("order.list", {
    access: "read",
    description: "List orders",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        contactId: t.Optional(t.Number()),
        since: t.Optional(t.String()),
        until: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.limit = p.limit;
      if (p.contactId) qs.contact_id = p.contactId;
      if (p.since) qs.since = p.since;
      if (p.until) qs.until = p.until;
      const data = (await apiRequest(
        ctx,
        "GET",
        "orders",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.orders;
    },
  });

  rl.registerAction("order.delete", {
    access: "write",
    description: "Delete an order",
    inputSchema: t.Object(
      {
        orderId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `orders/${pathSegment((input as { orderId: number }).orderId)}`,
      );
      return { success: true };
    },
  });

  // ── E-commerce Product ──────────────────────────────
  rl.registerAction("product.create", {
    access: "write",
    description: "Create a product",
    inputSchema: t.Object(
      {
        productName: t.String(),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "product_price, product_desc, sku, etc." })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { productName, additionalFields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { product_name: productName };
      if (additionalFields) Object.assign(body, additionalFields);
      return apiRequest(ctx, "POST", "products", body);
    },
  });

  rl.registerAction("product.get", {
    access: "read",
    description: "Get a product",
    inputSchema: t.Object(
      {
        productId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `products/${pathSegment((input as { productId: number }).productId)}`,
      );
    },
  });

  rl.registerAction("product.list", {
    access: "read",
    description: "List products",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const qs: Record<string, unknown> = {};
      if ((input as Record<string, unknown>)?.limit)
        qs.limit = (input as Record<string, unknown>).limit;
      const data = (await apiRequest(
        ctx,
        "GET",
        "products",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.products;
    },
  });

  rl.registerAction("product.delete", {
    access: "write",
    description: "Delete a product",
    inputSchema: t.Object(
      {
        productId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `products/${pathSegment((input as { productId: number }).productId)}`,
      );
      return { success: true };
    },
  });

  // ── Email ───────────────────────────────────────────
  rl.registerAction("email.createRecord", {
    access: "write",
    description: "Create an email record (log a sent email)",
    inputSchema: t.Object(
      {
        sentFromAddress: t.String(),
        sentToAddress: t.String(),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "subject, sent_date, received_date, headers, html_content, plain_content, etc." })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sentFromAddress, sentToAddress, additionalFields } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        sent_to_address: sentToAddress,
        sent_from_address: sentFromAddress,
      };
      if (additionalFields) Object.assign(body, additionalFields);
      return apiRequest(ctx, "POST", "emails", body);
    },
  });

  rl.registerAction("email.delete", {
    access: "write",
    description: "Delete an email record",
    inputSchema: t.Object(
      {
        emailRecordId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `emails/${pathSegment((input as { emailRecordId: number }).emailRecordId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("email.list", {
    access: "read",
    description: "List email records",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        contactId: t.Optional(t.Number()),
        email: t.Optional(t.String()),
        sinceDate: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.limit = p.limit;
      if (p.contactId) qs.contact_id = p.contactId;
      if (p.email) qs.email = p.email;
      if (p.sinceDate) qs.since_sent_date = p.sinceDate;
      const data = (await apiRequest(
        ctx,
        "GET",
        "emails",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.emails;
    },
  });

  rl.registerAction("email.send", {
    access: "write",
    description: "Queue an email to be sent",
    inputSchema: t.Object(
      {
        userId: t.Number({ description: "Keap user ID sending the email" }),
        contactIds: t.Array(t.Unknown(), { description: "Array of contact IDs to send to" }),
        subject: t.String(),
        htmlContent: t.Optional(t.String()),
        plainContent: t.Optional(t.String()),
        attachments: t.Optional(t.Array(t.Unknown(), { description: "Array of {file_data, file_name} objects" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        userId,
        contactIds,
        subject,
        htmlContent,
        plainContent,
        attachments,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        user_id: userId,
        contacts: contactIds,
        subject,
      };
      if (htmlContent) body.html_content = htmlContent;
      if (plainContent) body.plain_content = plainContent;
      if (attachments) body.attachments = attachments;
      await apiRequest(ctx, "POST", "emails/queue", body);
      return { success: true };
    },
  });

  // ── File ────────────────────────────────────────────
  rl.registerAction("file.delete", {
    access: "write",
    description: "Delete a file",
    inputSchema: t.Object(
      {
        fileId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `files/${pathSegment((input as { fileId: number }).fileId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("file.list", {
    access: "read",
    description: "List files",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        permission: t.Optional(t.String({ description: "USER, COMPANY" })),
        type: t.Optional(t.String({ description: "Application, Image, Fax, Attachment, Ticket, Contact, Digital Product, Import, Hidden, Webform, Styled Cart, Logo, Resampled, Template Thumbnail, Funnel" })),
        viewable: t.Optional(t.String({ description: "PUBLIC, PRIVATE, BOTH" })),
        contactId: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.limit = p.limit;
      if (p.permission) qs.permission = (p.permission as string).toUpperCase();
      if (p.type) qs.type = p.type;
      if (p.viewable) qs.viewable = (p.viewable as string).toUpperCase();
      if (p.contactId) qs.contact_id = p.contactId;
      const data = (await apiRequest(
        ctx,
        "GET",
        "files",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.files;
    },
  });
}
