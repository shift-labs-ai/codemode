import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { plivoCredential } from "./credentials.js";
import * as t from "typebox";

/** A Plivo JSON call beneath the account; Plivo's resource paths end in /. */
function apiRequest(
  ctx: ActionContext,
  resource: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, plivoCredential, "plivo", {
    target: "api",
    path: `${resource}/`,
    method: "POST",
    json: body,
  });
}

export default function plivo(rl: CodemodePluginAPI) {
  rl.setName("plivo");
  rl.setVersion("0.1.0");
  rl.setCredential(plivoCredential);

  rl.setConnectionSchema({
    authId: {
      type: "string",
      required: true,
      description: "Plivo Auth ID",
      env: "PLIVO_AUTH_ID",
    },
    authToken: {
      type: "string",
      required: true,
      description: "Plivo Auth Token",
      env: "PLIVO_AUTH_TOKEN",
    },
  });

  rl.registerAction("sms.send", {
    access: "write",
    description: "Send an SMS message via Plivo",
    inputSchema: t.Object(
      {
        from: t.String({ description: "Sender number" }),
        to: t.String({ description: "Recipient number" }),
        message: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { from, to, message } = input as Record<string, unknown>;
      return apiRequest(ctx, "Message", {
        src: from,
        dst: to,
        text: message,
      });
    },
  });

  rl.registerAction("mms.send", {
    access: "write",
    description: "Send an MMS message via Plivo",
    inputSchema: t.Object(
      {
        from: t.String({ description: "Sender number" }),
        to: t.String({ description: "Recipient number" }),
        message: t.String(),
        mediaUrls: t.String({ description: "Comma-separated media URLs" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { from, to, message, mediaUrls } = input as Record<string, unknown>;
      return apiRequest(ctx, "Message", {
        src: from,
        dst: to,
        text: message,
        type: "mms",
        media_urls: mediaUrls,
      });
    },
  });

  rl.registerAction("call.make", {
    access: "write",
    description: "Make a phone call via Plivo",
    inputSchema: t.Object(
      {
        from: t.String({ description: "Caller number" }),
        to: t.String({ description: "Destination number" }),
        answerUrl: t.String({ description: "URL for call answer XML" }),
        answerMethod: t.Optional(t.String({ description: "HTTP method for answer URL (GET or POST, default POST)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { from, to, answerUrl, answerMethod } = input as Record<
        string,
        unknown
      >;
      return apiRequest(ctx, "Call", {
        from,
        to,
        answer_url: answerUrl,
        answer_method: answerMethod ?? "POST",
      });
    },
  });
}
