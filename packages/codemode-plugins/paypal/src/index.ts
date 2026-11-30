import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { paypalCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: unknown,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, paypalCredential, "paypal", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body !== undefined ? { json: body } : {}),
  });
}

export default function paypal(rl: CodemodePluginAPI) {
  rl.setName("paypal");
  rl.setVersion("0.1.0");
  rl.setCredential(paypalCredential);

  rl.setConnectionSchema({
    clientId: {
      type: "string",
      required: true,
      description: "PayPal client ID",
      env: "PAYPAL_CLIENT_ID",
    },
    secret: {
      type: "string",
      required: true,
      description: "PayPal secret",
      env: "PAYPAL_SECRET",
    },
    env: {
      type: "string",
      required: false,
      description: "live or sandbox (default sandbox)",
      env: "PAYPAL_ENV",
    },
  });

  rl.registerAction("payout.create", {
    access: "write",
    description: "Create a batch payout",
    inputSchema: t.Object(
      {
        senderBatchId: t.String({ description: "Unique batch ID" }),
        items: t.Array(t.Unknown(), { description: "Array of payout items [{receiver, amount: {value, currency}, recipient_type, note}]" }),
        emailSubject: t.Optional(t.String()),
        emailMessage: t.Optional(t.String()),
        note: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const header: Record<string, unknown> = {
        sender_batch_id: p.senderBatchId,
      };
      if (p.emailSubject) header.email_subject = p.emailSubject;
      if (p.emailMessage) header.email_message = p.emailMessage;
      if (p.note) header.note = p.note;
      return apiRequest(ctx, "POST", "payments/payouts", {
        sender_batch_header: header,
        items: p.items,
      });
    },
  });

  rl.registerAction("payout.get", {
    access: "read",
    description: "Get a batch payout by ID (returns items)",
    inputSchema: t.Object(
      {
        payoutBatchId: t.String(),
        limit: t.Optional(t.Number({ description: "Max items to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.limit) qs.page_size = p.limit;
      const data = (await apiRequest(
        ctx,
        "GET",
        `payments/payouts/${pathSegment(p.payoutBatchId)}`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.items;
    },
  });

  rl.registerAction("payoutItem.get", {
    access: "read",
    description: "Get a payout item by ID",
    inputSchema: t.Object(
      {
        payoutItemId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { payoutItemId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "GET",
        `payments/payouts-item/${pathSegment(payoutItemId)}`,
      );
    },
  });

  rl.registerAction("payoutItem.cancel", {
    access: "write",
    description: "Cancel an unclaimed payout item",
    inputSchema: t.Object(
      {
        payoutItemId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { payoutItemId } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `payments/payouts-item/${pathSegment(payoutItemId)}/cancel`,
      );
    },
  });
}
