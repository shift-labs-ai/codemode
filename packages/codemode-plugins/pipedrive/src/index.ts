import {
  type ActionContext,
  answerFailed,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { pipedriveCredential } from "./credentials.js";
import * as t from "typebox";

async function api(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
  version: "v1" | "v2" = "v2",
): Promise<unknown> {
  const json = (await credentialJson(ctx, pipedriveCredential, "pipedrive", {
    target: version,
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  })) as Record<string, unknown>;
  if (json.success === false)
    throw answerFailed("pipedrive", {
      code: json.errorCode,
      message: json.error,
    });
  return json.data ?? json;
}

async function paginate(
  ctx: ActionContext,
  path: string,
  qs: Record<string, unknown> = {},
): Promise<unknown[]> {
  const results: unknown[] = [];
  qs.limit = 500;
  let cursor: string | undefined;
  do {
    if (cursor) qs.cursor = cursor;
    const json = (await credentialJson(ctx, pipedriveCredential, "pipedrive", {
      target: "v2",
      path,
      query: qs,
    })) as Record<string, unknown>;
    const data = json.data;
    if (Array.isArray(data)) results.push(...data);
    cursor = (json.additional_data as Record<string, unknown> | undefined)
      ?.next_cursor as string | undefined;
    if (!cursor) break;
  } while (true);
  return results;
}

function registerCrud(
  rl: CodemodePluginAPI,
  resource: string,
  endpoint: string,
  opts?: {
    hasSearch?: boolean;
    hasDuplicate?: boolean;
    updateMethod?: string;
  },
) {
  const updateMethod = (opts?.updateMethod ?? "PATCH") as HttpMethod;

  rl.registerAction(`${resource}.create`, {
    access: "write",
    description: `Create a ${resource}`,
    inputSchema: t.Object(
      {
        data: t.Record(t.String(), t.Unknown(), { description: `Fields for the new ${resource}` }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "POST",
        endpoint,
        (input as Record<string, unknown>).data as Record<string, unknown>,
      );
    },
  });

  rl.registerAction(`${resource}.get`, {
    access: "read",
    description: `Get a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "GET",
        `${endpoint}/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction(`${resource}.list`, {
    access: "read",
    description: `List ${resource}s`,
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        filterId: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.filterId) qs.filter_id = p.filterId;
      if (p.limit) {
        qs.limit = p.limit;
        return api(ctx, "GET", endpoint, undefined, qs);
      }
      return paginate(ctx, endpoint, qs);
    },
  });

  rl.registerAction(`${resource}.update`, {
    access: "write",
    description: `Update a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.Number(),
        data: t.Record(t.String(), t.Unknown(), { description: `Fields to update` }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        updateMethod,
        `${endpoint}/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  rl.registerAction(`${resource}.delete`, {
    access: "write",
    description: `Delete a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "DELETE",
        `${endpoint}/${pathSegment((input as Record<string, unknown>).id)}`,
      );
      return { success: true };
    },
  });

  if (opts?.hasSearch) {
    rl.registerAction(`${resource}.search`, {
      access: "read",
      description: `Search ${resource}s`,
      inputSchema: t.Object(
        {
          term: t.String(),
          exactMatch: t.Optional(t.Boolean()),
          limit: t.Optional(t.Number()),
          fields: t.Optional(t.String({ description: "Comma-separated fields to search" })),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        const p = input as Record<string, unknown>;
        const qs: Record<string, unknown> = { term: p.term };
        if (p.exactMatch) qs.exact_match = true;
        if (p.limit) qs.limit = p.limit;
        if (p.fields) qs.fields = p.fields;
        // Search uses v1 API
        const res = (await api(
          ctx,
          "GET",
          `${endpoint}/search`,
          undefined,
          qs,
          "v1",
        )) as Record<string, unknown>;
        if (Array.isArray(res))
          return (res as Array<Record<string, unknown>>).map(
            (r) => r.item ?? r,
          );
        return res;
      },
    });
  }

  if (opts?.hasDuplicate) {
    rl.registerAction(`${resource}.duplicate`, {
      access: "write",
      description: `Duplicate a ${resource}`,
      inputSchema: t.Object(
        {
          id: t.Number(),
        },
        { additionalProperties: false },
      ),
      async execute(input, ctx) {
        return api(
          ctx,
          "POST",
          `${endpoint}/${pathSegment((input as Record<string, unknown>).id)}/duplicate`,
        );
      },
    });
  }
}

export default function pipedrive(rl: CodemodePluginAPI) {
  rl.setName("pipedrive");
  rl.setVersion("0.1.0");
  rl.setCredential(pipedriveCredential);
  rl.setConnectionSchema({
    apiToken: {
      type: "string",
      required: true,
      description: "Pipedrive API token",
      env: "PIPEDRIVE_API_TOKEN",
    },
  });

  // ── Activity ────────────────────────────────────────
  registerCrud(rl, "activity", "activities");

  // ── Deal ────────────────────────────────────────────
  registerCrud(rl, "deal", "deals", { hasSearch: true, hasDuplicate: true });

  // ── Deal Product ────────────────────────────────────
  rl.registerAction("dealProduct.add", {
    access: "write",
    description: "Add a product to a deal",
    inputSchema: t.Object(
      {
        dealId: t.Number(),
        productId: t.Number(),
        itemPrice: t.Number(),
        quantity: t.Number(),
        discount: t.Optional(t.Number()),
        discountType: t.Optional(t.String({ description: "percentage or amount" })),
        comments: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { dealId, ...body } = input as Record<string, unknown>;
      return api(ctx, "POST", `deals/${pathSegment(dealId)}/products`, {
        product_id: body.productId,
        item_price: body.itemPrice,
        quantity: body.quantity,
        ...(body.discount !== undefined ? { discount: body.discount } : {}),
        ...(body.discountType ? { discount_type: body.discountType } : {}),
        ...(body.comments ? { comments: body.comments } : {}),
      });
    },
  });

  rl.registerAction("dealProduct.list", {
    access: "read",
    description: "List products of a deal",
    inputSchema: t.Object(
      {
        dealId: t.Number(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.limit = p.limit;
      return api(
        ctx,
        "GET",
        `deals/${pathSegment(p.dealId)}/products`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("dealProduct.update", {
    access: "write",
    description: "Update a product in a deal",
    inputSchema: t.Object(
      {
        dealId: t.Number(),
        productAttachmentId: t.Number(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "PATCH",
        `deals/${pathSegment(p.dealId)}/products/${pathSegment(p.productAttachmentId)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("dealProduct.remove", {
    access: "write",
    description: "Remove a product from a deal",
    inputSchema: t.Object(
      {
        dealId: t.Number(),
        productAttachmentId: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      await api(
        ctx,
        "DELETE",
        `deals/${pathSegment(p.dealId)}/products/${pathSegment(p.productAttachmentId)}`,
      );
      return { success: true };
    },
  });

  // ── File (skip create/download — binary) ────────────
  rl.registerAction("file.get", {
    access: "read",
    description: "Get file metadata",
    inputSchema: t.Object(
      {
        id: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "GET",
        `files/${pathSegment((input as Record<string, unknown>).id)}`,
        undefined,
        undefined,
        "v1",
      );
    },
  });

  rl.registerAction("file.delete", {
    access: "write",
    description: "Delete a file",
    inputSchema: t.Object(
      {
        id: t.Number(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await api(
        ctx,
        "DELETE",
        `files/${pathSegment((input as Record<string, unknown>).id)}`,
        undefined,
        undefined,
        "v1",
      );
      return { success: true };
    },
  });

  rl.registerAction("file.update", {
    access: "write",
    description: "Update file metadata",
    inputSchema: t.Object(
      {
        id: t.Number(),
        name: t.Optional(t.String()),
        description: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...body } = input as Record<string, unknown>;
      return api(ctx, "PUT", `files/${pathSegment(id)}`, body, undefined, "v1");
    },
  });

  // ── Lead ────────────────────────────────────────────
  registerCrud(rl, "lead", "leads");

  // ── Note ────────────────────────────────────────────
  registerCrud(rl, "note", "notes");

  // ── Organization ────────────────────────────────────
  registerCrud(rl, "organization", "organizations", { hasSearch: true });

  // ── Person ──────────────────────────────────────────
  registerCrud(rl, "person", "persons", { hasSearch: true });

  // ── Product ─────────────────────────────────────────
  registerCrud(rl, "product", "products", { hasSearch: true });
}
