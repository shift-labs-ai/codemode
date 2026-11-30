import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { lonescaleCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, lonescaleCredential, "lonescale", {
    target: "api",
    path,
    method,
    query,
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

export default function lonescale(rl: CodemodePluginAPI) {
  rl.setName("lonescale");
  rl.setVersion("0.1.0");
  rl.setCredential(lonescaleCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "LoneScale API key",
      env: "LONESCALE_API_KEY",
    },
  });

  rl.registerAction("list.create", {
    access: "write",
    description: "Create a new list",
    inputSchema: t.Object(
      {
        name: t.String({ description: "List name" }),
        entity: t.String({ description: "PEOPLE or COMPANY" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, entity } = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", "lists", { name, entity });
    },
  });

  rl.registerAction("list.list", {
    access: "read",
    description: "List all lists, optionally filtered by entity type",
    inputSchema: t.Object(
      {
        entity: t.Optional(t.String({ description: "PEOPLE or COMPANY" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { entity } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (entity) qs.entity = entity;
      return apiRequest(ctx, "GET", "lists", undefined, qs);
    },
  });

  rl.registerAction("item.addPerson", {
    access: "write",
    description: "Add a person (contact) to a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        firstName: t.String(),
        lastName: t.String(),
        fullName: t.Optional(t.String()),
        email: t.Optional(t.String()),
        companyName: t.Optional(t.String()),
        currentPosition: t.Optional(t.String()),
        domain: t.Optional(t.String({ description: "Company domain" })),
        linkedinUrl: t.Optional(t.String()),
        location: t.Optional(t.String()),
        contactId: t.Optional(t.String({ description: "Contact ID from your source" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        listId,
        firstName,
        lastName,
        fullName,
        email,
        companyName,
        currentPosition,
        domain,
        linkedinUrl,
        location,
        contactId,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (firstName) body.first_name = firstName;
      if (lastName) body.last_name = lastName;
      if (fullName) body.full_name = fullName;
      if (email) body.email = email;
      if (companyName) body.company_name = companyName;
      if (currentPosition) body.current_position = currentPosition;
      if (domain) body.domain = domain;
      if (linkedinUrl) body.linkedin_url = linkedinUrl;
      if (location) body.location = location;
      if (contactId) body.contact_id = contactId;
      return apiRequest(ctx, "POST", `lists/${pathSegment(listId)}/item`, body);
    },
  });

  rl.registerAction("item.addCompany", {
    access: "write",
    description: "Add a company to a list",
    inputSchema: t.Object(
      {
        listId: t.String({ description: "List ID" }),
        companyName: t.String(),
        linkedinUrl: t.Optional(t.String()),
        domain: t.Optional(t.String({ description: "Company domain" })),
        location: t.Optional(t.String()),
        contactId: t.Optional(t.String({ description: "Contact ID from your source" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, companyName, linkedinUrl, domain, location, contactId } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (companyName) body.company_name = companyName;
      if (linkedinUrl) body.linkedin_url = linkedinUrl;
      if (domain) body.domain = domain;
      if (location) body.location = location;
      if (contactId) body.contact_id = contactId;
      return apiRequest(ctx, "POST", `lists/${pathSegment(listId)}/item`, body);
    },
  });
}
