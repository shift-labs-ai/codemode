import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { mandrillCredential } from "./credentials.js";
import * as t from "typebox";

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
      message.tags = (p.tags as string).split(",").map((tag) => tag.trim());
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
    fromEmail: t.String(),
    toEmail: t.String({ description: "Comma-separated recipient emails" }),
    fromName: t.Optional(t.String()),
    subject: t.Optional(t.String()),
    html: t.Optional(t.String({ description: "HTML body" })),
    text: t.Optional(t.String({ description: "Plain text body" })),
    bccAddress: t.Optional(t.String()),
    tags: t.Optional(t.String({ description: "Comma-separated tags" })),
    subaccount: t.Optional(t.String()),
    trackOpens: t.Optional(t.Boolean()),
    trackClicks: t.Optional(t.Boolean()),
    autoText: t.Optional(t.Boolean()),
    autoHtml: t.Optional(t.Boolean()),
    inlineCss: t.Optional(t.Boolean()),
    important: t.Optional(t.Boolean()),
    preserveRecipients: t.Optional(t.Boolean()),
    urlStripQs: t.Optional(t.Boolean()),
    viewContentLink: t.Optional(t.Boolean()),
    async: t.Optional(t.Boolean()),
    ipPool: t.Optional(t.String()),
    trackingDomain: t.Optional(t.String()),
    signingDomain: t.Optional(t.String()),
    returnPathDomain: t.Optional(t.String()),
    googleAnalyticsCampaign: t.Optional(t.String()),
    googleAnalyticsDomains: t.Optional(t.String({ description: "Comma-separated domains" })),
    mergeVars: t.Optional(t.Array(t.Unknown(), { description: "Array of {name, content} objects" })),
    metadata: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Key-value metadata" })),
    headers: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Extra headers" })),
    attachments: t.Optional(t.Array(t.Unknown(), { description: "Array of {type, name, content} (content is base64)" })),
    sendAt: t.Optional(t.String({ description: "UTC datetime YYYY-MM-DD HH:mm:ss" })),
  };

  rl.registerAction("message.sendHtml", {
    access: "write",
    description: "Send an email with HTML/text content via Mandrill",
    inputSchema: t.Object(messageInputSchema, { additionalProperties: false }),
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
    inputSchema: t.Object(
      {
        templateName: t.String({ description: "Template slug" }),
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
