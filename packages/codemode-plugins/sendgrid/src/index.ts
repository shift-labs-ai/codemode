import {
  type ActionContext,
  AuthError,
  credentialOk,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { sendgridCredential } from "./credentials.js";
import * as t from "typebox";

/** A JSON request whose response headers stay readable (mail.send's x-message-id). */
async function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: unknown,
  qs?: Record<string, unknown>,
): Promise<{ data: unknown; headers: Record<string, string> }> {
  const res = await credentialOk(ctx, sendgridCredential, "sendgrid", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    ...(body !== undefined ? { json: body } : {}),
  });
  const text = await res.text();
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    headers[k] = v;
  });
  try {
    return { data: text ? JSON.parse(text) : {}, headers };
  } catch {
    throw new AuthError("invalid_response");
  }
}

export default function sendgrid(rl: CodemodePluginAPI) {
  rl.setName("sendgrid");
  rl.setVersion("0.1.0");
  rl.setCredential(sendgridCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "SendGrid API key",
      env: "SENDGRID_API_KEY",
    },
  });

  // ── Mail ────────────────────────────────────────────

  rl.registerAction("mail.send", {
    access: "write",
    description: "Send an email via SendGrid",
    inputSchema: t.Object(
      {
        to: t.String({ description: "Recipient email(s), comma-separated" }),
        from: t.String({ description: "Sender email" }),
        fromName: t.Optional(t.String()),
        subject: t.String(),
        contentType: t.Optional(t.String({ description: "text/plain or text/html (default text/plain)" })),
        content: t.String({ description: "Email body" }),
        cc: t.Optional(t.String({ description: "CC emails, comma-separated" })),
        bcc: t.Optional(t.String({ description: "BCC emails, comma-separated" })),
        replyTo: t.Optional(t.String()),
        templateId: t.Optional(t.String({ description: "Dynamic template ID (overrides subject/content)" })),
        dynamicTemplateData: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Template variables" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const toList = (p.to as string)
        .split(",")
        .map((e) => ({ email: e.trim() }));
      const personalization: Record<string, unknown> = { to: toList };
      const body: Record<string, unknown> = {
        personalizations: [personalization],
        from: { email: (p.from as string).trim(), name: p.fromName },
      };
      if (p.templateId) {
        body.template_id = p.templateId;
        if (p.dynamicTemplateData)
          personalization.dynamic_template_data = p.dynamicTemplateData;
      } else {
        personalization.subject = p.subject;
        body.content = [
          { type: (p.contentType as string) ?? "text/plain", value: p.content },
        ];
      }
      if (p.cc)
        personalization.cc = (p.cc as string)
          .split(",")
          .map((e) => ({ email: e.trim() }));
      if (p.bcc)
        personalization.bcc = (p.bcc as string)
          .split(",")
          .map((e) => ({ email: e.trim() }));
      if (p.replyTo)
        body.reply_to_list = (p.replyTo as string)
          .split(",")
          .map((e) => ({ email: e.trim() }));
      const { headers } = await apiRequest(ctx, "POST", "mail/send", body);
      return { messageId: headers["x-message-id"] ?? null };
    },
  });

  // ── Contact ─────────────────────────────────────────

  rl.registerAction("contact.get", {
    access: "read",
    description: "Get a contact by ID or email",
    inputSchema: t.Object(
      {
        contactId: t.Optional(t.String()),
        email: t.Optional(t.String({ description: "Email (searches if no contactId)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      if (p.contactId) {
        const { data } = await apiRequest(
          ctx,
          "GET",
          `marketing/contacts/${pathSegment(p.contactId)}`,
        );
        return data;
      }
      // SGQL has no escape for a quote inside a string literal.
      const email = String(p.email ?? "");
      if (email.includes("'"))
        throw new Error("sendgrid: email cannot contain a single quote");
      const { data } = await apiRequest(
        ctx,
        "POST",
        "marketing/contacts/search",
        { query: `email LIKE '${email}'` },
      );
      const result = (data as Record<string, unknown>).result as unknown[];
      return result?.[0];
    },
  });

  rl.registerAction("contact.list", {
    access: "read",
    description: "List contacts (optionally with SGQL query)",
    inputSchema: t.Object(
      {
        query: t.Optional(t.String({ description: "SGQL query filter" })),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      let endpoint = "marketing/contacts";
      let method: HttpMethod = "GET";
      const body: Record<string, unknown> = {};
      if (p.query) {
        endpoint = "marketing/contacts/search";
        method = "POST";
        body.query = p.query;
      }
      const { data } = await apiRequest(
        ctx,
        method,
        endpoint,
        Object.keys(body).length ? body : undefined,
      );
      let result = ((data as Record<string, unknown>).result ??
        []) as unknown[];
      if (p.limit) result = result.slice(0, p.limit as number);
      return result;
    },
  });

  rl.registerAction("contact.upsert", {
    access: "write",
    description: "Create or update contacts",
    inputSchema: t.Object(
      {
        contacts: t.Array(t.Unknown(), { description: "Array of contact objects [{email, first_name?, last_name?, ...}]" }),
        listIds: t.Optional(t.Array(t.Unknown(), { description: "Array of list IDs to add contacts to" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { contacts: p.contacts };
      if (p.listIds) body.list_ids = p.listIds;
      const { data } = await apiRequest(ctx, "PUT", "marketing/contacts", body);
      return data;
    },
  });

  rl.registerAction("contact.delete", {
    access: "write",
    description: "Delete contacts by IDs",
    inputSchema: t.Object(
      {
        ids: t.String({ description: "Comma-separated contact IDs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { ids } = input as Record<string, unknown>;
      const { data } = await apiRequest(
        ctx,
        "DELETE",
        "marketing/contacts",
        undefined,
        { ids },
      );
      return data;
    },
  });

  // ── List ────────────────────────────────────────────

  rl.registerAction("list.create", {
    access: "write",
    description: "Create a contact list",
    inputSchema: t.Object(
      {
        name: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { data } = await apiRequest(ctx, "POST", "marketing/lists", {
        name: (input as Record<string, unknown>).name,
      });
      return data;
    },
  });

  rl.registerAction("list.get", {
    access: "read",
    description: "Get a list by ID",
    inputSchema: t.Object(
      {
        listId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { data } = await apiRequest(
        ctx,
        "GET",
        `marketing/lists/${pathSegment((input as Record<string, unknown>).listId)}`,
      );
      return data;
    },
  });

  rl.registerAction("list.list", {
    access: "read",
    description: "List all contact lists",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { data } = await apiRequest(ctx, "GET", "marketing/lists");
      let result = ((data as Record<string, unknown>).result ??
        []) as unknown[];
      if ((input as Record<string, unknown>)?.limit)
        result = result.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return result;
    },
  });

  rl.registerAction("list.update", {
    access: "write",
    description: "Update a list name",
    inputSchema: t.Object(
      {
        listId: t.String(),
        name: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const { data } = await apiRequest(
        ctx,
        "PATCH",
        `marketing/lists/${pathSegment(p.listId)}`,
        { name: p.name },
      );
      return data;
    },
  });

  rl.registerAction("list.delete", {
    access: "write",
    description: "Delete a list",
    inputSchema: t.Object(
      {
        listId: t.String(),
        deleteContacts: t.Optional(t.Boolean({ description: "Also delete contacts in list" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      await apiRequest(
        ctx,
        "DELETE",
        `marketing/lists/${pathSegment(p.listId)}`,
        undefined,
        { delete_contacts: p.deleteContacts ? "true" : "false" },
      );
      return { success: true };
    },
  });
}
