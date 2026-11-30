import {
  type ActionContext,
  credentialJson,
  credentialOk,
  type HttpMethod,
  jsonAnswer,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { netlifyCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, netlifyCredential, "netlify", {
    target: "api",
    path,
    method,
    query,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

/** Page-numbered listing; the Link header only says whether a next page exists. */
async function paginate(
  ctx: ActionContext,
  path: string,
  query: Record<string, unknown> = {},
): Promise<unknown[]> {
  const all: unknown[] = [];
  let page = 0;
  const perPage = 100;
  while (true) {
    const response = await credentialOk(ctx, netlifyCredential, "netlify", {
      target: "api",
      path,
      query: { page, per_page: perPage, ...query },
    });
    const items = (await jsonAnswer(response)) as unknown[];
    all.push(...items);
    const link = response.headers.get("link") ?? "";
    if (!link.includes("next")) break;
    page++;
  }
  return all;
}

export default function netlify(rl: CodemodePluginAPI) {
  rl.setName("netlify");
  rl.setVersion("0.1.0");
  rl.setCredential(netlifyCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "Netlify personal access token",
      env: "NETLIFY_ACCESS_TOKEN",
    },
  });

  // ── Deploy ──────────────────────────────────────────

  rl.registerAction("deploy.cancel", {
    access: "write",
    description: "Cancel a deployment",
    inputSchema: t.Object(
      {
        deployId: t.String({ description: "Deploy ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { deployId } = input as Record<string, unknown>;
      return apiRequest(ctx, "POST", `deploys/${pathSegment(deployId)}/cancel`);
    },
  });

  rl.registerAction("deploy.create", {
    access: "write",
    description: "Create a new deployment for a site",
    inputSchema: t.Object(
      {
        siteId: t.String({ description: "Site ID" }),
        branch: t.Optional(t.String({ description: "Branch to deploy" })),
        title: t.Optional(t.String({ description: "Deploy title" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { siteId, branch, title } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      const qs: Record<string, unknown> = {};
      if (branch) body.branch = branch;
      if (title) qs.title = title;
      return apiRequest(
        ctx,
        "POST",
        `sites/${pathSegment(siteId)}/deploys`,
        body,
        qs,
      );
    },
  });

  rl.registerAction("deploy.get", {
    access: "read",
    description: "Get a deployment",
    inputSchema: t.Object(
      {
        siteId: t.String({ description: "Site ID" }),
        deployId: t.String({ description: "Deploy ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { siteId, deployId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `sites/${pathSegment(siteId)}/deploys/${pathSegment(deployId)}`,
      );
    },
  });

  rl.registerAction("deploy.list", {
    access: "read",
    description: "List deployments for a site",
    inputSchema: t.Object(
      {
        siteId: t.String({ description: "Site ID" }),
        limit: t.Optional(t.Number({ description: "Max results (default all)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { siteId, limit } = input as Record<string, unknown>;
      if (limit) {
        return apiRequest(
          ctx,
          "GET",
          `sites/${pathSegment(siteId)}/deploys`,
          undefined,
          {
            per_page: limit,
          },
        );
      }
      return paginate(ctx, `sites/${pathSegment(siteId)}/deploys`);
    },
  });

  // ── Site ────────────────────────────────────────────

  rl.registerAction("site.delete", {
    access: "write",
    description: "Delete a site",
    inputSchema: t.Object(
      {
        siteId: t.String({ description: "Site ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { siteId } = input as Record<string, unknown>;
      return apiRequest(ctx, "DELETE", `sites/${pathSegment(siteId)}`);
    },
  });

  rl.registerAction("site.get", {
    access: "read",
    description: "Get a site",
    inputSchema: t.Object(
      {
        siteId: t.String({ description: "Site ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { siteId } = input as Record<string, unknown>;
      return apiRequest(ctx, "GET", `sites/${pathSegment(siteId)}`);
    },
  });

  rl.registerAction("site.list", {
    access: "read",
    description: "List all sites",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results (default all)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const limit = (input as Record<string, unknown>)?.limit;
      if (limit) {
        return apiRequest(ctx, "GET", "sites", undefined, {
          filter: "all",
          per_page: limit,
        });
      }
      return paginate(ctx, "sites", { filter: "all" });
    },
  });
}
