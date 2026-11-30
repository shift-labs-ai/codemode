import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { mandrillCredential } from "./credentials.js";
import * as tb from "typebox";

/** Every Mandrill call is a JSON POST to `<endpoint>.json`. */
function apiRequest(
  ctx: ActionContext,
  endpoint: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, mandrillCredential, "mandrill", {
    target: "api",
    path: `${endpoint}.json`,
    method: "POST",
    json: body,
  });
}

export default function mandrill(rl: CodemodePluginAPI) {
  rl.setName("mandrill");
  rl.setVersion("0.1.0");
  rl.setCredential(mandrillCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Mandrill API key",
      env: "MANDRILL_API_KEY",
    },
  });

  function buildMessage(p: Record<string, unknown>): Record<string, unknown> {
    const message: Record<string, unknown> = {
      from_email: p.fromEmail,
      to: (p.toEmail as string)
        .split(",")
        .map((e) => ({ email: e.trim(), type: "to" })),
    };
    if (p.fromName) message.from_name = p.fromName;
    if (p.subject) message.subject = p.subject;
    if (p.html) message.html = p.html;
    if (p.text) message.text = p.text;
    if (p.bccAddress) message.bcc_address = p.bccAddress;
    if (p.tags)
      message.tags = (p.tags as string).split(",").map((t) => t.trim());
    if (p.subaccount) message.subaccount = p.subaccount;
    if (p.trackOpens !== undefined) message.track_opens = p.trackOpens;
    if (p.trackClicks !== undefined) message.track_clicks = p.trackClicks;
    if (p.autoText !== undefined) message.auto_text = p.autoText;
    if (p.autoHtml !== undefined) message.auto_html = p.autoHtml;
    if (p.inlineCss !== undefined) message.inline_css = p.inlineCss;
    if (p.important !== undefined) message.important = p.important;
    if (p.preserveRecipients !== undefined)
      message.preserve_recipients = p.preserveRecipients;
    if (p.urlStripQs !== undefined) message.url_strip_qs = p.urlStripQs;
    if (p.viewContentLink !== undefined)
      message.view_content_link = p.viewContentLink;
    if (p.async !== undefined) message.async = p.async;
    if (p.ipPool) message.ip_pool = p.ipPool;
    if (p.trackingDomain) message.tracking_domain = p.trackingDomain;
    if (p.signingDomain) message.signing_domain = p.signingDomain;
    if (p.returnPathDomain) message.return_path_domain = p.returnPathDomain;
    if (p.googleAnalyticsCampaign)
      message.google_analytics_campaign = p.googleAnalyticsCampaign;
    if (p.googleAnalyticsDomains)
      message.google_analytics_domains = (p.googleAnalyticsDomains as string)
        .split(",")
        .map((d) => d.trim());
    if (p.mergeVars) message.global_merge_vars = p.mergeVars;
    if (p.metadata) message.metadata = p.metadata;
    if (p.headers) message.headers = p.headers;
    if (p.attachments) message.attachments = p.attachments;
    return message;
  }

  const messageInputSchema = {
    fromEmail: tb.String(),
    toEmail: tb.String({ description: "Comma-separated recipient emails" }),
    fromName: tb.Optional(tb.String()),
    subject: tb.Optional(tb.String()),
    html: tb.Optional(tb.String({ description: "HTML body" })),
    text: tb.Optional(tb.String({ description: "Plain text body" })),
    bccAddress: tb.Optional(tb.String()),
    tags: tb.Optional(tb.String({ description: "Comma-separated tags" })),
    subaccount: tb.Optional(tb.String()),
    trackOpens: tb.Optional(tb.Boolean()),
    trackClicks: tb.Optional(tb.Boolean()),
    autoText: tb.Optional(tb.Boolean()),
    autoHtml: tb.Optional(tb.Boolean()),
    inlineCss: tb.Optional(tb.Boolean()),
    important: tb.Optional(tb.Boolean()),
    preserveRecipients: tb.Optional(tb.Boolean()),
    urlStripQs: tb.Optional(tb.Boolean()),
    viewContentLink: tb.Optional(tb.Boolean()),
    async: tb.Optional(tb.Boolean()),
    ipPool: tb.Optional(tb.String()),
    trackingDomain: tb.Optional(tb.String()),
    signingDomain: tb.Optional(tb.String()),
    returnPathDomain: tb.Optional(tb.String()),
    googleAnalyticsCampaign: tb.Optional(tb.String()),
    googleAnalyticsDomains: tb.Optional(tb.String({ description: "Comma-separated domains" })),
    mergeVars: tb.Optional(tb.Array(tb.Unknown(), { description: "Array of {name, content} objects" })),
    metadata: tb.Optional(tb.Record(tb.String(), tb.Unknown(), { description: "Key-value metadata" })),
    headers: tb.Optional(tb.Record(tb.String(), tb.Unknown(), { description: "Extra headers" })),
    attachments: tb.Optional(tb.Array(tb.Unknown(), { description: "Array of {type, name, content} (content is base64)" })),
    sendAt: tb.Optional(tb.String({ description: "UTC datetime YYYY-MM-DD HH:mm:ss" })),
  };

  rl.registerAction("message.sendHtml", {
    access: "write",
    description: "Send an email with HTML/text content via Mandrill",
    inputSchema: tb.Object(messageInputSchema, { additionalProperties: false }),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        message: buildMessage(p),
        template_content: [],
      };
      if (p.sendAt) body.send_at = p.sendAt;
      return apiRequest(ctx, "messages/send", body);
    },
  });

  rl.registerAction("message.sendTemplate", {
    access: "write",
    description: "Send an email using a Mandrill template",
    inputSchema: tb.Object(
      {
        templateName: tb.String({ description: "Template slug" }),
        ...messageInputSchema,
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        template_name: p.templateName,
        template_content: [],
        message: buildMessage(p),
      };
      if (p.sendAt) body.send_at = p.sendAt;
      return apiRequest(ctx, "messages/send-template", body);
    },
  });
}
