import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { boxCredential } from "./credentials.js";
import * as tb from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, boxCredential, "box", {
    target: "api",
    path,
    method,
    query,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

async function paginateAll(
  ctx: ActionContext,
  path: string,
  property: string,
  query?: Record<string, unknown>,
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let offset = 0;
  const size = 100;

  while (true) {
    const data = (await apiRequest(ctx, "GET", path, undefined, {
      ...query,
      limit: size,
      offset,
    })) as Record<string, unknown>;
    const items = (data[property] as unknown[]) ?? [];
    results.push(...items);
    if (limit && results.length >= limit) return results.slice(0, limit);
    if (items.length === 0) break;
    offset += size;
  }
  return results;
}

export default function box(rl: CodemodePluginAPI) {
  rl.setName("box");
  rl.setVersion("0.1.0");
  rl.setCredential(boxCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Box OAuth2 access token (or developer token for testing)",
      env: "BOX_ACCESS_TOKEN",
    },
  });

  // ── File ────────────────────────────────────────────

  rl.registerAction("file.copy", {
    access: "write",
    description: "Copy a file to a folder",
    inputSchema: tb.Object(
      {
        fileId: tb.String({ description: "File ID" }),
        parentId: tb.String({ description: "Destination folder ID (0 for root)" }),
        name: tb.Optional(tb.String({ description: "New name for the copy" })),
        version: tb.Optional(tb.String({ description: "Specific version to copy" })),
        fields: tb.Optional(tb.String({ description: "Comma-separated fields to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { fileId, parentId, name, version, fields } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { parent: { id: parentId || "0" } };
      if (name) body.name = name;
      if (version) body.version = version;
      const qs: Record<string, unknown> = {};
      if (fields) qs.fields = fields;
      return apiRequest(
        ctx,
        "POST",
        `files/${pathSegment(fileId)}/copy`,
        body,
        qs,
      );
    },
  });

  rl.registerAction("file.delete", {
    access: "write",
    description: "Delete a file",
    inputSchema: tb.Object(
      {
        fileId: tb.String({ description: "File ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { fileId } = input as { fileId: string };
      await apiRequest(ctx, "DELETE", `files/${pathSegment(fileId)}`);
      return { success: true };
    },
  });

  rl.registerAction("file.get", {
    access: "read",
    description: "Get file metadata",
    inputSchema: tb.Object(
      {
        fileId: tb.String({ description: "File ID" }),
        fields: tb.Optional(tb.String({ description: "Comma-separated fields to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { fileId, fields } = input as { fileId: string; fields?: string };
      const qs: Record<string, unknown> = {};
      if (fields) qs.fields = fields;
      return apiRequest(
        ctx,
        "GET",
        `files/${pathSegment(fileId)}`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("file.search", {
    access: "read",
    description: "Search for files",
    inputSchema: tb.Object(
      {
        query: tb.String({ description: "Search query" }),
        limit: tb.Optional(tb.Number({ description: "Max results" })),
        contentTypes: tb.Optional(tb.String({ description: "Comma-separated content types (name, description, file_content, comments, tags)" })),
        createdAtRange: tb.Optional(tb.String({ description: "Date range: from,to (ISO 8601)" })),
        updatedAtRange: tb.Optional(tb.String({ description: "Date range: from,to (ISO 8601)" })),
        ancestorFolderIds: tb.Optional(tb.String({ description: "Comma-separated folder IDs to search within" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        query,
        limit,
        contentTypes,
        createdAtRange,
        updatedAtRange,
        ancestorFolderIds,
      } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { type: "file", query };
      if (contentTypes) qs.content_types = contentTypes;
      if (createdAtRange) qs.created_at_range = createdAtRange;
      if (updatedAtRange) qs.updated_at_range = updatedAtRange;
      if (ancestorFolderIds) qs.ancestor_folder_ids = ancestorFolderIds;
      return paginateAll(
        ctx,
        "search",
        "entries",
        qs,
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("file.share", {
    access: "write",
    description: "Share a file (create a collaboration)",
    inputSchema: tb.Object(
      {
        fileId: tb.String({ description: "File ID" }),
        role: tb.String({ description: "Role: editor, viewer, previewer, uploader, previewer_uploader, viewer_uploader, co-owner" }),
        accessibleByType: tb.String({ description: "'user' or 'group'" }),
        accessibleById: tb.Optional(tb.String({ description: "User/group ID (use this or email)" })),
        email: tb.Optional(tb.String({ description: "User email (alternative to ID, only for user type)" })),
        canViewPath: tb.Optional(tb.Boolean({ description: "Can view path to this item" })),
        expiresAt: tb.Optional(tb.String({ description: "Expiration date (ISO 8601)" })),
        notify: tb.Optional(tb.Boolean({ description: "Send notification email" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        fileId,
        role,
        accessibleByType,
        accessibleById,
        email,
        canViewPath,
        expiresAt,
        notify,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        item: { id: fileId, type: "file" },
        role,
        accessible_by: {} as Record<string, unknown>,
      };
      const accessible = body.accessible_by as Record<string, unknown>;
      accessible.type = accessibleByType;
      if (email) accessible.login = email;
      else if (accessibleById) accessible.id = accessibleById;
      if (canViewPath !== undefined) body.can_view_path = canViewPath;
      if (expiresAt) body.expires_at = expiresAt;
      const qs: Record<string, unknown> = {};
      if (notify !== undefined) qs.notify = notify;
      return apiRequest(ctx, "POST", "collaborations", body, qs);
    },
  });

  // ── Folder ──────────────────────────────────────────

  rl.registerAction("folder.create", {
    access: "write",
    description: "Create a folder",
    inputSchema: tb.Object(
      {
        name: tb.String({ description: "Folder name" }),
        parentId: tb.Optional(tb.String({ description: "Parent folder ID (0 for root)" })),
        fields: tb.Optional(tb.String({ description: "Comma-separated fields to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, parentId, fields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        name,
        parent: { id: parentId || "0" },
      };
      const qs: Record<string, unknown> = {};
      if (fields) qs.fields = fields;
      return apiRequest(ctx, "POST", "folders", body, qs);
    },
  });

  rl.registerAction("folder.delete", {
    access: "write",
    description: "Delete a folder",
    inputSchema: tb.Object(
      {
        folderId: tb.String({ description: "Folder ID" }),
        recursive: tb.Optional(tb.Boolean({ description: "Delete non-empty folder recursively" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { folderId, recursive } = input as {
        folderId: string;
        recursive?: boolean;
      };
      await apiRequest(
        ctx,
        "DELETE",
        `folders/${pathSegment(folderId)}`,
        undefined,
        {
          recursive: recursive ?? false,
        },
      );
      return { success: true };
    },
  });

  rl.registerAction("folder.get", {
    access: "read",
    description: "Get folder metadata",
    inputSchema: tb.Object(
      {
        folderId: tb.String({ description: "Folder ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { folderId } = input as { folderId: string };
      return apiRequest(ctx, "GET", `folders/${pathSegment(folderId)}`);
    },
  });

  rl.registerAction("folder.search", {
    access: "read",
    description: "Search for folders",
    inputSchema: tb.Object(
      {
        query: tb.String({ description: "Search query" }),
        limit: tb.Optional(tb.Number({ description: "Max results" })),
        contentTypes: tb.Optional(tb.String({ description: "Comma-separated content types" })),
        createdAtRange: tb.Optional(tb.String({ description: "Date range: from,to (ISO 8601)" })),
        updatedAtRange: tb.Optional(tb.String({ description: "Date range: from,to (ISO 8601)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { query, limit, contentTypes, createdAtRange, updatedAtRange } =
        (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { type: "folder", query };
      if (contentTypes) qs.content_types = contentTypes;
      if (createdAtRange) qs.created_at_range = createdAtRange;
      if (updatedAtRange) qs.updated_at_range = updatedAtRange;
      return paginateAll(
        ctx,
        "search",
        "entries",
        qs,
        limit as number | undefined,
      );
    },
  });

  rl.registerAction("folder.share", {
    access: "write",
    description: "Share a folder (create a collaboration)",
    inputSchema: tb.Object(
      {
        folderId: tb.String({ description: "Folder ID" }),
        role: tb.String({ description: "Role: editor, viewer, previewer, uploader, previewer_uploader, viewer_uploader, co-owner" }),
        accessibleByType: tb.String({ description: "'user' or 'group'" }),
        accessibleById: tb.Optional(tb.String({ description: "User/group ID" })),
        email: tb.Optional(tb.String({ description: "User email (alternative to ID)" })),
        canViewPath: tb.Optional(tb.Boolean({ description: "Can view path" })),
        expiresAt: tb.Optional(tb.String({ description: "Expiration (ISO 8601)" })),
        notify: tb.Optional(tb.Boolean({ description: "Send notification" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        folderId,
        role,
        accessibleByType,
        accessibleById,
        email,
        canViewPath,
        expiresAt,
        notify,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        item: { id: folderId, type: "folder" },
        role,
        accessible_by: {} as Record<string, unknown>,
      };
      const accessible = body.accessible_by as Record<string, unknown>;
      accessible.type = accessibleByType;
      if (email) accessible.login = email;
      else if (accessibleById) accessible.id = accessibleById;
      if (canViewPath !== undefined) body.can_view_path = canViewPath;
      if (expiresAt) body.expires_at = expiresAt;
      const qs: Record<string, unknown> = {};
      if (notify !== undefined) qs.notify = notify;
      return apiRequest(ctx, "POST", "collaborations", body, qs);
    },
  });

  rl.registerAction("folder.update", {
    access: "write",
    description: "Update a folder (move, rename, tag)",
    inputSchema: tb.Object(
      {
        folderId: tb.String({ description: "Folder ID" }),
        name: tb.Optional(tb.String({ description: "New name" })),
        parentId: tb.Optional(tb.String({ description: "Move to this parent folder ID" })),
        description: tb.Optional(tb.String({ description: "Description" })),
        tags: tb.Optional(tb.String({ description: "Comma-separated tags" })),
        fields: tb.Optional(tb.String({ description: "Fields to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { folderId, name, parentId, description, tags, fields } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (name) body.name = name;
      if (parentId) body.parent = { id: parentId };
      if (description) body.description = description;
      if (tags) body.tags = (tags as string).split(",").map((t) => t.trim());
      const qs: Record<string, unknown> = {};
      if (fields) qs.fields = fields;
      return apiRequest(
        ctx,
        "PUT",
        `folders/${pathSegment(folderId)}`,
        body,
        qs,
      );
    },
  });
}
