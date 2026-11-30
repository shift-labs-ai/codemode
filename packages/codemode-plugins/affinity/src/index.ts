import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { affinityCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, affinityCredential, "affinity", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

async function paginateAll(
  ctx: ActionContext,
  path: string,
  dataKey: string,
  limit?: number,
  extraQuery?: Record<string, unknown>,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let pageToken: string | undefined;

  while (true) {
    const qs: Record<string, unknown> = { ...extraQuery, page_size: 500 };
    if (pageToken) qs.page_token = pageToken;

    const data = (await apiRequest(ctx, "GET", path, undefined, qs)) as Record<
      string,
      unknown
    >;
    const items = (data[dataKey] as unknown[]) ?? [];
    results.push(...items);

    if (limit && results.length >= limit) return results.slice(0, limit);

    pageToken = data.page_token as string | undefined;
    if (!pageToken) break;
  }

  return results;
}

export default function affinity(rl: CodemodePluginAPI) {
  rl.setName("affinity");
  rl.setVersion("0.1.0");
  rl.setCredential(affinityCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Affinity API key",
      env: "AFFINITY_API_KEY",
    },
  });

  // ── List ────────────────────────────────────────────

  rl.registerAction("list.get", {
    access: "read",
    description: "Get a specific list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId } = input as { listId: string };
      return apiRequest(ctx, "GET", `lists/${pathSegment(listId)}`);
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
      const { limit } = (input as { limit?: number }) ?? {};
      const data = (await apiRequest(ctx, "GET", "lists")) as unknown[];
      if (limit) return data.slice(0, limit);
      return data;
    },
  });

  // ── List Entry ──────────────────────────────────────

  rl.registerAction("listEntry.create", {
    access: "write",
    description: "Create a new list entry",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        entityId: t.Number({ description: "Entity ID to add" }),
        fields: t.Optional(
          t.Record(t.String(), t.Unknown(), {
            description:
              "Other Affinity list entry fields by their API names (e.g. creator_id), sent as given",
          }),
        ),
      },
      { additionalProperties: false },
    ),
    async execute({ listId, entityId, fields }, ctx) {
      return apiRequest(
        ctx,
        "POST",
        `lists/${pathSegment(listId)}/list-entries`,
        { ...fields, entity_id: entityId },
      );
    },
  });

  rl.registerAction("listEntry.get", {
    access: "read",
    description: "Get a specific list entry",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        listEntryId: t.String({ description: "List Entry ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, listEntryId } = input as {
        listId: string;
        listEntryId: string;
      };
      return apiRequest(
        ctx,
        "GET",
        `lists/${pathSegment(listId)}/list-entries/${pathSegment(listEntryId)}`,
      );
    },
  });

  rl.registerAction("listEntry.list", {
    access: "read",
    description: "List all entries in a list",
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
        `lists/${pathSegment(listId)}/list-entries`,
        "list_entries",
        limit,
      );
    },
  });

  rl.registerAction("listEntry.delete", {
    access: "write",
    description: "Delete a list entry",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        listEntryId: t.String({ description: "List Entry ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, listEntryId } = input as {
        listId: string;
        listEntryId: string;
      };
      return apiRequest(
        ctx,
        "DELETE",
        `lists/${pathSegment(listId)}/list-entries/${pathSegment(listEntryId)}`,
      );
    },
  });

  // ── Person ──────────────────────────────────────────

  rl.registerAction("person.create", {
    access: "write",
    description: "Create a new person",
    inputSchema: t.Object(
      {
        firstName: t.String({ description: "First name" }),
        lastName: t.String({ description: "Last name" }),
        emails: t.Array(t.Unknown(), { description: "Array of email addresses" }),
        organizationIds: t.Optional(t.Array(t.Unknown(), { description: "Array of organization IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { firstName, lastName, emails, organizationIds } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {
        first_name: firstName,
        last_name: lastName,
        emails,
      };
      if (organizationIds) body.organization_ids = organizationIds;
      return apiRequest(ctx, "POST", "persons", body);
    },
  });

  rl.registerAction("person.get", {
    access: "read",
    description: "Get a specific person",
    inputSchema: t.Object(
      {
        personId: t.String({ description: "Person ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { personId } = input as { personId: string };
      return apiRequest(ctx, "GET", `persons/${pathSegment(personId)}`);
    },
  });

  rl.registerAction("person.list", {
    access: "read",
    description: "Search/list persons",
    inputSchema: t.Object(
      {
        term: t.Optional(t.String({ description: "Search term" })),
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { term, limit } =
        (input as { term?: string; limit?: number }) ?? {};
      return paginateAll(
        ctx,
        "persons",
        "persons",
        limit,
        term ? { term } : undefined,
      );
    },
  });

  rl.registerAction("person.update", {
    access: "write",
    description: "Update a person",
    inputSchema: t.Object(
      {
        personId: t.String({ description: "Person ID" }),
        emails: t.Array(t.Unknown(), { description: "Array of email addresses" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        organizationIds: t.Optional(t.Array(t.Unknown(), { description: "Array of organization IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { personId, firstName, lastName, emails, organizationIds } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { emails };
      if (firstName) body.first_name = firstName;
      if (lastName) body.last_name = lastName;
      if (organizationIds) body.organization_ids = organizationIds;
      return apiRequest(ctx, "PUT", `persons/${pathSegment(personId)}`, body);
    },
  });

  rl.registerAction("person.delete", {
    access: "write",
    description: "Delete a person",
    inputSchema: t.Object(
      {
        personId: t.String({ description: "Person ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { personId } = input as { personId: string };
      return apiRequest(ctx, "DELETE", `persons/${pathSegment(personId)}`);
    },
  });

  // ── Organization ────────────────────────────────────

  rl.registerAction("organization.create", {
    access: "write",
    description: "Create a new organization",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Organization name" }),
        domain: t.String({ description: "Organization domain" }),
        personIds: t.Optional(t.Array(t.Unknown(), { description: "Array of person IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, domain, personIds } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { name, domain };
      if (personIds) body.person_ids = personIds;
      return apiRequest(ctx, "POST", "organizations", body);
    },
  });

  rl.registerAction("organization.get", {
    access: "read",
    description: "Get a specific organization",
    inputSchema: t.Object(
      {
        organizationId: t.String({ description: "Organization ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organizationId } = input as { organizationId: string };
      return apiRequest(
        ctx,
        "GET",
        `organizations/${pathSegment(organizationId)}`,
      );
    },
  });

  rl.registerAction("organization.list", {
    access: "read",
    description: "Search/list organizations",
    inputSchema: t.Object(
      {
        term: t.Optional(t.String({ description: "Search term" })),
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { term, limit } =
        (input as { term?: string; limit?: number }) ?? {};
      return paginateAll(
        ctx,
        "organizations",
        "organizations",
        limit,
        term ? { term } : undefined,
      );
    },
  });

  rl.registerAction("organization.update", {
    access: "write",
    description: "Update an organization",
    inputSchema: t.Object(
      {
        organizationId: t.String({ description: "Organization ID" }),
        name: t.Optional(t.String({ description: "Organization name" })),
        domain: t.Optional(t.String({ description: "Organization domain" })),
        personIds: t.Optional(t.Array(t.Unknown(), { description: "Array of person IDs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organizationId, name, domain, personIds } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (name) body.name = name;
      if (domain) body.domain = domain;
      if (personIds) body.person_ids = personIds;
      return apiRequest(
        ctx,
        "PUT",
        `organizations/${pathSegment(organizationId)}`,
        body,
      );
    },
  });

  rl.registerAction("organization.delete", {
    access: "write",
    description: "Delete an organization",
    inputSchema: t.Object(
      {
        organizationId: t.String({ description: "Organization ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organizationId } = input as { organizationId: string };
      return apiRequest(
        ctx,
        "DELETE",
        `organizations/${pathSegment(organizationId)}`,
      );
    },
  });
}
