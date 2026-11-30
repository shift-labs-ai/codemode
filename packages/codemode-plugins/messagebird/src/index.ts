import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { messagebirdCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, messagebirdCredential, "messagebird", {
    target: "api",
    path,
    method,
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

export default function messagebird(rl: CodemodePluginAPI) {
  rl.setName("messagebird");
  rl.setVersion("0.1.0");
  rl.setCredential(messagebirdCredential);

  rl.setConnectionSchema({
    accessKey: {
      type: "string",
      required: true,
      description: "MessageBird access key",
      env: "MESSAGEBIRD_ACCESS_KEY",
    },
  });

  rl.registerAction("sms.send", {
    access: "write",
    description: "Send an SMS message",
    inputSchema: t.Object(
      {
        originator: t.String({ description: "Sender number or alphanumeric (max 11 chars)" }),
        recipients: t.String({ description: "Comma-separated recipient phone numbers (international format)" }),
        body: t.String({ description: "Message text" }),
        type: t.Optional(t.String({ description: "sms (default), binary, or flash" })),
        datacoding: t.Optional(t.String({ description: "auto, plain, or unicode" })),
        reference: t.Optional(t.String({ description: "Client reference" })),
        reportUrl: t.Optional(t.String({ description: "Status report webhook URL (requires reference)" })),
        validity: t.Optional(t.Number({ description: "Validity in seconds" })),
        gateway: t.Optional(t.Number({ description: "SMS route gateway" })),
        mclass: t.Optional(t.Number({ description: "0=normal, 1=flash" })),
        scheduledDatetime: t.Optional(t.String({ description: "Scheduled send time (RFC3339)" })),
        groupIds: t.Optional(t.String({ description: "Comma-separated group IDs (alternative to recipients)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        originator: p.originator,
        body: p.body,
        recipients: (p.recipients as string)
          .split(",")
          .map((r) => Number.parseInt(r.trim(), 10)),
      };
      for (const k of [
        "type",
        "datacoding",
        "reference",
        "reportUrl",
        "validity",
        "gateway",
        "mclass",
        "scheduledDatetime",
        "groupIds",
      ]) {
        if (p[k] !== undefined && p[k] !== null) body[k] = p[k];
      }
      return apiRequest(ctx, "POST", "messages", body);
    },
  });

  rl.registerAction("balance.get", {
    access: "read",
    description: "Get current account balance",
    async execute(_input, ctx) {
      return apiRequest(ctx, "GET", "balance");
    },
  });
}
