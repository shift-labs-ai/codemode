import { credentialJson, type CodemodePluginAPI } from "@shiftlabs/codemode";
import { uprocCredential } from "./credentials.js";
import * as t from "typebox";

export default function uproc(rl: CodemodePluginAPI) {
  rl.setName("uproc");
  rl.setVersion("0.1.0");
  rl.setCredential(uprocCredential);
  rl.setConnectionSchema({
    email: {
      type: "string",
      required: true,
      description: "uProc account email",
      env: "UPROC_EMAIL",
    },
    apiKey: {
      type: "string",
      required: true,
      description: "uProc API key",
      env: "UPROC_API_KEY",
    },
  });

  rl.registerAction("process.run", {
    access: "write",
    description: "Run a uProc data processor tool",
    inputSchema: t.Object(
      {
        processor: t.String({ description: "Processor key (e.g. get-email-from-name-and-domain)" }),
        params: t.Record(t.String(), t.Unknown(), { description: "Processor parameters as key-value pairs" }),
        dataWebhook: t.Optional(t.String({ description: "URL for async callback" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        processor: p.processor,
        params: p.params,
      };
      if (p.dataWebhook) body.callback = { data: p.dataWebhook };
      return credentialJson(ctx, uprocCredential, "uproc", {
        target: "api",
        path: "process",
        method: "POST",
        json: body,
      });
    },
  });
}
