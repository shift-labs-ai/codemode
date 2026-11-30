import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { grafanaCredential } from "./credentials.js";
import * as t from "typebox";

function gf(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, grafanaCredential, "grafana", {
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

export default function grafana(rl: CodemodePluginAPI) {
  rl.setName("grafana");
  rl.setVersion("0.1.0");
  rl.setCredential(grafanaCredential);

  rl.setConnectionSchema({
    baseUrl: {
      type: "string",
      required: true,
      description: "Grafana base URL (e.g. https://grafana.example.com)",
      env: "GRAFANA_URL",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "Grafana API key or service account token",
      env: "GRAFANA_API_KEY",
    },
  });

  // ── Dashboard ───────────────────────────────────────

  rl.registerAction("dashboard.create", {
    access: "write",
    description: "Create or save a dashboard",
    inputSchema: t.Object(
      {
        dashboard: t.Record(t.String(), t.Unknown(), { description: "Dashboard JSON model" }),
        folderId: t.Optional(t.Number({ description: "Folder ID" })),
        overwrite: t.Optional(t.Boolean({ description: "Overwrite existing" })),
        message: t.Optional(t.String({ description: "Save message" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { dashboard, folderId, overwrite, message } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { dashboard };
      if (folderId !== undefined) body.folderId = folderId;
      if (overwrite !== undefined) body.overwrite = overwrite;
      if (message) body.message = message;
      return gf(ctx, "POST", "dashboards/db", body);
    },
  });

  rl.registerAction("dashboard.get", {
    access: "read",
    description: "Get a dashboard by UID",
    inputSchema: t.Object(
      {
        uid: t.String({ description: "Dashboard UID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return gf(
        ctx,
        "GET",
        `dashboards/uid/${pathSegment((input as { uid: string }).uid)}`,
      );
    },
  });

  rl.registerAction("dashboard.list", {
    access: "read",
    description: "Search dashboards",
    inputSchema: t.Object(
      {
        query: t.Optional(t.String({ description: "Search query" })),
        tag: t.Optional(t.String({ description: "Filter by tag" })),
        type: t.Optional(t.String({ description: "dash-db or dash-folder" })),
        folderId: t.Optional(t.Number({ description: "Filter by folder ID" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { query, tag, type, folderId, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (query) qs.query = query;
      if (tag) qs.tag = tag;
      if (type) qs.type = type;
      if (folderId !== undefined) qs.folderIds = folderId;
      if (limit) qs.limit = limit;
      return gf(ctx, "GET", "search", undefined, qs);
    },
  });

  rl.registerAction("dashboard.delete", {
    access: "write",
    description: "Delete a dashboard by UID",
    inputSchema: t.Object(
      {
        uid: t.String({ description: "Dashboard UID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return gf(
        ctx,
        "DELETE",
        `dashboards/uid/${pathSegment((input as { uid: string }).uid)}`,
      );
    },
  });

  rl.registerAction("dashboard.update", {
    access: "write",
    description: "Update an existing dashboard",
    inputSchema: t.Object(
      {
        uid: t.String({ description: "Dashboard UID to update" }),
        dashboard: t.Record(t.String(), t.Unknown(), { description: "Updated dashboard JSON model" }),
        folderId: t.Optional(t.Number({ description: "Folder ID" })),
        message: t.Optional(t.String({ description: "Save message" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { uid, dashboard, folderId, message } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {
        dashboard: { ...(dashboard as Record<string, unknown>), uid },
        overwrite: true,
      };
      if (folderId !== undefined) body.folderId = folderId;
      if (message) body.message = message;
      return gf(ctx, "POST", "dashboards/db", body);
    },
  });

  // ── Team ────────────────────────────────────────────

  rl.registerAction("team.create", {
    access: "write",
    description: "Create a team",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Team name" }),
        email: t.Optional(t.String({ description: "Team email" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name, email } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { name };
      if (email) body.email = email;
      return gf(ctx, "POST", "teams", body);
    },
  });

  rl.registerAction("team.get", {
    access: "read",
    description: "Get a team by ID",
    inputSchema: t.Object(
      {
        teamId: t.Number({ description: "Team ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return gf(
        ctx,
        "GET",
        `teams/${pathSegment((input as { teamId: number }).teamId)}`,
      );
    },
  });

  rl.registerAction("team.list", {
    access: "read",
    description: "Search teams",
    inputSchema: t.Object(
      {
        query: t.Optional(t.String({ description: "Search by name" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
        page: t.Optional(t.Number({ description: "Page number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { query, limit, page } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (query) qs.query = query;
      if (limit) qs.perpage = limit;
      if (page) qs.page = page;
      const data = (await gf(
        ctx,
        "GET",
        "teams/search",
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.teams;
    },
  });

  rl.registerAction("team.update", {
    access: "write",
    description: "Update a team",
    inputSchema: t.Object(
      {
        teamId: t.Number({ description: "Team ID" }),
        name: t.Optional(t.String({ description: "New name" })),
        email: t.Optional(t.String({ description: "New email" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, name, email } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (name) body.name = name;
      if (email) body.email = email;
      return gf(ctx, "PUT", `teams/${pathSegment(teamId)}`, body);
    },
  });

  rl.registerAction("team.delete", {
    access: "write",
    description: "Delete a team",
    inputSchema: t.Object(
      {
        teamId: t.Number({ description: "Team ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return gf(
        ctx,
        "DELETE",
        `teams/${pathSegment((input as { teamId: number }).teamId)}`,
      );
    },
  });

  // ── Team Member ─────────────────────────────────────

  rl.registerAction("teamMember.add", {
    access: "write",
    description: "Add a user to a team",
    inputSchema: t.Object(
      {
        teamId: t.Number({ description: "Team ID" }),
        userId: t.Number({ description: "User ID to add" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, userId } = input as { teamId: number; userId: number };
      return gf(ctx, "POST", `teams/${pathSegment(teamId)}/members`, {
        userId,
      });
    },
  });

  rl.registerAction("teamMember.remove", {
    access: "write",
    description: "Remove a user from a team",
    inputSchema: t.Object(
      {
        teamId: t.Number({ description: "Team ID" }),
        userId: t.Number({ description: "User ID to remove" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { teamId, userId } = input as { teamId: number; userId: number };
      return gf(
        ctx,
        "DELETE",
        `teams/${pathSegment(teamId)}/members/${pathSegment(userId)}`,
      );
    },
  });

  rl.registerAction("teamMember.list", {
    access: "read",
    description: "List members of a team",
    inputSchema: t.Object(
      {
        teamId: t.Number({ description: "Team ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return gf(
        ctx,
        "GET",
        `teams/${pathSegment((input as { teamId: number }).teamId)}/members`,
      );
    },
  });

  // ── User (Org) ──────────────────────────────────────

  rl.registerAction("user.create", {
    access: "write",
    description: "Add a user to the current organization",
    inputSchema: t.Object(
      {
        loginOrEmail: t.String({ description: "Login name or email" }),
        role: t.String({ description: "Viewer, Editor, or Admin" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { loginOrEmail, role } = input as {
        loginOrEmail: string;
        role: string;
      };
      return gf(ctx, "POST", "org/users", { loginOrEmail, role });
    },
  });

  rl.registerAction("user.list", {
    access: "read",
    description: "List users in the current organization",
    async execute(_input, ctx) {
      return gf(ctx, "GET", "org/users");
    },
  });

  rl.registerAction("user.update", {
    access: "write",
    description: "Update a user's role in the organization",
    inputSchema: t.Object(
      {
        userId: t.Number({ description: "User ID" }),
        role: t.String({ description: "Viewer, Editor, or Admin" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { userId, role } = input as { userId: number; role: string };
      return gf(ctx, "PATCH", `org/users/${pathSegment(userId)}`, { role });
    },
  });

  rl.registerAction("user.delete", {
    access: "write",
    description: "Remove a user from the organization",
    inputSchema: t.Object(
      {
        userId: t.Number({ description: "User ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return gf(
        ctx,
        "DELETE",
        `org/users/${pathSegment((input as { userId: number }).userId)}`,
      );
    },
  });
}
