import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { hubspotCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, hubspotCredential, "hubspot", {
    target: "api",
    path,
    method,
    query,
    ...(body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? { json: body }
      : {}),
  });
}

export default function hubspot(rl: CodemodePluginAPI) {
  rl.setName("hubspot");
  rl.setVersion("0.1.0");

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "HubSpot private app access token",
      env: "HUBSPOT_ACCESS_TOKEN",
    },
  });

  rl.setCredential(hubspotCredential);

  // Helper for CRM objects (contacts, companies, deals, tickets)
  function registerCrmObject(resource: string, objectType: string) {
    rl.registerAction(`${resource}.create`, {
      access: "write",
      description: `Create a ${resource}`,
      inputSchema: t.Object(
        {
          properties: t.Record(t.String(), t.Unknown(), { description: "Properties as key-value pairs" }),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        return apiRequest(ctx, "POST", `crm/v3/objects/${objectType}`, {
          properties: (input as { properties: Record<string, unknown> })
            .properties,
        });
      },
    });
    rl.registerAction(`${resource}.get`, {
      access: "read",
      description: `Get a ${resource}`,
      inputSchema: t.Object(
        {
          id: t.String({ description: `${resource} ID` }),
          properties: t.Optional(t.Array(t.Unknown(), { description: "Properties to return" })),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        const { id, properties } = input as Record<string, unknown>;
        const qs: Record<string, unknown> = {};
        if (properties && Array.isArray(properties))
          qs.properties = (properties as string[]).join(",");
        return apiRequest(
          ctx,
          "GET",
          `crm/v3/objects/${objectType}/${pathSegment(id)}`,
          undefined,
          qs,
        );
      },
    });
    rl.registerAction(`${resource}.list`, {
      access: "read",
      description: `List ${resource}s`,
      inputSchema: t.Object(
        {
          limit: t.Optional(t.Number({ description: "Max results (max 100)" })),
          after: t.Optional(t.String({ description: "Pagination cursor" })),
          properties: t.Optional(t.Array(t.Unknown(), { description: "Properties to return" })),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        const { limit, after, properties } = (input ?? {}) as Record<
          string,
          unknown
        >;
        const qs: Record<string, unknown> = {};
        if (limit) qs.limit = limit;
        if (after) qs.after = after;
        if (properties && Array.isArray(properties))
          qs.properties = (properties as string[]).join(",");
        return apiRequest(
          ctx,
          "GET",
          `crm/v3/objects/${objectType}`,
          undefined,
          qs,
        );
      },
    });
    rl.registerAction(`${resource}.update`, {
      access: "write",
      description: `Update a ${resource}`,
      inputSchema: t.Object(
        {
          id: t.String({ description: `${resource} ID` }),
          properties: t.Record(t.String(), t.Unknown(), { description: "Properties to update" }),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        const { id, properties } = input as {
          id: string;
          properties: Record<string, unknown>;
        };
        return apiRequest(
          ctx,
          "PATCH",
          `crm/v3/objects/${objectType}/${pathSegment(id)}`,
          { properties },
        );
      },
    });
    rl.registerAction(`${resource}.delete`, {
      access: "write",
      description: `Delete a ${resource}`,
      inputSchema: t.Object(
        {
          id: t.String({ description: `${resource} ID` }),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        await apiRequest(
          ctx,
          "DELETE",
          `crm/v3/objects/${objectType}/${pathSegment((input as { id: string }).id)}`,
        );
        return { success: true };
      },
    });
    rl.registerAction(`${resource}.search`, {
      access: "read",
      description: `Search ${resource}s`,
      inputSchema: t.Object(
        {
          filterGroups: t.Array(t.Unknown(), { description: "Filter groups [{filters: [{propertyName, operator, value}]}]" }),
          properties: t.Optional(t.Array(t.Unknown(), { description: "Properties to return" })),
          limit: t.Optional(t.Number({ description: "Max results" })),
          after: t.Optional(t.String({ description: "Pagination" })),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        const { filterGroups, properties, limit, after } = input as Record<
          string,
          unknown
        >;
        const body: Record<string, unknown> = { filterGroups };
        if (properties) body.properties = properties;
        if (limit) body.limit = limit;
        if (after) body.after = after;
        return apiRequest(
          ctx,
          "POST",
          `crm/v3/objects/${objectType}/search`,
          body,
        );
      },
    });
  }

  registerCrmObject("contact", "contacts");
  registerCrmObject("company", "companies");
  registerCrmObject("deal", "deals");
  registerCrmObject("ticket", "tickets");

  // ── Contact List ────────────────────────────────────

  rl.registerAction("contactList.addContacts", {
    access: "write",
    description: "Add contacts to a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        contactIds: t.Array(t.Unknown(), { description: "Array of contact IDs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, contactIds } = input as {
        listId: string;
        contactIds: number[];
      };
      return apiRequest(
        ctx,
        "POST",
        `contacts/v1/lists/${pathSegment(listId)}/add`,
        {
          vids: contactIds,
        },
      );
    },
  });

  rl.registerAction("contactList.removeContacts", {
    access: "write",
    description: "Remove contacts from a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        contactIds: t.Array(t.Unknown(), { description: "Array of contact IDs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, contactIds } = input as {
        listId: string;
        contactIds: number[];
      };
      return apiRequest(
        ctx,
        "POST",
        `contacts/v1/lists/${pathSegment(listId)}/remove`,
        { vids: contactIds },
      );
    },
  });

  // ── Engagement ──────────────────────────────────────

  rl.registerAction("engagement.create", {
    access: "write",
    description: "Create an engagement (note, email, task, meeting, call)",
    inputSchema: t.Object(
      {
        type: t.String({ description: "NOTE, EMAIL, TASK, MEETING, CALL" }),
        properties: t.Record(t.String(), t.Unknown(), { description: "Engagement metadata" }),
        associations: t.Optional(t.Record(t.String(), t.Unknown(), { description: "{contactIds, companyIds, dealIds, ticketIds}" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { type, properties, associations } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {
        engagement: { type, ...(properties as Record<string, unknown>) },
      };
      if (associations) body.associations = associations;
      return apiRequest(ctx, "POST", "engagements/v1/engagements", body);
    },
  });

  rl.registerAction("engagement.get", {
    access: "read",
    description: "Get an engagement",
    inputSchema: t.Object(
      {
        engagementId: t.String({ description: "Engagement ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `engagements/v1/engagements/${pathSegment((input as { engagementId: string }).engagementId)}`,
      );
    },
  });

  rl.registerAction("engagement.list", {
    access: "read",
    description: "List engagements",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
        offset: t.Optional(t.Number({ description: "Offset" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, offset } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (limit) qs.limit = limit;
      if (offset) qs.offset = offset;
      return apiRequest(
        ctx,
        "GET",
        "engagements/v1/engagements/paged",
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("engagement.delete", {
    access: "write",
    description: "Delete an engagement",
    inputSchema: t.Object(
      {
        engagementId: t.String({ description: "Engagement ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await apiRequest(
        ctx,
        "DELETE",
        `engagements/v1/engagements/${pathSegment((input as { engagementId: string }).engagementId)}`,
      );
      return { success: true };
    },
  });

  // ── Form ────────────────────────────────────────────

  rl.registerAction("form.submit", {
    access: "write",
    description: "Submit a HubSpot form",
    inputSchema: t.Object(
      {
        portalId: t.String({ description: "Portal (Hub) ID" }),
        formId: t.String({ description: "Form GUID" }),
        fields: t.Array(t.Unknown(), { description: "Array of {name, value} objects" }),
        context: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Submission context (hutk, pageUri, pageName)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { portalId, formId, fields, context } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { fields };
      if (context) body.context = context;
      return apiRequest(
        ctx,
        "POST",
        `submissions/v3/integration/secure/submit/${pathSegment(portalId)}/${pathSegment(formId)}`,
        body,
      );
    },
  });

  rl.registerAction("form.getFields", {
    access: "read",
    description: "Get form fields",
    inputSchema: t.Object(
      {
        formId: t.String({ description: "Form GUID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `forms/v2/fields/${pathSegment((input as { formId: string }).formId)}`,
      );
    },
  });
}
