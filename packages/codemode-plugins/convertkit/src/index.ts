import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { convertkitCredential } from "./credentials.js";
import * as t from "typebox";

/** Every write carries a JSON body, the one the API secret travels in. */
function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, convertkitCredential, "convertkit", {
    target: "api",
    path,
    method,
    query,
    ...(method === "POST" || method === "PUT" ? { json: body ?? {} } : {}),
  });
}

export default function convertkit(rl: CodemodePluginAPI) {
  rl.setName("convertkit");
  rl.setVersion("0.1.0");
  rl.setCredential(convertkitCredential);

  rl.setConnectionSchema({
    apiSecret: {
      type: "string",
      required: true,
      description: "ConvertKit API secret",
      env: "CONVERTKIT_API_SECRET",
    },
  });

  // ── Custom Field ────────────────────────────────────

  rl.registerAction("customField.create", {
    access: "write",
    description: "Create a custom field",
    inputSchema: t.Object(
      {
        label: t.String({ description: "Field label" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { label } = input as { label: string };
      return apiRequest(ctx, "POST", "custom_fields", { label });
    },
  });

  rl.registerAction("customField.get", {
    access: "read",
    description: "Get a custom field",
    inputSchema: t.Object(
      {
        id: t.String({ description: "Field ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `custom_fields/${pathSegment((input as { id: string }).id)}`,
      );
    },
  });

  rl.registerAction("customField.list", {
    access: "read",
    description: "List custom fields",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "GET", "custom_fields")) as Record<
        string,
        unknown
      >;
      const fields = (data.custom_fields as unknown[]) ?? [];
      const { limit } = (input ?? {}) as { limit?: number };
      if (limit) return fields.slice(0, limit);
      return fields;
    },
  });

  rl.registerAction("customField.update", {
    access: "write",
    description: "Update a custom field label",
    inputSchema: t.Object(
      {
        id: t.String({ description: "Field ID" }),
        label: t.String({ description: "New label" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, label } = input as { id: string; label: string };
      await apiRequest(ctx, "PUT", `custom_fields/${pathSegment(id)}`, {
        label,
      });
      return { success: true };
    },
  });

  rl.registerAction("customField.delete", {
    access: "write",
    description: "Delete a custom field",
    inputSchema: t.Object(
      {
        id: t.String({ description: "Field ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "DELETE",
        `custom_fields/${pathSegment((input as { id: string }).id)}`,
      );
    },
  });

  // ── Form ────────────────────────────────────────────

  rl.registerAction("form.addSubscriber", {
    access: "write",
    description: "Add a subscriber to a form",
    inputSchema: t.Object(
      {
        formId: t.String({ description: "Form ID" }),
        email: t.String({ description: "Subscriber email" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Tag IDs to add" })),
        fields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom field key-value pairs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, email, firstName, tags, fields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { email };
      if (firstName) body.first_name = firstName;
      if (tags) body.tags = tags;
      if (fields) body.fields = fields;
      const data = (await apiRequest(
        ctx,
        "POST",
        `forms/${pathSegment(formId)}/subscribe`,
        body,
      )) as Record<string, unknown>;
      return data.subscription;
    },
  });

  rl.registerAction("form.list", {
    access: "read",
    description: "List forms",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "GET", "forms")) as Record<
        string,
        unknown
      >;
      const forms = (data.forms as unknown[]) ?? [];
      const { limit } = (input ?? {}) as { limit?: number };
      if (limit) return forms.slice(0, limit);
      return forms;
    },
  });

  rl.registerAction("form.getSubscriptions", {
    access: "read",
    description: "List subscriptions for a form",
    inputSchema: t.Object(
      {
        formId: t.String({ description: "Form ID" }),
        subscriberState: t.Optional(t.String({ description: "Filter: active, cancelled" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { formId, subscriberState, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (subscriberState) qs.subscriber_state = subscriberState;
      const data = (await apiRequest(
        ctx,
        "GET",
        `forms/${pathSegment(formId)}/subscriptions`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      const subs = (data.subscriptions as unknown[]) ?? [];
      if (limit) return subs.slice(0, limit as number);
      return subs;
    },
  });

  // ── Sequence ────────────────────────────────────────

  rl.registerAction("sequence.addSubscriber", {
    access: "write",
    description: "Add a subscriber to a sequence",
    inputSchema: t.Object(
      {
        sequenceId: t.String({ description: "Sequence ID" }),
        email: t.String({ description: "Subscriber email" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Tag IDs" })),
        fields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom fields" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sequenceId, email, firstName, tags, fields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { email };
      if (firstName) body.first_name = firstName;
      if (tags) body.tags = tags;
      if (fields) body.fields = fields;
      const data = (await apiRequest(
        ctx,
        "POST",
        `sequences/${pathSegment(sequenceId)}/subscribe`,
        body,
      )) as Record<string, unknown>;
      return data.subscription;
    },
  });

  rl.registerAction("sequence.list", {
    access: "read",
    description: "List sequences",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "GET", "sequences")) as Record<
        string,
        unknown
      >;
      const courses = (data.courses as unknown[]) ?? [];
      const { limit } = (input ?? {}) as { limit?: number };
      if (limit) return courses.slice(0, limit);
      return courses;
    },
  });

  rl.registerAction("sequence.getSubscriptions", {
    access: "read",
    description: "List subscriptions for a sequence",
    inputSchema: t.Object(
      {
        sequenceId: t.String({ description: "Sequence ID" }),
        subscriberState: t.Optional(t.String({ description: "Filter: active, cancelled" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sequenceId, subscriberState, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (subscriberState) qs.subscriber_state = subscriberState;
      const data = (await apiRequest(
        ctx,
        "GET",
        `sequences/${pathSegment(sequenceId)}/subscriptions`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      const subs = (data.subscriptions as unknown[]) ?? [];
      if (limit) return subs.slice(0, limit as number);
      return subs;
    },
  });

  // ── Tag ─────────────────────────────────────────────

  rl.registerAction("tag.create", {
    access: "write",
    description: "Create one or more tags",
    inputSchema: t.Object(
      {
        names: t.String({ description: "Comma-separated tag names" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { names } = input as { names: string };
      const tag = names.split(",").map((n) => ({ name: n.trim() }));
      return apiRequest(ctx, "POST", "tags", { tag });
    },
  });

  rl.registerAction("tag.list", {
    access: "read",
    description: "List tags",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "GET", "tags")) as Record<
        string,
        unknown
      >;
      const tags = (data.tags as unknown[]) ?? [];
      const { limit } = (input ?? {}) as { limit?: number };
      if (limit) return tags.slice(0, limit);
      return tags;
    },
  });

  // ── Tag Subscriber ──────────────────────────────────

  rl.registerAction("tagSubscriber.add", {
    access: "write",
    description: "Tag a subscriber",
    inputSchema: t.Object(
      {
        tagId: t.String({ description: "Tag ID" }),
        email: t.String({ description: "Subscriber email" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        fields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom fields" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tagId, email, firstName, fields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { email };
      if (firstName) body.first_name = firstName;
      if (fields) body.fields = fields;
      const data = (await apiRequest(
        ctx,
        "POST",
        `tags/${pathSegment(tagId)}/subscribe`,
        body,
      )) as Record<string, unknown>;
      return data.subscription;
    },
  });

  rl.registerAction("tagSubscriber.list", {
    access: "read",
    description: "List subscribers for a tag",
    inputSchema: t.Object(
      {
        tagId: t.String({ description: "Tag ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tagId, limit } = input as { tagId: string; limit?: number };
      const data = (await apiRequest(
        ctx,
        "GET",
        `tags/${pathSegment(tagId)}/subscriptions`,
      )) as Record<string, unknown>;
      const subs = (data.subscriptions as unknown[]) ?? [];
      if (limit) return subs.slice(0, limit);
      return subs;
    },
  });

  rl.registerAction("tagSubscriber.remove", {
    access: "write",
    description: "Remove a tag from a subscriber",
    inputSchema: t.Object(
      {
        tagId: t.String({ description: "Tag ID" }),
        email: t.String({ description: "Subscriber email" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tagId, email } = input as { tagId: string; email: string };
      return apiRequest(ctx, "POST", `tags/${pathSegment(tagId)}/unsubscribe`, {
        email,
      });
    },
  });
}
