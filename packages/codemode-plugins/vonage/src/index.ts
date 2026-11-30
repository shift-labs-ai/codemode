import { credentialJson, type CodemodePluginAPI } from "@shiftlabs/codemode";
import { vonageCredential } from "./credentials.js";
import * as t from "typebox";

export default function vonage(rl: CodemodePluginAPI) {
  rl.setName("vonage");
  rl.setVersion("0.1.0");
  rl.setCredential(vonageCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Vonage API key",
      env: "VONAGE_API_KEY",
    },
    apiSecret: {
      type: "string",
      required: true,
      description: "Vonage API secret",
      env: "VONAGE_API_SECRET",
    },
  });

  rl.registerAction("sms.send", {
    access: "write",
    description: "Send an SMS",
    inputSchema: t.Object(
      {
        from: t.String({ description: "Sender name or number" }),
        to: t.String({ description: "Recipient number in E.164 format" }),
        text: t.String({ description: "Message text" }),
        ttl: t.Optional(t.Number({ description: "Time-to-live in minutes (default 4320 = 72h)" })),
        callback: t.Optional(t.String({ description: "Webhook URL for delivery receipt" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = await credentialJson<{ messages?: unknown }>(
        ctx,
        vonageCredential,
        "vonage",
        {
          target: "sms",
          path: "json",
          method: "POST",
          form: {
            from: p.from,
            to: p.to,
            text: p.text,
            type: "text",
            ttl: p.ttl ? (p.ttl as number) * 60000 : undefined,
            callback: p.callback,
          },
        },
      );
      return data.messages;
    },
  });
}
