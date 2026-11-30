import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { signl4Credential } from "./credentials.js";
import * as t from "typebox";

/** One alert event, posted as a form to the team's webhook. */
function send(ctx: ActionContext, form: Record<string, unknown>) {
  return credentialJson(ctx, signl4Credential, "signl4", {
    target: "webhook",
    path: "",
    method: "POST",
    form: { ...form, "X-S4-SourceSystem": "codemode" },
  });
}

export default function signl4(rl: CodemodePluginAPI) {
  rl.setName("signl4");
  rl.setVersion("0.1.0");
  rl.setCredential(signl4Credential);

  rl.setConnectionSchema({
    teamSecret: {
      type: "string",
      required: true,
      description: "SIGNL4 team secret (webhook path)",
      env: "SIGNL4_TEAM_SECRET",
    },
  });

  rl.registerAction("alert.send", {
    access: "write",
    description: "Send a SIGNL4 alert",
    inputSchema: t.Object(
      {
        message: t.String(),
        title: t.Optional(t.String()),
        service: t.Optional(t.String()),
        externalId: t.Optional(t.String({ description: "External ID for correlation" })),
        alertingScenario: t.Optional(t.String({ description: "single_ack or multi_ack" })),
        latitude: t.Optional(t.String()),
        longitude: t.Optional(t.String()),
        filtering: t.Optional(t.Boolean()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      return send(ctx, {
        message: p.message,
        "X-S4-Status": "new",
        title: p.title || undefined,
        service: p.service || undefined,
        "X-S4-ExternalID": p.externalId || undefined,
        "X-S4-AlertingScenario": p.alertingScenario || undefined,
        "X-S4-Location":
          p.latitude && p.longitude
            ? `${p.latitude},${p.longitude}`
            : undefined,
        "X-S4-Filtering": p.filtering,
      });
    },
  });

  rl.registerAction("alert.resolve", {
    access: "write",
    description: "Resolve a SIGNL4 alert by external ID",
    inputSchema: t.Object(
      {
        externalId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { externalId } = input as Record<string, unknown>;
      return send(ctx, {
        "X-S4-ExternalID": externalId,
        "X-S4-Status": "resolved",
      });
    },
  });
}
