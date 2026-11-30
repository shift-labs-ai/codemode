import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { driftCredential } from "./credentials.js";
import * as t from "typebox";

async function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, driftCredential, "drift", {
    target: "api",
    path: endpoint,
    method,
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

export default function drift(rl: CodemodePluginAPI) {
  rl.setName("drift");
  rl.setVersion("0.1.0");
  rl.setCredential(driftCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Drift API access token",
      env: "DRIFT_ACCESS_TOKEN",
    },
  });

  rl.registerAction("contact.create", {
    access: "write",
    description: "Create a contact",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Email address" }),
        name: t.Optional(t.String({ description: "Full name" })),
        phone: t.Optional(t.String({ description: "Phone number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { email, name, phone } = input as Record<string, unknown>;
      const attrs: Record<string, unknown> = { email };
      if (name) attrs.name = name;
      if (phone) attrs.phone = phone;
      const data = (await apiRequest(ctx, "POST", "contacts", {
        attributes: attrs,
      })) as Record<string, unknown>;
      return data.data;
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
      const data = (await apiRequest(
        ctx,
        "GET",
        `contacts/${pathSegment((input as { contactId: string }).contactId)}`,
      )) as Record<string, unknown>;
      return data.data;
    },
  });

  rl.registerAction("contact.update", {
    access: "write",
    description: "Update a contact",
    inputSchema: t.Object(
      {
        contactId: t.String({ description: "Contact ID" }),
        email: t.Optional(t.String({ description: "New email" })),
        name: t.Optional(t.String({ description: "New name" })),
        phone: t.Optional(t.String({ description: "New phone" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactId, email, name, phone } = input as Record<
        string,
        unknown
      >;
      const attrs: Record<string, unknown> = {};
      if (email) attrs.email = email;
      if (name) attrs.name = name;
      if (phone) attrs.phone = phone;
      const data = (await apiRequest(
        ctx,
        "PATCH",
        `contacts/${pathSegment(contactId)}`,
        { attributes: attrs },
      )) as Record<string, unknown>;
      return data.data;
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
      await apiRequest(
        ctx,
        "DELETE",
        `contacts/${pathSegment((input as { contactId: string }).contactId)}`,
      );
      return { success: true };
    },
  });

  rl.registerAction("contact.getCustomAttributes", {
    access: "read",
    description: "List all custom contact attributes",
    async execute(_input, ctx) {
      const data = (await apiRequest(
        ctx,
        "GET",
        "contacts/attributes",
      )) as Record<string, unknown>;
      return (data.data as Record<string, unknown>).properties;
    },
  });
}
