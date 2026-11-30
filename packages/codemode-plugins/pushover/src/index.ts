import { credentialJson, type CodemodePluginAPI } from "@shiftlabs/codemode";
import { pushoverCredential } from "./credentials.js";
import * as t from "typebox";

export default function pushover(rl: CodemodePluginAPI) {
  rl.setName("pushover");
  rl.setVersion("0.1.0");
  rl.setCredential(pushoverCredential);

  rl.setConnectionSchema({
    apiToken: {
      type: "string",
      required: true,
      description: "Pushover application API token",
      env: "PUSHOVER_API_TOKEN",
    },
  });

  rl.registerAction("message.push", {
    access: "write",
    description: "Send a push notification via Pushover",
    inputSchema: t.Object(
      {
        userKey: t.String({ description: "User or group key" }),
        message: t.String(),
        priority: t.Optional(t.Number({ description: "-2 (lowest) to 2 (emergency), default 0" })),
        title: t.Optional(t.String()),
        url: t.Optional(t.String({ description: "Supplementary URL" })),
        urlTitle: t.Optional(t.String()),
        sound: t.Optional(t.String({ description: "Sound name (e.g. pushover, bike, bugle)" })),
        device: t.Optional(t.String({ description: "Target device name(s), comma-separated" })),
        html: t.Optional(t.Boolean({ description: "Enable HTML formatting" })),
        retry: t.Optional(t.Number({ description: "Retry interval in seconds (for priority 2, min 30)" })),
        expire: t.Optional(t.Number({ description: "Expiry in seconds (for priority 2, max 10800)" })),
        ttl: t.Optional(t.Number({ description: "Time to live in seconds" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        user: p.userKey,
        message: p.message,
      };
      if (p.priority !== undefined) body.priority = p.priority;
      if (p.title) body.title = p.title;
      if (p.url) body.url = p.url;
      if (p.urlTitle) body.url_title = p.urlTitle;
      if (p.sound) body.sound = p.sound;
      if (p.device) body.device = p.device;
      if (p.html) body.html = 1;
      if (p.retry) body.retry = p.retry;
      if (p.expire) body.expire = p.expire;
      if (p.ttl) body.ttl = p.ttl;

      return credentialJson(ctx, pushoverCredential, "pushover", {
        target: "api",
        path: "messages.json",
        method: "POST",
        form: body,
      });
    },
  });
}
