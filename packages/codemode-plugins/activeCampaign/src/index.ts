import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { activeCampaignCredential } from "./credentials.js";
import * as t from "typebox";

/** ActiveCampaign's other fields for a resource, by their API names, sent as given. */
const fields = (resource: string) =>
  t.Record(t.String(), t.Unknown(), {
    description: `Other ActiveCampaign ${resource} fields by their API names (e.g. fieldValues), sent as given`,
  });

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, activeCampaignCredential, "activeCampaign", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

async function paginate(
  ctx: ActionContext,
  endpoint: string,
  dataKey: string,
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let offset = 0;
  const pageSize = 100;

  while (true) {
    const data = (await apiRequest(ctx, "GET", endpoint, undefined, {
      limit: pageSize,
      offset,
    })) as Record<string, unknown>;

    const items = (data[dataKey] as unknown[]) ?? [];
    results.push(...items);

    if (limit && results.length >= limit) return results.slice(0, limit);

    const meta = data.meta as { total?: number } | undefined;
    if (!meta?.total || results.length >= meta.total) break;
    offset = results.length;
  }

  return results;
}

export default function activeCampaign(rl: CodemodePluginAPI) {
  rl.setName("activeCampaign");
  rl.setVersion("0.1.0");
  rl.setCredential(activeCampaignCredential);

  rl.setConnectionSchema({
    apiUrl: {
      type: "string",
      required: true,
      description:
        "ActiveCampaign API URL (e.g. https://youraccountname.api-us1.com)",
      env: "ACTIVE_CAMPAIGN_API_URL",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "ActiveCampaign API key",
      env: "ACTIVE_CAMPAIGN_API_KEY",
    },
  });

  // ── Contact ─────────────────────────────────────────

  rl.registerAction("contact.create", {
    access: "write",
    description:
      "Create a new contact (or update if exists with updateIfExists flag)",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Contact email" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        phone: t.Optional(t.String({ description: "Phone number" })),
        updateIfExists: t.Optional(t.Boolean({ description: "Update if contact exists" })),
        fields: t.Optional(fields("contact")),
      },
      { additionalProperties: false },
    ),
    async execute(
      { email, firstName, lastName, phone, updateIfExists, fields: other },
      ctx,
    ) {
      const contact: Record<string, unknown> = { ...other, email };
      if (firstName) contact.firstName = firstName;
      if (lastName) contact.lastName = lastName;
      if (phone) contact.phone = phone;
      const endpoint = updateIfExists ? "contact/sync" : "contacts";
      return apiRequest(ctx, "POST", endpoint, { contact });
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
      return apiRequest(ctx, "GET", `contacts/${pathSegment(contactId)}`);
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List all contacts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "contacts", "contacts", limit);
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        email: t.Optional(t.String({ description: "Email" })),
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        phone: t.Optional(t.String({ description: "Phone number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, ...fields } = input as Record<string, unknown>;
      return apiRequest(ctx, "PUT", `contacts/${pathSegment(contactId)}`, {
        contact: fields,
      });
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
      return apiRequest(ctx, "DELETE", `contacts/${pathSegment(contactId)}`);
    },
  });

  // ── Account ─────────────────────────────────────────

  rl.registerAction("account.create", {
    access: "write",
    description: "Create a new account",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Account name" }),
        fields: t.Optional(fields("account")),
      },
      { additionalProperties: false },
    ),
    async execute({ name, fields: other }, ctx) {
      return apiRequest(ctx, "POST", "accounts", {
        account: { ...other, name },
      });
    },
  });

  rl.registerAction("account.get", {
    access: "read",
    description: "Get an account by ID",
    inputSchema: t.Object(
      {
        accountId: t.String({ description: "Account ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { accountId } = input as { accountId: string };
      return apiRequest(ctx, "GET", `accounts/${pathSegment(accountId)}`);
    },
  });

  rl.registerAction("account.list", {
    access: "read",
    description: "List all accounts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "accounts", "accounts", limit);
    },
  });

  rl.registerAction("account.update", {
    access: "write",
    description: "Update an account",
    inputSchema: t.Object(
      {
        accountId: t.String({ description: "Account ID" }),
        name: t.Optional(t.String({ description: "Account name" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { accountId, ...fields } = input as Record<string, unknown>;
      return apiRequest(ctx, "PUT", `accounts/${pathSegment(accountId)}`, {
        account: fields,
      });
    },
  });

  rl.registerAction("account.delete", {
    access: "write",
    description: "Delete an account",
    inputSchema: t.Object(
      {
        accountId: t.String({ description: "Account ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { accountId } = input as { accountId: string };
      return apiRequest(ctx, "DELETE", `accounts/${pathSegment(accountId)}`);
    },
  });

  // ── Account Contact ─────────────────────────────────

  rl.registerAction("accountContact.create", {
    access: "write",
    description: "Associate a contact with an account",
    inputSchema: t.Object(
      {
        contact: t.String({ description: "Contact ID" }),
        account: t.String({ description: "Account ID" }),
        jobTitle: t.Optional(t.String({ description: "Job title" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contact, account, ...rest } = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", "accountContacts", {
        accountContact: { contact, account, ...rest },
      });
    },
  });

  rl.registerAction("accountContact.update", {
    access: "write",
    description: "Update an account-contact association",
    inputSchema: t.Object(
      {
        accountContactId: t.String({ description: "Account Contact ID" }),
        jobTitle: t.Optional(t.String({ description: "Job title" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { accountContactId, ...fields } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PUT",
        `accountContacts/${pathSegment(accountContactId)}`,
        {
          accountContact: fields,
        },
      );
    },
  });

  rl.registerAction("accountContact.delete", {
    access: "write",
    description: "Remove a contact from an account",
    inputSchema: t.Object(
      {
        accountContactId: t.String({ description: "Account Contact ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { accountContactId } = input as { accountContactId: string };
      return apiRequest(
        ctx,
        "DELETE",
        `accountContacts/${pathSegment(accountContactId)}`,
      );
    },
  });

  // ── Contact Tag ─────────────────────────────────────

  rl.registerAction("contactTag.add", {
    access: "write",
    description: "Add a tag to a contact",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        tagId: t.String({ description: "Tag ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, tagId } = input as {
        contactId: string;
        tagId: string;
      };
      return apiRequest(ctx, "POST", "contactTags", {
        contactTag: { contact: contactId, tag: tagId },
      });
    },
  });

  rl.registerAction("contactTag.remove", {
    access: "write",
    description: "Remove a tag from a contact",
    inputSchema: t.Object(
      {
        contactTagId: t.String({ description: "Contact Tag ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactTagId } = input as { contactTagId: string };
      return apiRequest(
        ctx,
        "DELETE",
        `contactTags/${pathSegment(contactTagId)}`,
      );
    },
  });

  // ── Contact List ────────────────────────────────────

  rl.registerAction("contactList.add", {
    access: "write",
    description: "Add a contact to a list",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        listId: t.String({ description: "List ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, listId } = input as {
        contactId: string;
        listId: string;
      };
      return apiRequest(ctx, "POST", "contactLists", {
        contactList: { list: listId, contact: contactId, status: 1 },
      });
    },
  });

  rl.registerAction("contactList.remove", {
    access: "write",
    description: "Remove a contact from a list",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        listId: t.String({ description: "List ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, listId } = input as {
        contactId: string;
        listId: string;
      };
      return apiRequest(ctx, "POST", "contactLists", {
        contactList: { list: listId, contact: contactId, status: 2 },
      });
    },
  });

  // ── List ────────────────────────────────────────────

  rl.registerAction("list.list", {
    access: "read",
    description: "List all lists",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "lists", "lists", limit);
    },
  });

  // ── Tag ─────────────────────────────────────────────

  rl.registerAction("tag.create", {
    access: "write",
    description: "Create a new tag",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Tag name" }),
        tagType: t.String({ description: "Tag type (contact, template, etc)" }),
        fields: t.Optional(fields("tag")),
      },
      { additionalProperties: false },
    ),
    async execute({ name, tagType, fields: other }, ctx) {
      return apiRequest(ctx, "POST", "tags", {
        tag: { ...other, tag: name, tagType },
      });
    },
  });

  rl.registerAction("tag.get", {
    access: "read",
    description: "Get a tag by ID",
    inputSchema: t.Object(
      {
        tagId: t.String({ description: "Tag ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tagId } = input as { tagId: string };
      return apiRequest(ctx, "GET", `tags/${pathSegment(tagId)}`);
    },
  });

  rl.registerAction("tag.list", {
    access: "read",
    description: "List all tags",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "tags", "tags", limit);
    },
  });

  rl.registerAction("tag.update", {
    access: "write",
    description: "Update a tag",
    inputSchema: t.Object(
      {
        tagId: t.String({ description: "Tag ID" }),
        name: t.Optional(t.String({ description: "Tag name" })),
        tagType: t.Optional(t.String({ description: "Tag type" })),
        fields: t.Optional(fields("tag")),
      },
      { additionalProperties: false },
    ),
    async execute({ tagId, name, tagType, fields: other }, ctx) {
      const tag: Record<string, unknown> = { ...other };
      if (name) tag.tag = name;
      if (tagType) tag.tagType = tagType;
      return apiRequest(ctx, "PUT", `tags/${pathSegment(tagId)}`, {
        tag,
      });
    },
  });

  rl.registerAction("tag.delete", {
    access: "write",
    description: "Delete a tag",
    inputSchema: t.Object(
      {
        tagId: t.String({ description: "Tag ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tagId } = input as { tagId: string };
      return apiRequest(ctx, "DELETE", `tags/${pathSegment(tagId)}`);
    },
  });

  // ── Deal ────────────────────────────────────────────

  rl.registerAction("deal.create", {
    access: "write",
    description: "Create a new deal",
    inputSchema: t.Object(
      {
        title: t.String({ description: "Deal title" }),
        contact: t.String({ description: "Contact ID" }),
        value: t.Number({ description: "Deal value in cents" }),
        currency: t.String({ description: "Currency code (e.g. USD)" }),
        group: t.Optional(t.String({ description: "Pipeline/group ID" })),
        stage: t.Optional(t.String({ description: "Stage ID" })),
        owner: t.Optional(t.String({ description: "Owner ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { title, contact, value, currency, ...rest } = input as Record<
        string,
        unknown
      >;
      return apiRequest(ctx, "POST", "deals", {
        deal: { title, contact, value, currency, ...rest },
      });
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
      return apiRequest(ctx, "GET", `deals/${pathSegment(dealId)}`);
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
      return paginate(ctx, "deals", "deals", limit);
    },
  });

  rl.registerAction("deal.update", {
    access: "write",
    description: "Update a deal",
    inputSchema: t.Object(
      {
        dealId: t.String({ description: "Deal ID" }),
        title: t.Optional(t.String({ description: "Deal title" })),
        value: t.Optional(t.Number({ description: "Deal value in cents" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { dealId, ...fields } = input as Record<string, unknown>;
      return apiRequest(ctx, "PUT", `deals/${pathSegment(dealId)}`, {
        deal: fields,
      });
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
      return apiRequest(ctx, "DELETE", `deals/${pathSegment(dealId)}`);
    },
  });

  rl.registerAction("deal.createNote", {
    access: "write",
    description: "Add a note to a deal",
    inputSchema: t.Object(
      {
        dealId: t.String({ description: "Deal ID" }),
        note: t.String({ description: "Note content" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { dealId, note } = input as { dealId: string; note: string };
      return apiRequest(ctx, "POST", `deals/${pathSegment(dealId)}/notes`, {
        note: { note },
      });
    },
  });

  rl.registerAction("deal.updateNote", {
    access: "write",
    description: "Update a note on a deal",
    inputSchema: t.Object(
      {
        dealId: t.String({ description: "Deal ID" }),
        noteId: t.String({ description: "Note ID" }),
        note: t.String({ description: "Note content" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { dealId, noteId, note } = input as {
        dealId: string;
        noteId: string;
        note: string;
      };
      return apiRequest(
        ctx,
        "PUT",
        `deals/${pathSegment(dealId)}/notes/${pathSegment(noteId)}`,
        {
          note: { note },
        },
      );
    },
  });

  // ── Connection ──────────────────────────────────────

  rl.registerAction("connection.create", {
    access: "write",
    description: "Create a new connection (e-commerce integration)",
    inputSchema: t.Object(
      {
        service: t.String({ description: "Service name" }),
        externalid: t.String({ description: "External ID" }),
        name: t.String({ description: "Connection name" }),
        logoUrl: t.String({ description: "Logo URL" }),
        linkUrl: t.String({ description: "Link URL" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, "POST", "connections", {
        connection: input as Record<string, unknown>,
      });
    },
  });

  rl.registerAction("connection.get", {
    access: "read",
    description: "Get a connection by ID",
    inputSchema: t.Object(
      {
        connectionId: t.String({ description: "Connection ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { connectionId } = input as { connectionId: string };
      return apiRequest(ctx, "GET", `connections/${pathSegment(connectionId)}`);
    },
  });

  rl.registerAction("connection.list", {
    access: "read",
    description: "List all connections",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "connections", "connections", limit);
    },
  });

  rl.registerAction("connection.update", {
    access: "write",
    description: "Update a connection",
    inputSchema: t.Object(
      {
        connectionId: t.String({ description: "Connection ID" }),
        fields: fields("connection"),
      },
      { additionalProperties: false },
    ),
    async execute({ connectionId, fields: changes }, ctx) {
      return apiRequest(
        ctx,
        "PUT",
        `connections/${pathSegment(connectionId)}`,
        { connection: changes },
      );
    },
  });

  rl.registerAction("connection.delete", {
    access: "write",
    description: "Delete a connection",
    inputSchema: t.Object(
      {
        connectionId: t.String({ description: "Connection ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { connectionId } = input as { connectionId: string };
      return apiRequest(
        ctx,
        "DELETE",
        `connections/${pathSegment(connectionId)}`,
      );
    },
  });

  // ── E-Commerce Customer ─────────────────────────────

  rl.registerAction("ecomCustomer.create", {
    access: "write",
    description: "Create an e-commerce customer",
    inputSchema: t.Object(
      {
        connectionid: t.String({ description: "Connection ID" }),
        externalid: t.String({ description: "External customer ID" }),
        email: t.String({ description: "Customer email" }),
        acceptsMarketing: t.Optional(t.Boolean({ description: "Accepts marketing" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { acceptsMarketing, ...rest } = input as Record<string, unknown>;
      const customer: Record<string, unknown> = { ...rest };
      if (acceptsMarketing !== undefined) {
        customer.acceptsMarketing = acceptsMarketing ? "1" : "0";
      }
      return apiRequest(ctx, "POST", "ecomCustomers", {
        ecomCustomer: customer,
      });
    },
  });

  rl.registerAction("ecomCustomer.get", {
    access: "read",
    description: "Get an e-commerce customer by ID",
    inputSchema: t.Object(
      {
        customerId: t.String({ description: "Customer ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { customerId } = input as { customerId: string };
      return apiRequest(ctx, "GET", `ecomCustomers/${pathSegment(customerId)}`);
    },
  });

  rl.registerAction("ecomCustomer.list", {
    access: "read",
    description: "List all e-commerce customers",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "ecomCustomers", "ecomCustomers", limit);
    },
  });

  rl.registerAction("ecomCustomer.update", {
    access: "write",
    description: "Update an e-commerce customer",
    inputSchema: t.Object(
      {
        customerId: t.String({ description: "Customer ID" }),
        acceptsMarketing: t.Optional(t.Boolean({ description: "Accepts marketing" })),
        fields: t.Optional(fields("e-commerce customer")),
      },
      { additionalProperties: false },
    ),
    async execute({ customerId, acceptsMarketing, fields: other }, ctx) {
      const customer: Record<string, unknown> = { ...other };
      if (acceptsMarketing !== undefined) {
        customer.acceptsMarketing = acceptsMarketing ? "1" : "0";
      }
      return apiRequest(
        ctx,
        "PUT",
        `ecomCustomers/${pathSegment(customerId)}`,
        {
          ecomCustomer: customer,
        },
      );
    },
  });

  rl.registerAction("ecomCustomer.delete", {
    access: "write",
    description: "Delete an e-commerce customer",
    inputSchema: t.Object(
      {
        customerId: t.String({ description: "Customer ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { customerId } = input as { customerId: string };
      return apiRequest(
        ctx,
        "DELETE",
        `ecomCustomers/${pathSegment(customerId)}`,
      );
    },
  });

  // ── E-Commerce Order ────────────────────────────────

  rl.registerAction("ecomOrder.create", {
    access: "write",
    description: "Create an e-commerce order",
    inputSchema: t.Object(
      {
        source: t.String({ description: "Order source" }),
        email: t.String({ description: "Customer email" }),
        totalPrice: t.Number({ description: "Total price in cents" }),
        currency: t.String({ description: "Currency code (e.g. USD)" }),
        externalCreatedDate: t.String({ description: "ISO date string" }),
        connectionid: t.String({ description: "Connection ID" }),
        customerid: t.String({ description: "Customer ID" }),
        orderProducts: t.Optional(t.Array(t.Unknown(), { description: "Array of order products" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { currency, ...rest } = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", "ecomOrders", {
        ecomOrder: { ...rest, currency: (currency as string).toUpperCase() },
      });
    },
  });

  rl.registerAction("ecomOrder.get", {
    access: "read",
    description: "Get an e-commerce order by ID",
    inputSchema: t.Object(
      {
        orderId: t.String({ description: "Order ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { orderId } = input as { orderId: string };
      return apiRequest(ctx, "GET", `ecomOrders/${pathSegment(orderId)}`);
    },
  });

  rl.registerAction("ecomOrder.list", {
    access: "read",
    description: "List all e-commerce orders",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "ecomOrders", "ecomOrders", limit);
    },
  });

  rl.registerAction("ecomOrder.update", {
    access: "write",
    description: "Update an e-commerce order",
    inputSchema: t.Object(
      {
        orderId: t.String({ description: "Order ID" }),
        fields: fields("e-commerce order"),
      },
      { additionalProperties: false },
    ),
    async execute({ orderId, fields: changes }, ctx) {
      return apiRequest(ctx, "PUT", `ecomOrders/${pathSegment(orderId)}`, {
        ecomOrder: changes,
      });
    },
  });

  rl.registerAction("ecomOrder.delete", {
    access: "write",
    description: "Delete an e-commerce order",
    inputSchema: t.Object(
      {
        orderId: t.String({ description: "Order ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { orderId } = input as { orderId: string };
      return apiRequest(ctx, "DELETE", `ecomOrders/${pathSegment(orderId)}`);
    },
  });

  // ── E-Commerce Order Products ───────────────────────

  rl.registerAction("ecomOrderProduct.getByProductId", {
    access: "read",
    description: "Get an order product by product ID",
    inputSchema: t.Object(
      {
        productId: t.String({ description: "Product ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { productId } = input as { productId: string };
      return apiRequest(
        ctx,
        "GET",
        `ecomOrderProducts/${pathSegment(productId)}`,
      );
    },
  });

  rl.registerAction("ecomOrderProduct.getByOrderId", {
    access: "read",
    description: "Get order products for an order",
    inputSchema: t.Object(
      {
        orderId: t.String({ description: "Order ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { orderId } = input as { orderId: string };
      return apiRequest(
        ctx,
        "GET",
        `ecomOrders/${pathSegment(orderId)}/orderProducts`,
      );
    },
  });

  rl.registerAction("ecomOrderProduct.list", {
    access: "read",
    description: "List all e-commerce order products",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "ecomOrderProducts", "ecomOrderProducts", limit);
    },
  });
}
