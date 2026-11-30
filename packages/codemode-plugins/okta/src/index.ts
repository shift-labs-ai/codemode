import {
  type ActionContext,
  AuthError,
  credentialOk,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { oktaCredential } from "./credentials.js";
import * as t from "typebox";

async function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<{ data: unknown; linkHeader?: string }> {
  const res = await credentialOk(ctx, oktaCredential, "okta", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new AuthError("invalid_response");
    }
  }
  return { data, linkHeader: res.headers.get("link") ?? undefined };
}

async function paginate(
  ctx: ActionContext,
  path: string,
  qs: Record<string, unknown> = {},
): Promise<unknown[]> {
  const all: unknown[] = [];
  let after: string | undefined;
  do {
    if (after) qs.after = after;
    qs.limit = 200;
    const { data, linkHeader } = await apiRequest(
      ctx,
      "GET",
      path,
      undefined,
      qs,
    );
    const items = Array.isArray(data) ? data : [];
    all.push(...items);
    after = undefined;
    if (linkHeader) {
      const match = linkHeader.match(/after=([^&>]+)/);
      if (match) after = match[1];
    }
  } while (after);
  return all;
}

export default function okta(rl: CodemodePluginAPI) {
  rl.setName("okta");
  rl.setVersion("0.1.0");
  rl.setCredential(oktaCredential);

  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Okta org URL (e.g. https://yourorg.okta.com)",
      env: "OKTA_URL",
    },
    apiToken: {
      type: "string",
      required: true,
      description: "Okta API token (SSWS)",
      env: "OKTA_API_TOKEN",
    },
  });

  rl.registerAction("user.create", {
    access: "write",
    description: "Create a new user in Okta",
    inputSchema: t.Object(
      {
        firstName: t.String(),
        lastName: t.String(),
        login: t.String({ description: "Username (must be email)" }),
        email: t.String(),
        activate: t.Optional(t.Boolean({ description: "Activate user immediately (default true)" })),
        password: t.Optional(t.String()),
        profile: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Additional profile fields (city, department, displayName, etc.)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        profile: {
          firstName: p.firstName,
          lastName: p.lastName,
          login: p.login,
          email: p.email,
          ...((p.profile as Record<string, unknown>) ?? {}),
        },
      };
      if (p.password) {
        body.credentials = { password: { value: p.password } };
      }
      const qs: Record<string, unknown> = {
        activate: p.activate !== false ? "true" : "false",
      };
      const { data } = await apiRequest(ctx, "POST", "users/", body, qs);
      return data;
    },
  });

  rl.registerAction("user.get", {
    access: "read",
    description: "Get user details by ID or login",
    inputSchema: t.Object(
      {
        userId: t.String({ description: "User ID or login (email)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { userId } = input as Record<string, unknown>;
      const { data } = await apiRequest(
        ctx,
        "GET",
        `users/${pathSegment(userId)}`,
      );
      return data;
    },
  });

  rl.registerAction("user.list", {
    access: "read",
    description: "List users (with optional search query)",
    inputSchema: t.Object(
      {
        search: t.Optional(t.String({ description: 'Search/filter query, e.g. profile.lastName sw "Smi"' })),
        limit: t.Optional(t.Number({ description: "Max results (default all)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.search) qs.search = p.search;
      if (p.limit) {
        qs.limit = p.limit;
        const { data } = await apiRequest(ctx, "GET", "users/", undefined, qs);
        return data;
      }
      return paginate(ctx, "users/", qs);
    },
  });

  rl.registerAction("user.update", {
    access: "write",
    description: "Update a user's profile",
    inputSchema: t.Object(
      {
        userId: t.String({ description: "User ID" }),
        profile: t.Record(t.String(), t.Unknown(), { description: "Profile fields to update (firstName, lastName, email, login, city, department, etc.)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { userId, profile } = input as Record<string, unknown>;
      const { data } = await apiRequest(
        ctx,
        "POST",
        `users/${pathSegment(userId)}`,
        {
          profile,
        },
      );
      return data;
    },
  });

  rl.registerAction("user.delete", {
    access: "write",
    description: "Delete (deactivate and then delete) a user",
    inputSchema: t.Object(
      {
        userId: t.String({ description: "User ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { userId } = input as Record<string, unknown>;
      await apiRequest(ctx, "DELETE", `users/${pathSegment(userId)}`);
      return { success: true };
    },
  });
}
