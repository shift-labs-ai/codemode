import { credentialJson, type CodemodePluginAPI } from "@shiftlabs/codemode";
import { rocketchatCredential } from "./credentials.js";
import * as t from "typebox";

export default function rocketchat(rl: CodemodePluginAPI) {
  rl.setName("rocketchat");
  rl.setVersion("0.1.0");
  rl.setCredential(rocketchatCredential);

  rl.setConnectionSchema({
    domain: {
      type: "string",
      required: true,
      description: "Rocket.Chat server URL (e.g. https://chat.example.com)",
      env: "ROCKETCHAT_DOMAIN",
    },
    userId: {
      type: "string",
      required: true,
      description: "User ID",
      env: "ROCKETCHAT_USER_ID",
    },
    authToken: {
      type: "string",
      required: true,
      description: "Auth token",
      env: "ROCKETCHAT_AUTH_TOKEN",
    },
  });

  rl.registerAction("chat.postMessage", {
    access: "write",
    description: "Post a message to a Rocket.Chat channel or DM",
    inputSchema: t.Object(
      {
        channel: t.String({ description: "Channel name with prefix (e.g. #general or @username)" }),
        text: t.String(),
        alias: t.Optional(t.String({ description: "Display name alias" })),
        emoji: t.Optional(t.String({ description: "Emoji avatar (e.g. :smile:)" })),
        avatar: t.Optional(t.String({ description: "Avatar image URL" })),
        attachments: t.Optional(t.Array(t.Unknown(), { description: "Array of attachment objects" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        channel: p.channel,
        text: p.text,
      };
      if (p.alias) body.alias = p.alias;
      if (p.emoji) body.emoji = p.emoji;
      if (p.avatar) body.avatar = p.avatar;
      if (p.attachments) body.attachments = p.attachments;

      return credentialJson(ctx, rocketchatCredential, "rocketchat", {
        target: "api",
        path: "chat.postMessage",
        method: "POST",
        headers: { "X-User-Id": String(ctx.connection.config.userId ?? "") },
        json: body,
      });
    },
  });
}
