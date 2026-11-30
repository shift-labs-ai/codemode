import {
  type ActionContext,
  credentialJson,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { unleashedSoftwareCredential } from "./credentials.js";
import * as t from "typebox";

/** An Unleashed read; Unleashed asks for a JSON Content-Type even on GET. */
function apiRequest(
  ctx: ActionContext,
  path: string,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, unleashedSoftwareCredential, "unleashedSoftware", {
    target: "api",
    path,
    query,
    headers: { "Content-Type": "application/json" },
  });
}

export default function unleashedSoftware(rl: CodemodePluginAPI) {
  rl.setName("unleashedSoftware");
  rl.setVersion("0.1.0");
  rl.setCredential(unleashedSoftwareCredential);
  rl.setConnectionSchema({
    apiId: {
      type: "string",
      required: true,
      description: "Unleashed API ID",
      env: "UNLEASHED_API_ID",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "Unleashed API Key",
      env: "UNLEASHED_API_KEY",
    },
  });

  rl.registerAction("salesOrder.list", {
    access: "read",
    description: "List sales orders",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        startDate: t.Optional(t.String({ description: "YYYY-MM-DD" })),
        endDate: t.Optional(t.String({ description: "YYYY-MM-DD" })),
        orderStatus: t.Optional(t.String({ description: "Comma-separated statuses" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.startDate) qs.startDate = p.startDate;
      if (p.endDate) qs.endDate = p.endDate;
      if (p.orderStatus) qs.orderStatus = p.orderStatus;
      if (p.limit) qs.pageSize = p.limit;
      const data = (await apiRequest(ctx, "SalesOrders/1", qs)) as Record<
        string,
        unknown
      >;
      return data.Items;
    },
  });

  rl.registerAction("stockOnHand.list", {
    access: "read",
    description: "List stock on hand",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
        asAtDate: t.Optional(t.String({ description: "YYYY-MM-DD" })),
        productCode: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (p.asAtDate) qs.asAtDate = p.asAtDate;
      if (p.productCode) qs.productCode = p.productCode;
      if (p.limit) qs.pageSize = p.limit;
      const data = (await apiRequest(ctx, "StockOnHand/1", qs)) as Record<
        string,
        unknown
      >;
      return data.Items;
    },
  });

  rl.registerAction("stockOnHand.get", {
    access: "read",
    description: "Get stock on hand for a product",
    inputSchema: t.Object(
      {
        productId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(
        ctx,
        `StockOnHand/${pathSegment((input as Record<string, unknown>).productId)}`,
      );
    },
  });
}
