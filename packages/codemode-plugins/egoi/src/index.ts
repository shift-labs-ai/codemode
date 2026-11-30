import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { egoiCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, egoiCredential, "egoi", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

async function paginate(
  ctx: ActionContext,
  endpoint: string,
  qs: Record<string, unknown> = {},
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  qs.offset = 0;
  qs.count = 500;
  let data: unknown[];
  do {
    const res = (await apiRequest(
      ctx,
      "GET",
      endpoint,
      undefined,
      qs,
    )) as Record<string, unknown>;
    data = (res.items as unknown[]) ?? [];
    results.push(...data);
    (qs.offset as number) += qs.count as number;
    if (limit && results.length >= limit) break;
  } while (data.length > 0);
  return limit ? results.slice(0, limit) : results;
}

export default function egoi(rl: CodemodePluginAPI) {
  rl.setName("egoi");
  rl.setVersion("0.1.0");
  rl.setCredential(egoiCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "E-goi API key",
      env: "EGOI_API_KEY",
    },
  });

  rl.registerAction("contact.create", {
    access: "write",
    description: "Create a contact in a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        email: t.String({ description: "Email address" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        cellphone: t.Optional(t.String({ description: "Cellphone" })),
        birthDate: t.Optional(t.String({ description: "Birth date (YYYY-MM-DD)" })),
        status: t.Optional(t.String({ description: "Status: active, inactive, unconfirmed, removed" })),
        tagIds: t.Optional(t.Array(t.Unknown(), { description: "Tag IDs to attach" })),
        extraFields: t.Optional(t.Array(t.Unknown(), { description: "Extra fields as [{field_id, value}]" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        listId,
        email,
        firstName,
        lastName,
        cellphone,
        birthDate,
        status,
        tagIds,
        extraFields,
      } = input as Record<string, unknown>;
      const base: Record<string, unknown> = { email };
      if (firstName) base.first_name = firstName;
      if (lastName) base.last_name = lastName;
      if (cellphone) base.cellphone = cellphone;
      if (birthDate) base.birth_date = birthDate;
      if (status) base.status = status;
      const body: Record<string, unknown> = { base, extra: extraFields ?? [] };
      const data = (await apiRequest(
        ctx,
        "POST",
        `lists/${pathSegment(listId)}/contacts`,
        body,
      )) as Record<string, unknown>;
      const contactId = data.contact_id;
      if (tagIds && Array.isArray(tagIds)) {
        for (const tag of tagIds) {
          await apiRequest(
            ctx,
            "POST",
            `lists/${pathSegment(listId)}/contacts/actions/attach-tag`,
            {
              tag_id: tag,
              contacts: [contactId],
            },
          );
        }
      }
      return apiRequest(
        ctx,
        "GET",
        `lists/${pathSegment(listId)}/contacts/${pathSegment(contactId)}`,
      );
    },
  });

  rl.registerAction("contact.get", {
    access: "read",
    description: "Get a contact by ID or email",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        contactId: t.Optional(t.String({ description: "Contact ID" })),
        email: t.Optional(t.String({ description: "Email (alternative to contactId)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, contactId, email } = (input ?? {}) as Record<
        string,
        unknown
      >;
      if (contactId)
        return apiRequest(
          ctx,
          "GET",
          `lists/${pathSegment(listId)}/contacts/${pathSegment(contactId)}`,
        );
      if (email)
        return apiRequest(
          ctx,
          "GET",
          `lists/${pathSegment(listId)}/contacts`,
          undefined,
          { email: email as string },
        );
      throw new Error("Provide either contactId or email");
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List contacts in a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, limit } = (input ?? {}) as Record<string, unknown>;
      return paginate(
        ctx,
        `lists/${pathSegment(listId)}/contacts`,
        {},
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        contactId: t.String({ description: "Contact ID" }),
        email: t.Optional(t.String({ description: "New email" })),
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        cellphone: t.Optional(t.String({ description: "Cellphone" })),
        birthDate: t.Optional(t.String({ description: "Birth date (YYYY-MM-DD)" })),
        status: t.Optional(t.String({ description: "Status" })),
        tagIds: t.Optional(t.Array(t.Unknown(), { description: "Tag IDs to attach" })),
        extraFields: t.Optional(t.Array(t.Unknown(), { description: "Extra fields as [{field_id, value}]" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        listId,
        contactId,
        email,
        firstName,
        lastName,
        cellphone,
        birthDate,
        status,
        tagIds,
        extraFields,
      } = input as Record<string, unknown>;
      const base: Record<string, unknown> = {};
      if (email) base.email = email;
      if (firstName) base.first_name = firstName;
      if (lastName) base.last_name = lastName;
      if (cellphone) base.cellphone = cellphone;
      if (birthDate) base.birth_date = birthDate;
      if (status) base.status = status;
      const body: Record<string, unknown> = { base, extra: extraFields ?? [] };
      await apiRequest(
        ctx,
        "PATCH",
        `lists/${pathSegment(listId)}/contacts/${pathSegment(contactId)}`,
        body,
      );
      if (tagIds && Array.isArray(tagIds)) {
        for (const tag of tagIds) {
          await apiRequest(
            ctx,
            "POST",
            `lists/${pathSegment(listId)}/contacts/actions/attach-tag`,
            {
              tag_id: tag,
              contacts: [contactId],
            },
          );
        }
      }
      return apiRequest(
        ctx,
        "GET",
        `lists/${pathSegment(listId)}/contacts/${pathSegment(contactId)}`,
      );
    },
  });
}
