import {
  type ActionContext,
  credentialJson,
  credentialRequest,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
  requestFailed,
} from "@shiftlabs/codemode";
import { autopilotCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, autopilotCredential, "autopilot", {
    target: "api",
    path,
    method,
    ...(body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? { json: body }
      : {}),
  });
}

async function paginateAll(
  ctx: ActionContext,
  path: string,
  dataKey: string,
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let currentPath = path;

  while (true) {
    const data = (await apiRequest(ctx, "GET", currentPath)) as Record<
      string,
      unknown
    >;
    const items = (data[dataKey] as unknown[]) ?? [];
    results.push(...items);

    if (limit && results.length >= limit) return results.slice(0, limit);

    const bookmark = data.bookmark as string | undefined;
    if (!bookmark) break;
    currentPath = `${path}/${pathSegment(bookmark)}`;
  }

  return results;
}

export default function autopilot(rl: CodemodePluginAPI) {
  rl.setName("autopilot");
  rl.setVersion("0.1.0");
  rl.setCredential(autopilotCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Autopilot API key",
      env: "AUTOPILOT_API_KEY",
    },
  });

  // ── Contact ─────────────────────────────────────────

  rl.registerAction("contact.upsert", {
    access: "write",
    description: "Create or update a contact",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Contact email" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        company: t.Optional(t.String({ description: "Company" })),
        phone: t.Optional(t.String({ description: "Phone" })),
        listId: t.Optional(t.String({ description: "Add to this list" })),
        newEmail: t.Optional(t.String({ description: "Change email address" })),
        fields: t.Optional(
          t.Record(t.String(), t.Unknown(), {
            description:
              "Other Autopilot contact fields by their API names (e.g. custom, MailingCity), sent as given",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    async execute(
      { email, firstName, lastName, company, phone, listId, newEmail, fields },
      ctx,
    ) {
      const contact: Record<string, unknown> = { ...fields, Email: email };
      if (firstName) contact.FirstName = firstName;
      if (lastName) contact.LastName = lastName;
      if (company) contact.Company = company;
      if (phone) contact.Phone = phone;
      if (listId) contact._autopilot_list = listId;
      if (newEmail) contact._NewEmail = newEmail;
      return apiRequest(ctx, "POST", "contact", { contact });
    },
  });

  rl.registerAction("contact.get", {
    access: "read",
    description: "Get a contact by ID or email",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID or email" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId } = input as { contactId: string };
      return apiRequest(ctx, "GET", `contact/${pathSegment(contactId)}`);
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
      const { limit } = (input ?? {}) as { limit?: number };
      return paginateAll(ctx, "contacts", "contacts", limit);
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
      await apiRequest(ctx, "DELETE", `contact/${pathSegment(contactId)}`);
      return { success: true };
    },
  });

  // ── Contact Journey ─────────────────────────────────

  rl.registerAction("contactJourney.add", {
    access: "write",
    description: "Add a contact to a journey/trigger",
    inputSchema: t.Object(
      {
        triggerId: t.String({ description: "Trigger/journey ID" }),
        contactId: t.String({ description: "Contact ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { triggerId, contactId } = input as {
        triggerId: string;
        contactId: string;
      };
      await apiRequest(
        ctx,
        "POST",
        `trigger/${pathSegment(triggerId)}/contact/${pathSegment(contactId)}`,
      );
      return { success: true };
    },
  });

  // ── Contact List ────────────────────────────────────

  rl.registerAction("contactList.add", {
    access: "write",
    description: "Add a contact to a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        contactId: t.String({ description: "Contact ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, contactId } = input as {
        listId: string;
        contactId: string;
      };
      await apiRequest(
        ctx,
        "POST",
        `list/${pathSegment(listId)}/contact/${pathSegment(contactId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("contactList.remove", {
    access: "write",
    description: "Remove a contact from a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        contactId: t.String({ description: "Contact ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, contactId } = input as {
        listId: string;
        contactId: string;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `list/${pathSegment(listId)}/contact/${pathSegment(contactId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("contactList.exists", {
    access: "read",
    description: "Check if a contact is in a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        contactId: t.String({ description: "Contact ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, contactId } = input as {
        listId: string;
        contactId: string;
      };
      // Membership is the lookup's status: 404 means not in the list; any
      // other failure is reported, not mistaken for an answer.
      const response = await credentialRequest(ctx, autopilotCredential, {
        target: "api",
        path: `list/${pathSegment(listId)}/contact/${pathSegment(contactId)}`,
      });
      if (response.status === 404) return { exists: false };
      if (!response.ok) throw requestFailed("autopilot", response.status);
      return { exists: true };
    },
  });

  rl.registerAction("contactList.list", {
    access: "read",
    description: "List all contacts in a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, limit } = input as { listId: string; limit?: number };
      return paginateAll(
        ctx,
        `list/${pathSegment(listId)}/contacts`,
        "contacts",
        limit,
      );
    },
  });

  // ── List ────────────────────────────────────────────

  rl.registerAction("list.create", {
    access: "write",
    description: "Create a new list",
    inputSchema: t.Object(
      {
        name: t.String({ description: "List name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name } = input as { name: string };
      return apiRequest(ctx, "POST", "list", { name });
    },
  });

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
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await apiRequest(ctx, "GET", "lists")) as {
        lists: unknown[];
      };
      if (limit) return data.lists.slice(0, limit);
      return data.lists;
    },
  });
}
