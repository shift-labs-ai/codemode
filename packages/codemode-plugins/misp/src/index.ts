import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { mispCredential } from "./credentials.js";
import * as t from "typebox";

function req(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, mispCredential, "misp", {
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

export default function misp(rl: CodemodePluginAPI) {
  rl.setName("misp");
  rl.setVersion("0.1.0");
  rl.setCredential(mispCredential);

  rl.setConnectionSchema({
    baseUrl: {
      type: "string",
      required: true,
      description: "MISP instance URL",
      env: "MISP_URL",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "MISP API key (Authorization header)",
      env: "MISP_API_KEY",
    },
  });

  // ── Attribute ───────────────────────────────────────

  rl.registerAction("attribute.create", {
    access: "write",
    description: "Add an attribute to an event",
    inputSchema: t.Object(
      {
        eventId: t.String(),
        type: t.String({ description: "Attribute type (ip-src, domain, md5, etc.)" }),
        value: t.String(),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "category, comment, to_ids, distribution, sharing_group_id, etc." })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { eventId, type, value, additionalFields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { type, value };
      if (additionalFields) Object.assign(body, additionalFields);
      const data = (await req(
        ctx,
        "POST",
        `attributes/add/${pathSegment(eventId)}`,
        body,
      )) as Record<string, unknown>;
      return data.Attribute;
    },
  });

  rl.registerAction("attribute.get", {
    access: "read",
    description: "Get an attribute by ID",
    inputSchema: t.Object(
      {
        attributeId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "GET",
        `attributes/view/${pathSegment((input as { attributeId: string }).attributeId)}`,
      )) as Record<string, unknown>;
      return data.Attribute;
    },
  });

  rl.registerAction("attribute.list", {
    access: "read",
    description: "List all attributes",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      let data = (await req(ctx, "GET", "attributes")) as unknown[];
      if ((input as Record<string, unknown>)?.limit)
        data = data.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return data;
    },
  });

  rl.registerAction("attribute.search", {
    access: "read",
    description: "Search attributes via restSearch",
    inputSchema: t.Object(
      {
        value: t.Optional(t.String()),
        searchBody: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Full search body (value, type, category, tags, etc.)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { value, searchBody } = (input ?? {}) as Record<string, unknown>;
      const body = (searchBody as Record<string, unknown>) ?? {};
      if (value) body.value = value;
      const data = (await req(
        ctx,
        "POST",
        "attributes/restSearch",
        body,
      )) as Record<string, unknown>;
      return (data.response as Record<string, unknown>)?.Attribute ?? [];
    },
  });

  rl.registerAction("attribute.update", {
    access: "write",
    description: "Update an attribute",
    inputSchema: t.Object(
      {
        attributeId: t.String(),
        updateFields: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { attributeId, updateFields } = input as Record<string, unknown>;
      const data = (await req(
        ctx,
        "PUT",
        `attributes/edit/${pathSegment(attributeId)}`,
        updateFields as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.Attribute;
    },
  });

  rl.registerAction("attribute.delete", {
    access: "write",
    description: "Delete an attribute",
    inputSchema: t.Object(
      {
        attributeId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "DELETE",
        `attributes/delete/${pathSegment((input as { attributeId: string }).attributeId)}`,
      );
    },
  });

  // ── Event ───────────────────────────────────────────

  rl.registerAction("event.create", {
    access: "write",
    description: "Create an event",
    inputSchema: t.Object(
      {
        orgId: t.String({ description: "Organisation ID" }),
        info: t.String({ description: "Event description/info" }),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "distribution, threat_level_id, analysis, date, etc." })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { orgId, info, additionalFields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { org_id: orgId, info };
      if (additionalFields) Object.assign(body, additionalFields);
      const data = (await req(ctx, "POST", "events", body)) as Record<
        string,
        unknown
      >;
      return data.Event;
    },
  });

  rl.registerAction("event.get", {
    access: "read",
    description: "Get an event by ID",
    inputSchema: t.Object(
      {
        eventId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "GET",
        `events/view/${pathSegment((input as { eventId: string }).eventId)}`,
      )) as Record<string, unknown>;
      const event = data.Event as Record<string, unknown>;
      delete event.Attribute; // prevent excessive payload
      return event;
    },
  });

  rl.registerAction("event.list", {
    access: "read",
    description: "List all events",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      let data = (await req(ctx, "GET", "events")) as unknown[];
      if ((input as Record<string, unknown>)?.limit)
        data = data.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return data;
    },
  });

  rl.registerAction("event.search", {
    access: "read",
    description: "Search events via restSearch",
    inputSchema: t.Object(
      {
        value: t.Optional(t.String()),
        searchBody: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Full search body" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { value, searchBody } = (input ?? {}) as Record<string, unknown>;
      const body = (searchBody as Record<string, unknown>) ?? {};
      if (value) body.value = value;
      const data = (await req(
        ctx,
        "POST",
        "events/restSearch",
        body,
      )) as Record<string, unknown>;
      const response = data.response as
        | Array<Record<string, unknown>>
        | undefined;
      return response?.map((e) => e.Event) ?? [];
    },
  });

  rl.registerAction("event.update", {
    access: "write",
    description: "Update an event",
    inputSchema: t.Object(
      {
        eventId: t.String(),
        updateFields: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { eventId, updateFields } = input as Record<string, unknown>;
      const data = (await req(
        ctx,
        "PUT",
        `events/edit/${pathSegment(eventId)}`,
        updateFields as Record<string, unknown>,
      )) as Record<string, unknown>;
      const event = data.Event as Record<string, unknown>;
      delete event.Attribute;
      return event;
    },
  });

  rl.registerAction("event.publish", {
    access: "write",
    description: "Publish an event",
    inputSchema: t.Object(
      {
        eventId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "POST",
        `events/publish/${pathSegment((input as { eventId: string }).eventId)}`,
      );
    },
  });

  rl.registerAction("event.unpublish", {
    access: "write",
    description: "Unpublish an event",
    inputSchema: t.Object(
      {
        eventId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "POST",
        `events/unpublish/${pathSegment((input as { eventId: string }).eventId)}`,
      );
    },
  });

  rl.registerAction("event.delete", {
    access: "write",
    description: "Delete an event",
    inputSchema: t.Object(
      {
        eventId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "DELETE",
        `events/delete/${pathSegment((input as { eventId: string }).eventId)}`,
      );
    },
  });

  // ── Event Tag ───────────────────────────────────────

  rl.registerAction("eventTag.add", {
    access: "write",
    description: "Add a tag to an event",
    inputSchema: t.Object(
      {
        eventId: t.String(),
        tagId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { eventId, tagId } = input as Record<string, unknown>;
      return req(ctx, "POST", "events/addTag", { event: eventId, tag: tagId });
    },
  });

  rl.registerAction("eventTag.remove", {
    access: "write",
    description: "Remove a tag from an event",
    inputSchema: t.Object(
      {
        eventId: t.String(),
        tagId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { eventId, tagId } = input as Record<string, unknown>;
      return req(
        ctx,
        "POST",
        `events/removeTag/${pathSegment(eventId)}/${pathSegment(tagId)}`,
      );
    },
  });

  // ── Feed ────────────────────────────────────────────

  rl.registerAction("feed.create", {
    access: "write",
    description: "Create a feed",
    inputSchema: t.Object(
      {
        name: t.String(),
        provider: t.String(),
        url: t.String(),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "input_source, source_format, enabled, distribution, etc." })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, provider, url, additionalFields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { name, provider, url };
      if (additionalFields) Object.assign(body, additionalFields);
      const data = (await req(ctx, "POST", "feeds/add", body)) as Record<
        string,
        unknown
      >;
      return data.Feed;
    },
  });

  rl.registerAction("feed.get", {
    access: "read",
    description: "Get a feed by ID",
    inputSchema: t.Object(
      {
        feedId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "GET",
        `feeds/view/${pathSegment((input as { feedId: string }).feedId)}`,
      )) as Record<string, unknown>;
      return data.Feed;
    },
  });

  rl.registerAction("feed.list", {
    access: "read",
    description: "List all feeds",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      let data = (await req(ctx, "GET", "feeds")) as Array<
        Record<string, unknown>
      >;
      data = data.map((e) => e.Feed as Record<string, unknown>);
      if ((input as Record<string, unknown>)?.limit)
        data = data.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return data;
    },
  });

  rl.registerAction("feed.update", {
    access: "write",
    description: "Update a feed",
    inputSchema: t.Object(
      {
        feedId: t.String(),
        updateFields: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { feedId, updateFields } = input as Record<string, unknown>;
      const data = (await req(
        ctx,
        "PUT",
        `feeds/edit/${pathSegment(feedId)}`,
        updateFields as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.Feed;
    },
  });

  rl.registerAction("feed.enable", {
    access: "write",
    description: "Enable a feed",
    inputSchema: t.Object(
      {
        feedId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "POST",
        `feeds/enable/${pathSegment((input as { feedId: string }).feedId)}`,
      );
    },
  });

  rl.registerAction("feed.disable", {
    access: "write",
    description: "Disable a feed",
    inputSchema: t.Object(
      {
        feedId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "POST",
        `feeds/disable/${pathSegment((input as { feedId: string }).feedId)}`,
      );
    },
  });

  // ── Galaxy ──────────────────────────────────────────

  rl.registerAction("galaxy.get", {
    access: "read",
    description: "Get a galaxy by ID",
    inputSchema: t.Object(
      {
        galaxyId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "GET",
        `galaxies/view/${pathSegment((input as { galaxyId: string }).galaxyId)}`,
      )) as Record<string, unknown>;
      return data.Galaxy;
    },
  });

  rl.registerAction("galaxy.list", {
    access: "read",
    description: "List all galaxies",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      let data = (await req(ctx, "GET", "galaxies")) as Array<
        Record<string, unknown>
      >;
      data = data.map((e) => e.Galaxy as Record<string, unknown>);
      if ((input as Record<string, unknown>)?.limit)
        data = data.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return data;
    },
  });

  rl.registerAction("galaxy.delete", {
    access: "write",
    description: "Delete a galaxy",
    inputSchema: t.Object(
      {
        galaxyId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "DELETE",
        `galaxies/delete/${pathSegment((input as { galaxyId: string }).galaxyId)}`,
      );
    },
  });

  // ── Noticelist ──────────────────────────────────────

  rl.registerAction("noticelist.get", {
    access: "read",
    description: "Get a noticelist by ID",
    inputSchema: t.Object(
      {
        noticelistId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "GET",
        `noticelists/view/${pathSegment((input as { noticelistId: string }).noticelistId)}`,
      )) as Record<string, unknown>;
      return data.Noticelist;
    },
  });

  rl.registerAction("noticelist.list", {
    access: "read",
    description: "List all noticelists",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      let data = (await req(ctx, "GET", "noticelists")) as Array<
        Record<string, unknown>
      >;
      data = data.map((e) => e.Noticelist as Record<string, unknown>);
      if ((input as Record<string, unknown>)?.limit)
        data = data.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return data;
    },
  });

  // ── Object ──────────────────────────────────────────

  rl.registerAction("object.search", {
    access: "read",
    description: "Search objects via restSearch",
    inputSchema: t.Object(
      {
        value: t.Optional(t.String()),
        searchBody: t.Optional(t.Record(t.String(), t.Unknown())),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { value, searchBody } = (input ?? {}) as Record<string, unknown>;
      const body = (searchBody as Record<string, unknown>) ?? {};
      if (value) body.value = value;
      const data = (await req(
        ctx,
        "POST",
        "objects/restSearch",
        body,
      )) as Record<string, unknown>;
      const response = data.response as
        | Array<Record<string, unknown>>
        | undefined;
      return response?.map((o) => o.Object) ?? [];
    },
  });

  // ── Organisation ────────────────────────────────────

  rl.registerAction("organisation.create", {
    access: "write",
    description: "Create an organisation",
    inputSchema: t.Object(
      {
        name: t.String(),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "description, type, nationality, sector, contacts, uuid, local" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, additionalFields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { name };
      if (additionalFields) Object.assign(body, additionalFields);
      const data = (await req(
        ctx,
        "POST",
        "admin/organisations/add",
        body,
      )) as Record<string, unknown>;
      return data.Organisation;
    },
  });

  rl.registerAction("organisation.get", {
    access: "read",
    description: "Get an organisation by ID",
    inputSchema: t.Object(
      {
        organisationId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "GET",
        `organisations/view/${pathSegment((input as { organisationId: string }).organisationId)}`,
      )) as Record<string, unknown>;
      return data.Organisation;
    },
  });

  rl.registerAction("organisation.list", {
    access: "read",
    description: "List all organisations",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      let data = (await req(ctx, "GET", "organisations")) as Array<
        Record<string, unknown>
      >;
      data = data.map((e) => e.Organisation as Record<string, unknown>);
      if ((input as Record<string, unknown>)?.limit)
        data = data.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return data;
    },
  });

  rl.registerAction("organisation.update", {
    access: "write",
    description: "Update an organisation",
    inputSchema: t.Object(
      {
        organisationId: t.String(),
        updateFields: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organisationId, updateFields } = input as Record<string, unknown>;
      const data = (await req(
        ctx,
        "PUT",
        `admin/organisations/edit/${pathSegment(organisationId)}`,
        updateFields as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.Organisation;
    },
  });

  rl.registerAction("organisation.delete", {
    access: "write",
    description: "Delete an organisation",
    inputSchema: t.Object(
      {
        organisationId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "DELETE",
        `admin/organisations/delete/${pathSegment((input as { organisationId: string }).organisationId)}`,
      );
    },
  });

  // ── Tag ─────────────────────────────────────────────

  rl.registerAction("tag.create", {
    access: "write",
    description: "Create a tag",
    inputSchema: t.Object(
      {
        name: t.String(),
        colour: t.Optional(t.String({ description: "Hex colour (e.g. #ff0000)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, colour } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { name };
      if (colour)
        body.colour = (colour as string).startsWith("#")
          ? colour
          : `#${encodeURIComponent(colour as string)}`;
      const data = (await req(ctx, "POST", "tags/add", body)) as Record<
        string,
        unknown
      >;
      return data.Tag;
    },
  });

  rl.registerAction("tag.list", {
    access: "read",
    description: "List all tags",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(ctx, "GET", "tags")) as Record<string, unknown>;
      let tags = data.Tag as unknown[];
      if ((input as Record<string, unknown>)?.limit)
        tags = tags.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return tags;
    },
  });

  rl.registerAction("tag.update", {
    access: "write",
    description: "Update a tag",
    inputSchema: t.Object(
      {
        tagId: t.String(),
        name: t.Optional(t.String()),
        colour: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tagId, name, colour } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (name) body.name = name;
      if (colour)
        body.colour = (colour as string).startsWith("#")
          ? colour
          : `#${encodeURIComponent(colour as string)}`;
      const data = (await req(
        ctx,
        "POST",
        `tags/edit/${pathSegment(tagId)}`,
        body,
      )) as Record<string, unknown>;
      return data.Tag;
    },
  });

  rl.registerAction("tag.delete", {
    access: "write",
    description: "Delete a tag",
    inputSchema: t.Object(
      {
        tagId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "POST",
        `tags/delete/${pathSegment((input as { tagId: string }).tagId)}`,
      );
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.create", {
    access: "write",
    description: "Create a user",
    inputSchema: t.Object(
      {
        email: t.String(),
        roleId: t.String({ description: "Role ID" }),
        additionalFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "org_id, password, termsaccepted, change_pw, etc." })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { email, roleId, additionalFields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { email, role_id: roleId };
      if (additionalFields) Object.assign(body, additionalFields);
      const data = (await req(ctx, "POST", "admin/users/add", body)) as Record<
        string,
        unknown
      >;
      return data.User;
    },
  });

  rl.registerAction("user.get", {
    access: "read",
    description: "Get a user by ID",
    inputSchema: t.Object(
      {
        userId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "GET",
        `admin/users/view/${pathSegment((input as { userId: string }).userId)}`,
      )) as Record<string, unknown>;
      return data.User;
    },
  });

  rl.registerAction("user.list", {
    access: "read",
    description: "List all users",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      let data = (await req(ctx, "GET", "admin/users")) as Array<
        Record<string, unknown>
      >;
      data = data.map((e) => e.User as Record<string, unknown>);
      if ((input as Record<string, unknown>)?.limit)
        data = data.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return data;
    },
  });

  rl.registerAction("user.update", {
    access: "write",
    description: "Update a user",
    inputSchema: t.Object(
      {
        userId: t.String(),
        updateFields: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { userId, updateFields } = input as Record<string, unknown>;
      const data = (await req(
        ctx,
        "PUT",
        `admin/users/edit/${pathSegment(userId)}`,
        updateFields as Record<string, unknown>,
      )) as Record<string, unknown>;
      return data.User;
    },
  });

  rl.registerAction("user.delete", {
    access: "write",
    description: "Delete a user",
    inputSchema: t.Object(
      {
        userId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return req(
        ctx,
        "DELETE",
        `admin/users/delete/${pathSegment((input as { userId: string }).userId)}`,
      );
    },
  });

  // ── Warninglist ─────────────────────────────────────

  rl.registerAction("warninglist.get", {
    access: "read",
    description: "Get a warninglist by ID",
    inputSchema: t.Object(
      {
        warninglistId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(
        ctx,
        "GET",
        `warninglists/view/${pathSegment((input as { warninglistId: string }).warninglistId)}`,
      )) as Record<string, unknown>;
      return data.Warninglist;
    },
  });

  rl.registerAction("warninglist.list", {
    access: "read",
    description: "List all warninglists",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await req(ctx, "GET", "warninglists")) as Record<
        string,
        unknown
      >;
      let lists = (
        (data.Warninglists as Array<Record<string, unknown>>) ?? []
      ).map((e) => e.Warninglist);
      if ((input as Record<string, unknown>)?.limit)
        lists = lists.slice(
          0,
          (input as Record<string, unknown>).limit as number,
        );
      return lists;
    },
  });
}
