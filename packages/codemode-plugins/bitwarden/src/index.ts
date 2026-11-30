import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { bitwardenCredential } from "./credentials.js";
import * as t from "typebox";

function authedRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, bitwardenCredential, "bitwarden", {
    target: "api",
    path,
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

export default function bitwarden(rl: CodemodePluginAPI) {
  rl.setName("bitwarden");
  rl.setVersion("0.1.0");
  rl.setCredential(bitwardenCredential);

  rl.setConnectionSchema({
    clientId: {
      type: "string",
      required: true,
      description: "Bitwarden API client ID",
      env: "BITWARDEN_CLIENT_ID",
    },
    clientSecret: {
      type: "string",
      required: true,
      description: "Bitwarden API client secret",
      env: "BITWARDEN_CLIENT_SECRET",
    },
    environment: {
      type: "string",
      required: false,
      description: "cloudHosted (default) or selfHosted",
      env: "BITWARDEN_ENVIRONMENT",
      default: "cloudHosted",
    },
    domain: {
      type: "string",
      required: false,
      description: "Self-hosted domain URL (only if environment=selfHosted)",
      env: "BITWARDEN_DOMAIN",
    },
  });

  // ── Collection ──────────────────────────────────────

  rl.registerAction("collection.get", {
    access: "read",
    description: "Get a collection by ID",
    inputSchema: t.Object(
      {
        collectionId: t.String({ description: "Collection ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { collectionId } = input as { collectionId: string };
      return authedRequest(
        ctx,
        "GET",
        `collections/${pathSegment(collectionId)}`,
      );
    },
  });

  rl.registerAction("collection.list", {
    access: "read",
    description: "List all collections",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await authedRequest(ctx, "GET", "collections")) as {
        data: unknown[];
      };
      if (limit) return data.data.slice(0, limit);
      return data.data;
    },
  });

  rl.registerAction("collection.update", {
    access: "write",
    description: "Update a collection",
    inputSchema: t.Object(
      {
        collectionId: t.String({ description: "Collection ID" }),
        groups: t.Optional(t.Array(t.Unknown(), { description: "Array of group IDs to assign" })),
        externalId: t.Optional(t.String({ description: "External ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { collectionId, groups, externalId } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (groups) {
        body.groups = (groups as string[]).map((id) => ({
          id,
          ReadOnly: false,
        }));
      }
      if (externalId) body.externalId = externalId;
      return authedRequest(
        ctx,
        "PUT",
        `collections/${pathSegment(collectionId)}`,
        body,
      );
    },
  });

  rl.registerAction("collection.delete", {
    access: "write",
    description: "Delete a collection",
    inputSchema: t.Object(
      {
        collectionId: t.String({ description: "Collection ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { collectionId } = input as { collectionId: string };
      await authedRequest(
        ctx,
        "DELETE",
        `collections/${pathSegment(collectionId)}`,
      );
      return { success: true };
    },
  });

  // ── Event ───────────────────────────────────────────

  rl.registerAction("event.list", {
    access: "read",
    description: "List organization events",
    inputSchema: t.Object(
      {
        start: t.Optional(t.String({ description: "Start date (ISO 8601)" })),
        end: t.Optional(t.String({ description: "End date (ISO 8601)" })),
        actingUserId: t.Optional(t.String({ description: "Filter by acting user ID" })),
        itemId: t.Optional(t.String({ description: "Filter by item ID" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit, ...qs } = (input ?? {}) as Record<string, unknown>;
      const data = (await authedRequest(
        ctx,
        "GET",
        "events",
        undefined,
        qs,
      )) as {
        data: unknown[];
      };
      if (limit) return data.data.slice(0, limit as number);
      return data.data;
    },
  });

  // ── Group ───────────────────────────────────────────

  rl.registerAction("group.create", {
    access: "write",
    description: "Create a group",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Group name" }),
        accessAll: t.Boolean({ description: "Grant access to all collections" }),
        collections: t.Optional(t.Array(t.Unknown(), { description: "Array of collection IDs" })),
        externalId: t.Optional(t.String({ description: "External ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, accessAll, collections, externalId } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { name, AccessAll: accessAll };
      if (collections) {
        body.collections = (collections as string[]).map((id) => ({
          id,
          ReadOnly: false,
        }));
      }
      if (externalId) body.externalId = externalId;
      return authedRequest(ctx, "POST", "groups", body);
    },
  });

  rl.registerAction("group.get", {
    access: "read",
    description: "Get a group by ID",
    inputSchema: t.Object(
      {
        groupId: t.String({ description: "Group ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { groupId } = input as { groupId: string };
      return authedRequest(ctx, "GET", `groups/${pathSegment(groupId)}`);
    },
  });

  rl.registerAction("group.list", {
    access: "read",
    description: "List all groups",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await authedRequest(ctx, "GET", "groups")) as {
        data: unknown[];
      };
      if (limit) return data.data.slice(0, limit);
      return data.data;
    },
  });

  rl.registerAction("group.getMembers", {
    access: "read",
    description: "Get member IDs for a group",
    inputSchema: t.Object(
      {
        groupId: t.String({ description: "Group ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { groupId } = input as { groupId: string };
      const memberIds = (await authedRequest(
        ctx,
        "GET",
        `groups/${pathSegment(groupId)}/member-ids`,
      )) as string[];
      return memberIds.map((memberId) => ({ memberId }));
    },
  });

  rl.registerAction("group.update", {
    access: "write",
    description: "Update a group",
    inputSchema: t.Object(
      {
        groupId: t.String({ description: "Group ID" }),
        name: t.Optional(t.String({ description: "Group name" })),
        accessAll: t.Optional(t.Boolean({ description: "Access all collections" })),
        collections: t.Optional(t.Array(t.Unknown(), { description: "Array of collection IDs" })),
        externalId: t.Optional(t.String({ description: "External ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { groupId, name, accessAll, collections, externalId } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {};

      // Name is required by API — fetch current if not provided
      if (name) {
        body.name = name;
      } else {
        const current = (await authedRequest(
          ctx,
          "GET",
          `groups/${pathSegment(groupId)}`,
        )) as { name: string };
        body.name = current.name;
      }

      body.AccessAll = accessAll ?? false;
      if (collections) {
        body.collections = (collections as string[]).map((id) => ({
          id,
          ReadOnly: false,
        }));
      }
      if (externalId) body.externalId = externalId;
      return authedRequest(ctx, "PUT", `groups/${pathSegment(groupId)}`, body);
    },
  });

  rl.registerAction("group.updateMembers", {
    access: "write",
    description: "Set the member IDs for a group",
    inputSchema: t.Object(
      {
        groupId: t.String({ description: "Group ID" }),
        memberIds: t.Array(t.Unknown(), { description: "Array of member IDs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { groupId, memberIds } = input as {
        groupId: string;
        memberIds: string[];
      };
      await authedRequest(
        ctx,
        "PUT",
        `groups/${pathSegment(groupId)}/member-ids`,
        {
          memberIds,
        },
      );
      return { success: true };
    },
  });

  rl.registerAction("group.delete", {
    access: "write",
    description: "Delete a group",
    inputSchema: t.Object(
      {
        groupId: t.String({ description: "Group ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { groupId } = input as { groupId: string };
      await authedRequest(ctx, "DELETE", `groups/${pathSegment(groupId)}`);
      return { success: true };
    },
  });

  // ── Member ──────────────────────────────────────────

  rl.registerAction("member.create", {
    access: "write",
    description: "Invite a member to the organization",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Email address" }),
        type: t.Number({ description: "Member type (0=Owner, 1=Admin, 2=User, 3=Manager)" }),
        accessAll: t.Boolean({ description: "Access all collections" }),
        collections: t.Optional(t.Array(t.Unknown(), { description: "Array of collection IDs" })),
        externalId: t.Optional(t.String({ description: "External ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { email, type, accessAll, collections, externalId } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        email,
        type,
        AccessAll: accessAll,
      };
      if (collections) {
        body.collections = (collections as string[]).map((id) => ({
          id,
          ReadOnly: false,
        }));
      }
      if (externalId) body.externalId = externalId;
      return authedRequest(ctx, "POST", "members/", body);
    },
  });

  rl.registerAction("member.get", {
    access: "read",
    description: "Get a member by ID",
    inputSchema: t.Object(
      {
        memberId: t.String({ description: "Member ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { memberId } = input as { memberId: string };
      return authedRequest(ctx, "GET", `members/${pathSegment(memberId)}`);
    },
  });

  rl.registerAction("member.list", {
    access: "read",
    description: "List all members",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = (await authedRequest(ctx, "GET", "members")) as {
        data: unknown[];
      };
      if (limit) return data.data.slice(0, limit);
      return data.data;
    },
  });

  rl.registerAction("member.getGroups", {
    access: "read",
    description: "Get group IDs for a member",
    inputSchema: t.Object(
      {
        memberId: t.String({ description: "Member ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { memberId } = input as { memberId: string };
      const groupIds = (await authedRequest(
        ctx,
        "GET",
        `members/${pathSegment(memberId)}/group-ids`,
      )) as string[];
      return groupIds.map((groupId) => ({ groupId }));
    },
  });

  rl.registerAction("member.update", {
    access: "write",
    description: "Update a member",
    inputSchema: t.Object(
      {
        memberId: t.String({ description: "Member ID" }),
        type: t.Optional(t.Number({ description: "Member type (0=Owner, 1=Admin, 2=User, 3=Manager)" })),
        accessAll: t.Optional(t.Boolean({ description: "Access all collections" })),
        collections: t.Optional(t.Array(t.Unknown(), { description: "Array of collection IDs" })),
        externalId: t.Optional(t.String({ description: "External ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { memberId, type, accessAll, collections, externalId } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (accessAll !== undefined) body.AccessAll = accessAll;
      if (type !== undefined) body.Type = type;
      if (collections) {
        body.collections = (collections as string[]).map((id) => ({
          id,
          ReadOnly: false,
        }));
      }
      if (externalId) body.externalId = externalId;
      return authedRequest(
        ctx,
        "PUT",
        `members/${pathSegment(memberId)}`,
        body,
      );
    },
  });

  rl.registerAction("member.updateGroups", {
    access: "write",
    description: "Set the group IDs for a member",
    inputSchema: t.Object(
      {
        memberId: t.String({ description: "Member ID" }),
        groupIds: t.Array(t.Unknown(), { description: "Array of group IDs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { memberId, groupIds } = input as {
        memberId: string;
        groupIds: string[];
      };
      await authedRequest(
        ctx,
        "PUT",
        `members/${pathSegment(memberId)}/group-ids`,
        {
          groupIds,
        },
      );
      return { success: true };
    },
  });

  rl.registerAction("member.delete", {
    access: "write",
    description: "Remove a member from the organization",
    inputSchema: t.Object(
      {
        memberId: t.String({ description: "Member ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { memberId } = input as { memberId: string };
      await authedRequest(ctx, "DELETE", `members/${pathSegment(memberId)}`);
      return { success: true };
    },
  });
}
