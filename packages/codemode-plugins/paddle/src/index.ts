import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { paddleCredential } from "./credentials.js";
import * as t from "typebox";

/** A Paddle JSON call; an answer without success is a failure. */
async function apiRequest(
  ctx: ActionContext,
  endpoint: string,
  body: Record<string, unknown> = {},
): Promise<unknown> {
  const json = await credentialJson<Record<string, unknown>>(
    ctx,
    paddleCredential,
    "paddle",
    { target: "api", path: endpoint, method: "POST", json: body },
  );
  if (!json.success)
    throw new Error(`Paddle API error: ${JSON.stringify(json.error ?? json)}`);
  return json.response;
}

async function paginate(
  ctx: ActionContext,
  endpoint: string,
  body: Record<string, unknown> = {},
): Promise<unknown[]> {
  const all: unknown[] = [];
  body.results_per_page = 200;
  body.page = 1;
  let items: unknown[];
  do {
    const resp = await apiRequest(ctx, endpoint, { ...body });
    items = Array.isArray(resp) ? resp : [];
    all.push(...items);
    body.page = (body.page as number) + 1;
  } while (items.length === 200);
  return all;
}

export default function paddle(rl: CodemodePluginAPI) {
  rl.setName("paddle");
  rl.setVersion("0.1.0");
  rl.setCredential(paddleCredential);

  rl.setConnectionSchema({
    vendorId: {
      type: "string",
      required: true,
      description: "Paddle Vendor ID",
      env: "PADDLE_VENDOR_ID",
    },
    vendorAuthCode: {
      type: "string",
      required: true,
      description: "Paddle Vendor Auth Code",
      env: "PADDLE_VENDOR_AUTH_CODE",
    },
    sandbox: {
      type: "boolean",
      required: false,
      description: "Use sandbox environment (default false)",
    },
  });

  // ── Coupon ──────────────────────────────────────────

  rl.registerAction("coupon.create", {
    access: "write",
    description: "Create a coupon",
    inputSchema: t.Object(
      {
        couponType: t.String({ description: "product or checkout" }),
        discountType: t.String({ description: "flat or percentage" }),
        discountAmount: t.Number(),
        productIds: t.Optional(t.String({ description: "Comma-separated product IDs (for product coupon type)" })),
        currency: t.Optional(t.String({ description: "Currency code (required for flat discount)" })),
        allowedUses: t.Optional(t.Number()),
        couponCode: t.Optional(t.String()),
        couponPrefix: t.Optional(t.String()),
        expires: t.Optional(t.String({ description: "Expiry date YYYY-MM-DD" })),
        group: t.Optional(t.String()),
        recurring: t.Optional(t.Boolean()),
        numberOfCoupons: t.Optional(t.Number()),
        description: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {
        coupon_type: p.couponType,
        discount_type: p.discountType,
        discount_amount: p.discountAmount,
      };
      if (p.productIds) body.product_ids = p.productIds;
      if (p.currency) body.currency = p.currency;
      if (p.allowedUses) body.allowed_uses = p.allowedUses;
      if (p.couponCode) body.coupon_code = p.couponCode;
      if (p.couponPrefix) body.coupon_prefix = p.couponPrefix;
      if (p.expires) body.expires = p.expires;
      if (p.group) body.group = p.group;
      if (p.recurring !== undefined) body.recurring = p.recurring ? 1 : 0;
      if (p.numberOfCoupons) body.num_coupons = p.numberOfCoupons;
      if (p.description) body.description = p.description;
      const resp = (await apiRequest(
        ctx,
        "2.1/product/create_coupon",
        body,
      )) as Record<string, unknown>;
      return resp.coupon_codes;
    },
  });

  rl.registerAction("coupon.list", {
    access: "read",
    description: "List coupons for a product",
    inputSchema: t.Object(
      {
        productId: t.String({ description: "Product ID" }),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const resp = (await apiRequest(ctx, "2.0/product/list_coupons", {
        product_id: p.productId,
      })) as unknown[];
      if (p.limit) return resp.slice(0, p.limit as number);
      return resp;
    },
  });

  rl.registerAction("coupon.update", {
    access: "write",
    description: "Update a coupon by code or group",
    inputSchema: t.Object(
      {
        couponCode: t.Optional(t.String({ description: "Coupon code to update" })),
        group: t.Optional(t.String({ description: "Group name to update" })),
        newCouponCode: t.Optional(t.String()),
        newGroup: t.Optional(t.String()),
        allowedUses: t.Optional(t.Number()),
        currency: t.Optional(t.String()),
        discountAmount: t.Optional(t.Number()),
        expires: t.Optional(t.String()),
        productIds: t.Optional(t.String()),
        recurring: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.couponCode) body.coupon_code = p.couponCode;
      if (p.group) body.group = p.group;
      if (p.newCouponCode) body.new_coupon_code = p.newCouponCode;
      if (p.newGroup) body.new_group = p.newGroup;
      if (p.allowedUses) body.allowed_uses = p.allowedUses;
      if (p.currency) body.currency = p.currency;
      if (p.discountAmount) body.discount_amount = p.discountAmount;
      if (p.expires) body.expires = p.expires;
      if (p.productIds) body.product_ids = p.productIds;
      if (p.recurring !== undefined) body.recurring = p.recurring ? 1 : 0;
      return apiRequest(ctx, "2.1/product/update_coupon", body);
    },
  });

  // ── Payment ─────────────────────────────────────────

  rl.registerAction("payment.list", {
    access: "read",
    description: "List subscription payments",
    inputSchema: t.Object(
      {
        subscriptionId: t.Optional(t.Number()),
        plan: t.Optional(t.String()),
        state: t.Optional(t.String()),
        isPaid: t.Optional(t.Boolean()),
        from: t.Optional(t.String({ description: "YYYY-MM-DD" })),
        to: t.Optional(t.String({ description: "YYYY-MM-DD" })),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.subscriptionId) body.subscription_id = p.subscriptionId;
      if (p.plan) body.plan = p.plan;
      if (p.state) body.state = p.state;
      if (p.isPaid !== undefined) body.is_paid = p.isPaid ? 1 : 0;
      if (p.from) body.from = p.from;
      if (p.to) body.to = p.to;
      const resp = (await apiRequest(
        ctx,
        "2.0/subscription/payments",
        body,
      )) as unknown[];
      if (p.limit) return resp.slice(0, p.limit as number);
      return resp;
    },
  });

  rl.registerAction("payment.reschedule", {
    access: "write",
    description: "Reschedule a payment",
    inputSchema: t.Object(
      {
        paymentId: t.Number(),
        date: t.String({ description: "New payment date YYYY-MM-DD" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { paymentId, date } = input as Record<string, unknown>;
      return apiRequest(ctx, "2.0/subscription/payments_reschedule", {
        payment_id: paymentId,
        date,
      });
    },
  });

  // ── Plan ────────────────────────────────────────────

  rl.registerAction("plan.get", {
    access: "read",
    description: "Get a subscription plan by ID",
    inputSchema: t.Object(
      {
        planId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { planId } = input as Record<string, unknown>;
      return apiRequest(ctx, "2.0/subscription/plans", {
        plan: planId,
      });
    },
  });

  rl.registerAction("plan.list", {
    access: "read",
    description: "List all subscription plans",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const resp = (await apiRequest(
        ctx,
        "2.0/subscription/plans",
      )) as unknown[];
      const limit = (input as Record<string, unknown>)?.limit;
      if (limit) return resp.slice(0, limit as number);
      return resp;
    },
  });

  // ── Product ─────────────────────────────────────────

  rl.registerAction("product.list", {
    access: "read",
    description: "List all products",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const resp = (await apiRequest(
        ctx,
        "2.0/product/get_products",
      )) as Record<string, unknown>;
      const products = (resp.products ?? resp) as unknown[];
      const limit = (input as Record<string, unknown>)?.limit;
      if (limit) return products.slice(0, limit as number);
      return products;
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.list", {
    access: "read",
    description: "List subscription users",
    inputSchema: t.Object(
      {
        state: t.Optional(t.String({ description: "active, past_due, trialing, paused, deleted" })),
        planId: t.Optional(t.String()),
        subscriptionId: t.Optional(t.String()),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.state) body.state = p.state;
      if (p.planId) body.plan_id = p.planId;
      if (p.subscriptionId) body.subscription_id = p.subscriptionId;
      if (p.limit) {
        body.results_per_page = p.limit;
        return apiRequest(ctx, "2.0/subscription/users", body);
      }
      return paginate(ctx, "2.0/subscription/users", body);
    },
  });
}
