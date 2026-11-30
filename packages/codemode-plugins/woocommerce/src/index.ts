import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { woocommerceCredential } from "./credentials.js";
import * as t from "typebox";
import type { TSchema } from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, woocommerceCredential, "woocommerce", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

function registerCrud(
  rl: CodemodePluginAPI,
  resource: string,
  plural: string,
  createSchema: Record<string, TSchema>,
) {
  rl.registerAction(`${resource}.create`, {
    access: "write",
    description: `Create a ${resource}`,
    inputSchema: t.Object(createSchema, { additionalProperties: false }),
    async execute(input, ctx) {
      return apiRequest(ctx, "POST", plural, input as Record<string, unknown>);
    },
  });

  rl.registerAction(`${resource}.get`, {
    access: "read",
    description: `Get a ${resource} by ID`,
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "GET",
        `${plural}/${pathSegment((input as Record<string, unknown>).id)}`,
      );
    },
  });

  rl.registerAction(`${resource}.list`, {
    access: "read",
    description: `List ${plural}`,
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        search: t.Optional(t.String()),
        status: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.per_page = p.limit;
      if (p.search) qs.search = p.search;
      if (p.status) qs.status = p.status;
      return apiRequest(ctx, "GET", plural, undefined, qs);
    },
  });

  rl.registerAction(`${resource}.update`, {
    access: "write",
    description: `Update a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "PUT",
        `${plural}/${pathSegment(p.id)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  rl.registerAction(`${resource}.delete`, {
    access: "write",
    description: `Delete a ${resource}`,
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        "DELETE",
        `${plural}/${pathSegment((input as Record<string, unknown>).id)}`,
        undefined,
        { force: "true" },
      );
    },
  });
}

export default function woocommerce(rl: CodemodePluginAPI) {
  rl.setName("woocommerce");
  rl.setVersion("0.1.0");
  rl.setCredential(woocommerceCredential);
  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "WooCommerce store URL",
      env: "WOOCOMMERCE_URL",
    },
    consumerKey: {
      type: "string",
      required: true,
      description: "WooCommerce consumer key",
      env: "WOOCOMMERCE_CONSUMER_KEY",
    },
    consumerSecret: {
      type: "string",
      required: true,
      description: "WooCommerce consumer secret",
      env: "WOOCOMMERCE_CONSUMER_SECRET",
    },
  });

  registerCrud(rl, "product", "products", {
    name: t.String(),
    type: t.Optional(t.String({ description: "simple, grouped, external, variable" })),
    regular_price: t.Optional(t.String()),
    description: t.Optional(t.String()),
    sku: t.Optional(t.String()),
  });

  registerCrud(rl, "order", "orders", {
    status: t.Optional(t.String({ description: "pending, processing, on-hold, completed, cancelled, refunded, failed" })),
    customer_id: t.Optional(t.Number()),
    line_items: t.Optional(t.Array(t.Unknown(), { description: "Array of { product_id, quantity }" })),
    payment_method: t.Optional(t.String()),
  });

  registerCrud(rl, "customer", "customers", {
    email: t.String(),
    first_name: t.Optional(t.String()),
    last_name: t.Optional(t.String()),
  });
}
