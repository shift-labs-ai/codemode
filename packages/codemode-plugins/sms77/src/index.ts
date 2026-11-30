import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { sms77Credential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  endpoint: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, sms77Credential, "sms77", {
    target: "api",
    path: endpoint,
    method: "POST",
    form: body,
    headers: { SentWith: "codemode" },
  });
}

export default function sms77(rl: CodemodePluginAPI) {
  rl.setName("sms77");
  rl.setVersion("0.1.0");
  rl.setCredential(sms77Credential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "seven (sms77) API key",
      env: "SMS77_API_KEY",
    },
  });

  rl.registerAction("sms.send", {
    access: "write",
    description: "Send an SMS via seven",
    inputSchema: t.Object(
      {
        to: t.String({ description: "Recipient number(s), comma-separated" }),
        message: t.String({ description: "Message text (max 1520 chars)" }),
        from: t.Optional(t.String({ description: "Sender ID" })),
        flash: t.Optional(t.Boolean()),
        delay: t.Optional(t.String({ description: "Scheduled send time" })),
        ttl: t.Optional(t.Number({ description: "Time to live in minutes" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { to: p.to, text: p.message };
      if (p.from) body.from = p.from;
      if (p.flash) body.flash = 1;
      if (p.delay) body.delay = p.delay;
      if (p.ttl) body.ttl = p.ttl;
      return apiRequest(ctx, "sms", body);
    },
  });

  rl.registerAction("voice.send", {
    access: "write",
    description: "Convert text to voice and call a number",
    inputSchema: t.Object(
      {
        to: t.String(),
        message: t.String({ description: "Text to speak" }),
        from: t.Optional(t.String({ description: "Caller ID" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = { to: p.to, text: p.message };
      if (p.from) body.from = p.from;
      return apiRequest(ctx, "voice", body);
    },
  });
}
