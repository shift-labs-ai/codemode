import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegments,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { bitlyCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, bitlyCredential, "bitly", {
    target: "api",
    path,
    method,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function bitly(rl: CodemodePluginAPI) {
  rl.setName("bitly");
  rl.setVersion("0.1.0");
  rl.setCredential(bitlyCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Bitly access token",
      env: "BITLY_ACCESS_TOKEN",
    },
  });

  rl.registerAction("link.create", {
    access: "write",
    description: "Create a shortened link (bitlink)",
    inputSchema: t.Object(
      {
        longUrl: t.String({ description: "Long URL to shorten" }),
        title: t.Optional(t.String({ description: "Title for the link" })),
        domain: t.Optional(t.String({ description: "Custom domain (default: bit.ly)" })),
        group: t.Optional(t.String({ description: "Group GUID" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of tag strings" })),
        deeplinks: t.Optional(t.Array(t.Unknown(), { description: "Array of {app_uri_path, install_type, install_url, app_id}" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { longUrl, title, domain, group, tags, deeplinks } = (input ??
        {}) as Record<string, unknown>;
      const body: Record<string, unknown> = { long_url: longUrl };
      if (title) body.title = title;
      if (domain) body.domain = domain;
      if (group) body.group = group;
      if (tags) body.tags = tags;
      if (deeplinks) body.deeplinks = deeplinks;
      return apiRequest(ctx, "POST", "bitlinks", body);
    },
  });

  rl.registerAction("link.get", {
    access: "read",
    description: "Get a bitlink by ID",
    inputSchema: t.Object(
      {
        bitlink: t.String({ description: "Bitlink (e.g. bit.ly/22u3ypK)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { bitlink } = input as { bitlink: string };
      return apiRequest(ctx, "GET", `bitlinks/${pathSegments(bitlink)}`);
    },
  });

  rl.registerAction("link.update", {
    access: "write",
    description: "Update a bitlink",
    inputSchema: t.Object(
      {
        bitlink: t.String({ description: "Bitlink (e.g. bit.ly/22u3ypK)" }),
        longUrl: t.Optional(t.String({ description: "New long URL" })),
        title: t.Optional(t.String({ description: "New title" })),
        archived: t.Optional(t.Boolean({ description: "Archive the link" })),
        group: t.Optional(t.String({ description: "Group GUID" })),
        tags: t.Optional(t.Array(t.Unknown(), { description: "Array of tag strings" })),
        deeplinks: t.Optional(t.Array(t.Unknown(), { description: "Array of {app_uri_path, install_type, install_url, app_id}" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { bitlink, longUrl, title, archived, group, tags, deeplinks } =
        (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (longUrl) body.long_url = longUrl;
      if (title) body.title = title;
      if (archived !== undefined) body.archived = archived;
      if (group) body.group = group;
      if (tags) body.tags = tags;
      if (deeplinks) body.deeplinks = deeplinks;
      return apiRequest(
        ctx,
        "PATCH",
        `bitlinks/${pathSegments(bitlink)}`,
        body,
      );
    },
  });
}
