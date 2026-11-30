import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { mailchimpCredential } from "./credentials.js";
import * as tb from "typebox";

/** One Mailchimp call: every endpoint is a path beneath the account's /3.0/. */
function api(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, mailchimpCredential, "mailchimp", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    ...(body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? { json: body }
      : {}),
  });
}

export default function mailchimp(rl: CodemodePluginAPI) {
  rl.setName("mailchimp");
  rl.setVersion("0.1.0");
  rl.setCredential(mailchimpCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description:
        "Mailchimp API key (includes datacenter suffix, e.g. xxx-us21)",
      env: "MAILCHIMP_API_KEY",
    },
    server: {
      type: "string",
      required: false,
      description:
        "Datacenter prefix (e.g. us21); defaults to the API key's suffix",
      env: "MAILCHIMP_SERVER",
    },
  });

  // ── Member ──────────────────────────────────────────

  rl.registerAction("member.create", {
    access: "write",
    description: "Add a member to a list/audience",
    inputSchema: tb.Object(
      {
        listId: tb.String({ description: "List/audience ID" }),
        email: tb.String(),
        status: tb.String({ description: "subscribed, unsubscribed, cleaned, pending, transactional" }),
        mergeFields: tb.Optional(tb.Record(tb.String(), tb.Unknown(), { description: "Merge fields as {TAG: value}" })),
        tags: tb.Optional(tb.Array(tb.Unknown(), { description: "Array of tag name strings" })),
        emailType: tb.Optional(tb.String({ description: "html or text" })),
        language: tb.Optional(tb.String()),
        vip: tb.Optional(tb.Boolean()),
        location: tb.Optional(tb.Record(tb.String(), tb.Unknown(), { description: "{latitude: number, longitude: number}" })),
        interests: tb.Optional(tb.Record(tb.String(), tb.Unknown(), { description: "Interest group IDs as {id: boolean}" })),
        ipSignup: tb.Optional(tb.String()),
        ipOpt: tb.Optional(tb.String()),
        timestampSignup: tb.Optional(tb.String({ description: "ISO datetime" })),
        timestampOpt: tb.Optional(tb.String({ description: "ISO datetime" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        email_address: p.email,
        status: p.status,
      };
      if (p.mergeFields) body.merge_fields = p.mergeFields;
      if (p.tags) body.tags = p.tags;
      if (p.emailType) body.email_type = p.emailType;
      if (p.language) body.language = p.language;
      if (p.vip !== undefined) body.vip = p.vip;
      if (p.location) body.location = p.location;
      if (p.interests) body.interests = p.interests;
      if (p.ipSignup) body.ip_signup = p.ipSignup;
      if (p.ipOpt) body.ip_opt = p.ipOpt;
      if (p.timestampSignup) body.timestamp_signup = p.timestampSignup;
      if (p.timestampOpt) body.timestamp_opt = p.timestampOpt;
      return api(ctx, "POST", `lists/${pathSegment(p.listId)}/members`, body);
    },
  });

  rl.registerAction("member.get", {
    access: "read",
    description:
      "Get a list member by email (used directly as subscriber hash)",
    inputSchema: tb.Object(
      {
        listId: tb.String(),
        email: tb.String({ description: "Email address (Mailchimp accepts email or MD5 hash)" }),
        fields: tb.Optional(tb.String({ description: "Comma-separated fields to return" })),
        excludeFields: tb.Optional(tb.String({ description: "Comma-separated fields to exclude" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, email, fields, excludeFields } = input as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (fields) qs.fields = fields;
      if (excludeFields) qs.exclude_fields = excludeFields;
      return api(
        ctx,
        "GET",
        `lists/${pathSegment(listId)}/members/${pathSegment(email)}`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("member.list", {
    access: "read",
    description: "List members in a list/audience",
    inputSchema: tb.Object(
      {
        listId: tb.String(),
        count: tb.Optional(tb.Number({ description: "Max results (default 500)" })),
        offset: tb.Optional(tb.Number()),
        status: tb.Optional(tb.String({ description: "subscribed, unsubscribed, cleaned, pending, transactional" })),
        emailType: tb.Optional(tb.String({ description: "html or text" })),
        sinceLastChanged: tb.Optional(tb.String({ description: "ISO datetime" })),
        beforeLastChanged: tb.Optional(tb.String({ description: "ISO datetime" })),
        beforeTimestampOpt: tb.Optional(tb.String({ description: "ISO datetime" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.count) qs.count = p.count;
      if (p.offset) qs.offset = p.offset;
      if (p.status) qs.status = p.status;
      if (p.emailType) qs.email_type = p.emailType;
      if (p.sinceLastChanged) qs.since_last_changed = p.sinceLastChanged;
      if (p.beforeLastChanged) qs.before_last_changed = p.beforeLastChanged;
      if (p.beforeTimestampOpt) qs.before_timestamp_opt = p.beforeTimestampOpt;
      const data = (await api(
        ctx,
        "GET",
        `lists/${pathSegment(p.listId)}/members`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.members;
    },
  });

  rl.registerAction("member.update", {
    access: "write",
    description: "Update a list member (PUT — full replace)",
    inputSchema: tb.Object(
      {
        listId: tb.String(),
        email: tb.String({ description: "Email address (used as subscriber hash)" }),
        status: tb.Optional(tb.String()),
        mergeFields: tb.Optional(tb.Record(tb.String(), tb.Unknown())),
        interests: tb.Optional(tb.Record(tb.String(), tb.Unknown())),
        emailType: tb.Optional(tb.String()),
        language: tb.Optional(tb.String()),
        vip: tb.Optional(tb.Boolean()),
        location: tb.Optional(tb.Record(tb.String(), tb.Unknown())),
        ipSignup: tb.Optional(tb.String()),
        ipOpt: tb.Optional(tb.String()),
        timestampSignup: tb.Optional(tb.String()),
        timestampOpt: tb.Optional(tb.String()),
        skipMergeValidation: tb.Optional(tb.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { email_address: p.email };
      const qs: Record<string, unknown> = {};
      if (p.status) body.status = p.status;
      if (p.mergeFields) body.merge_fields = p.mergeFields;
      if (p.interests) body.interests = p.interests;
      if (p.emailType) body.email_type = p.emailType;
      if (p.language) body.language = p.language;
      if (p.vip !== undefined) body.vip = p.vip;
      if (p.location) body.location = p.location;
      if (p.ipSignup) body.ip_signup = p.ipSignup;
      if (p.ipOpt) body.ip_opt = p.ipOpt;
      if (p.timestampSignup) body.timestamp_signup = p.timestampSignup;
      if (p.timestampOpt) body.timestamp_opt = p.timestampOpt;
      if (p.skipMergeValidation)
        qs.skip_merge_validation = p.skipMergeValidation;
      return api(
        ctx,
        "PUT",
        `lists/${pathSegment(p.listId)}/members/${pathSegment(p.email)}`,
        body,
        Object.keys(qs).length > 0 ? qs : undefined,
      );
    },
  });

  rl.registerAction("member.delete", {
    access: "write",
    description: "Permanently delete a list member",
    inputSchema: tb.Object(
      {
        listId: tb.String(),
        email: tb.String({ description: "Email address" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, email } = input as Record<string, unknown>;
      await api(
        ctx,
        "POST",
        `lists/${pathSegment(listId)}/members/${pathSegment(email)}/actions/delete-permanent`,
      );
      return { success: true };
    },
  });

  // ── Member Tag ──────────────────────────────────────

  rl.registerAction("memberTag.add", {
    access: "write",
    description: "Add tags to a member",
    inputSchema: tb.Object(
      {
        listId: tb.String(),
        email: tb.String(),
        tags: tb.Array(tb.Unknown(), { description: "Array of tag names" }),
        isSyncing: tb.Optional(tb.Boolean({ description: "If true, automations based on tags won't fire" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, email, tags, isSyncing } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {
        tags: (tags as string[]).map((t) => ({ name: t, status: "active" })),
      };
      if (isSyncing) body.is_syncing = isSyncing;
      await api(
        ctx,
        "POST",
        `lists/${pathSegment(listId)}/members/${pathSegment(email)}/tags`,
        body,
      );
      return { success: true };
    },
  });

  rl.registerAction("memberTag.remove", {
    access: "write",
    description: "Remove tags from a member",
    inputSchema: tb.Object(
      {
        listId: tb.String(),
        email: tb.String(),
        tags: tb.Array(tb.Unknown(), { description: "Array of tag names" }),
        isSyncing: tb.Optional(tb.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, email, tags, isSyncing } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {
        tags: (tags as string[]).map((t) => ({ name: t, status: "inactive" })),
      };
      if (isSyncing) body.is_syncing = isSyncing;
      await api(
        ctx,
        "POST",
        `lists/${pathSegment(listId)}/members/${pathSegment(email)}/tags`,
        body,
      );
      return { success: true };
    },
  });

  // ── List Group ──────────────────────────────────────

  rl.registerAction("listGroup.list", {
    access: "read",
    description: "List interests in a specific interest category for a list",
    inputSchema: tb.Object(
      {
        listId: tb.String(),
        categoryId: tb.String({ description: "Interest category ID" }),
        count: tb.Optional(tb.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId, categoryId, count } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (count) qs.count = count;
      const data = (await api(
        ctx,
        "GET",
        `lists/${pathSegment(listId)}/interest-categories/${pathSegment(categoryId)}/interests`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.interests;
    },
  });

  // ── Campaign ────────────────────────────────────────

  rl.registerAction("campaign.get", {
    access: "read",
    description: "Get a campaign",
    inputSchema: tb.Object(
      {
        campaignId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "GET",
        `campaigns/${pathSegment((input as { campaignId: string }).campaignId)}`,
      );
    },
  });

  rl.registerAction("campaign.list", {
    access: "read",
    description: "List campaigns",
    inputSchema: tb.Object(
      {
        count: tb.Optional(tb.Number({ description: "Max results" })),
        status: tb.Optional(tb.String({ description: "save, sending, sent, schedule" })),
        listId: tb.Optional(tb.String({ description: "Filter by list ID" })),
        fields: tb.Optional(tb.Array(tb.Unknown(), { description: "Array of field names to return" })),
        sinceCreateTime: tb.Optional(tb.String({ description: "ISO datetime" })),
        beforeCreateTime: tb.Optional(tb.String({ description: "ISO datetime" })),
        sinceSendTime: tb.Optional(tb.String({ description: "ISO datetime" })),
        beforeSendTime: tb.Optional(tb.String({ description: "ISO datetime" })),
        sortField: tb.Optional(tb.String({ description: "create_time or send_time" })),
        sortDirection: tb.Optional(tb.String({ description: "ASC or DESC" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.count) qs.count = p.count;
      if (p.status) qs.status = p.status;
      if (p.listId) qs.list_id = p.listId;
      if (p.fields && Array.isArray(p.fields))
        qs.fields = (p.fields as string[]).join(",");
      else
        qs.fields =
          "campaigns.id,campaigns.status,campaigns.tracking,campaigns.settings.from_name,campaigns.settings.title,campaigns.settings.reply_to";
      if (p.sinceCreateTime) qs.since_create_time = p.sinceCreateTime;
      if (p.beforeCreateTime) qs.before_create_time = p.beforeCreateTime;
      if (p.sinceSendTime) qs.since_send_time = p.sinceSendTime;
      if (p.beforeSendTime) qs.before_send_time = p.beforeSendTime;
      if (p.sortField) qs.sort_field = p.sortField;
      if (p.sortDirection) qs.sort_dir = p.sortDirection;
      const data = (await api(
        ctx,
        "GET",
        "campaigns",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.campaigns;
    },
  });

  rl.registerAction("campaign.send", {
    access: "write",
    description: "Send a campaign",
    inputSchema: tb.Object(
      {
        campaignId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "POST",
        `campaigns/${pathSegment((input as { campaignId: string }).campaignId)}/actions/send`,
      );
      return { success: true };
    },
  });

  rl.registerAction("campaign.replicate", {
    access: "write",
    description: "Replicate a campaign",
    inputSchema: tb.Object(
      {
        campaignId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        `campaigns/${pathSegment((input as { campaignId: string }).campaignId)}/actions/replicate`,
      );
    },
  });

  rl.registerAction("campaign.resend", {
    access: "write",
    description: "Create a resend to non-openers",
    inputSchema: tb.Object(
      {
        campaignId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        `campaigns/${pathSegment((input as { campaignId: string }).campaignId)}/actions/create-resend`,
      );
    },
  });

  rl.registerAction("campaign.delete", {
    access: "write",
    description: "Delete a campaign",
    inputSchema: tb.Object(
      {
        campaignId: tb.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "DELETE",
        `campaigns/${pathSegment((input as { campaignId: string }).campaignId)}`,
      );
      return { success: true };
    },
  });
}
