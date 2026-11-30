import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { getresponseCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  const json =
    body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? body
      : undefined;
  return credentialJson(ctx, getresponseCredential, "getresponse", {
    target: "api",
    path,
    method,
    query: qs,
    ...(json !== undefined ? { json } : {}),
  });
}

export default function getresponse(rl: CodemodePluginAPI) {
  rl.setName("getresponse");
  rl.setVersion("0.1.0");
  rl.setCredential(getresponseCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "GetResponse API key",
      env: "GETRESPONSE_API_KEY",
    },
  });

  rl.registerAction("contact.create", {
    access: "write",
    description: "Create a contact",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Email address" }),
        campaignId: t.String({ description: "Campaign ID to subscribe to" }),
        name: t.Optional(t.String({ description: "Contact name" })),
        dayOfCycle: t.Optional(t.Number({ description: "Day of autoresponder cycle" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of {tagId} objects" })),
        customFieldValues: t.Optional(t.Array(t.Unknown(), { description: "Custom fields as [{customFieldId, value: [values]}]" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { email, campaignId, name, dayOfCycle, tags, customFieldValues } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { email, campaign: { campaignId } };
      if (name) body.name = name;
      if (dayOfCycle !== undefined) body.dayOfCycle = dayOfCycle;
      if (tags) body.tags = tags;
      if (customFieldValues) body.customFieldValues = customFieldValues;
      await apiRequest(ctx, "POST", "contacts", body);
      return { success: true };
    },
  });

  rl.registerAction("contact.get", {
    access: "read",
    description: "Get a contact by ID",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        fields: t.Optional(t.String({ description: "Comma-separated fields to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, fields } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (fields) qs.fields = fields;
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
        limit: t.Optional(t.Number({ description: "Max results (default: 100)" })),
        email: t.Optional(t.String({ description: "Filter by email" })),
        name: t.Optional(t.String({ description: "Filter by name" })),
        campaignId: t.Optional(t.String({ description: "Filter by campaign ID" })),
        sortBy: t.Optional(t.String({ description: "Sort field: email, name, createdOn" })),
        sortOrder: t.Optional(t.String({ description: "ASC or DESC" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, email, name, campaignId, sortBy, sortOrder } = (input ??
        {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (limit) qs.perPage = limit;
      if (email) qs["query[email]"] = email;
      if (name) qs["query[name]"] = name;
      if (campaignId) qs["query[campaignId]"] = campaignId;
      if (sortBy) qs[`sort[${sortBy}]`] = sortOrder ?? "ASC";
      return apiRequest(ctx, "GET", "contacts", undefined, qs);
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        name: t.Optional(t.String({ description: "New name" })),
        campaignId: t.Optional(t.String({ description: "Move to campaign" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Tags as [{tagId}]" })),
        customFieldValues: t.Optional(t.Array(t.Unknown(), { description: "Custom fields as [{customFieldId, value: [values]}]" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, name, campaignId, tags, customFieldValues } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (name) body.name = name;
      if (campaignId) body.campaign = { campaignId };
      if (tags) body.tags = tags;
      if (customFieldValues) body.customFieldValues = customFieldValues;
      return apiRequest(
        ctx,
        "POST",
        `contacts/${pathSegment(contactId)}`,
        body,
      );
    },
  });

  rl.registerAction("contact.delete", {
    access: "write",
    description: "Delete a contact",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        messageId: t.Optional(t.String({ description: "ID of removal confirmation message" })),
        ipAddress: t.Optional(t.String({ description: "IP address for GDPR consent" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, messageId, ipAddress } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (messageId) qs.messageId = messageId;
      if (ipAddress) qs.ipAddress = ipAddress;
      await apiRequest(
        ctx,
        "DELETE",
        `contacts/${pathSegment(contactId)}`,
        undefined,
        qs,
      );
      return { success: true };
    },
  });
}
