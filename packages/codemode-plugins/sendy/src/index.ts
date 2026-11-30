import {
  type ActionContext,
  credentialOk,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { sendyCredential } from "./credentials.js";
import * as t from "typebox";

/** A Sendy form call; Sendy answers in plain text, `boolean` asking for 1 on success. */
async function apiRequest(
  ctx: ActionContext,
  endpoint: string,
  body: Record<string, unknown>,
): Promise<string> {
  const res = await credentialOk(ctx, sendyCredential, "sendy", {
    target: "api",
    path: endpoint,
    method: "POST",
    form: { ...body, boolean: true },
  });
  return res.text();
}

export default function sendy(rl: CodemodePluginAPI) {
  rl.setName("sendy");
  rl.setVersion("0.1.0");
  rl.setCredential(sendyCredential);

  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Sendy installation URL",
      env: "SENDY_URL",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "Sendy API key",
      env: "SENDY_API_KEY",
    },
  });

  rl.registerAction("campaign.create", {
    access: "write",
    description: "Create (and optionally send) an email campaign",
    inputSchema: t.Object(
      {
        fromName: t.String(),
        fromEmail: t.String(),
        replyTo: t.String(),
        title: t.String(),
        subject: t.String(),
        htmlText: t.String({ description: "HTML content of the email" }),
        sendCampaign: t.Optional(t.Boolean({ description: "Send immediately (default false)" })),
        brandId: t.Optional(t.String({ description: "Brand ID (required if not sending)" })),
        listIds: t.Optional(t.String({ description: "Comma-separated list IDs" })),
        plainText: t.Optional(t.String()),
        trackOpens: t.Optional(t.Boolean()),
        trackClicks: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        from_name: p.fromName,
        from_email: p.fromEmail,
        reply_to: p.replyTo,
        title: p.title,
        subject: p.subject,
        html_text: p.htmlText,
        send_campaign: p.sendCampaign ? 1 : 0,
      };
      if (p.brandId) body.brand_id = p.brandId;
      if (p.listIds) body.list_ids = p.listIds;
      if (p.plainText) body.plain_text = p.plainText;
      if (p.trackOpens !== undefined) body.track_opens = p.trackOpens ? 1 : 0;
      if (p.trackClicks !== undefined)
        body.track_clicks = p.trackClicks ? 1 : 0;
      const resp = await apiRequest(ctx, "api/campaigns/create.php", body);
      if (resp.includes("Campaign created")) return { message: resp };
      throw new Error(`Sendy campaign error: ${resp}`);
    },
  });

  rl.registerAction("subscriber.add", {
    access: "write",
    description: "Add a subscriber to a list",
    inputSchema: t.Object(
      {
        email: t.String(),
        listId: t.String(),
        name: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { email: p.email, list: p.listId };
      if (p.name) body.name = p.name;
      const resp = await apiRequest(ctx, "subscribe", body);
      if (resp === "1") return { success: true };
      throw new Error(`Sendy subscribe error: ${resp}`);
    },
  });

  rl.registerAction("subscriber.count", {
    access: "read",
    description: "Get active subscriber count for a list",
    inputSchema: t.Object(
      {
        listId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { listId } = input as Record<string, unknown>;
      const resp = await apiRequest(
        ctx,
        "api/subscribers/active-subscriber-count.php",
        { list_id: listId },
      );
      if (/^\d+$/.test(resp)) return { count: parseInt(resp, 10) };
      throw new Error(`Sendy count error: ${resp}`);
    },
  });

  rl.registerAction("subscriber.delete", {
    access: "write",
    description: "Delete a subscriber from a list",
    inputSchema: t.Object(
      {
        email: t.String(),
        listId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { email, listId } = input as Record<string, unknown>;
      const resp = await apiRequest(ctx, "api/subscribers/delete.php", {
        email,
        list_id: listId,
      });
      if (resp === "1") return { success: true };
      throw new Error(`Sendy delete error: ${resp}`);
    },
  });

  rl.registerAction("subscriber.unsubscribe", {
    access: "write",
    description: "Unsubscribe an email from a list",
    inputSchema: t.Object(
      {
        email: t.String(),
        listId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { email, listId } = input as Record<string, unknown>;
      const resp = await apiRequest(ctx, "unsubscribe", {
        email,
        list: listId,
      });
      if (resp === "1") return { success: true };
      throw new Error(`Sendy unsubscribe error: ${resp}`);
    },
  });

  rl.registerAction("subscriber.status", {
    access: "read",
    description: "Get subscription status of an email",
    inputSchema: t.Object(
      {
        email: t.String(),
        listId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { email, listId } = input as Record<string, unknown>;
      const resp = await apiRequest(
        ctx,
        "api/subscribers/subscription-status.php",
        { email, list_id: listId },
      );
      const valid = [
        "Subscribed",
        "Unsubscribed",
        "Unconfirmed",
        "Bounced",
        "Soft bounced",
        "Complained",
      ];
      if (valid.includes(resp)) return { status: resp };
      throw new Error(`Sendy status error: ${resp}`);
    },
  });
}
