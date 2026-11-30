import { credentialJson, type CodemodePluginAPI } from "@shiftlabs/codemode";
import { lingvanexCredential } from "./credentials.js";
import * as t from "typebox";

export default function lingvanex(rl: CodemodePluginAPI) {
  rl.setName("lingvanex");
  rl.setVersion("0.1.0");
  rl.setCredential(lingvanexCredential);
  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Lingvanex API key",
      env: "LINGVANEX_API_KEY",
    },
  });

  rl.registerAction("translate", {
    access: "write",
    description: "Translate text",
    inputSchema: t.Object(
      {
        text: t.String({ description: "Text to translate" }),
        to: t.String({ description: "Target language code (e.g. en_GB, fr_FR)" }),
        from: t.Optional(t.String({ description: "Source language code (auto-detect if omitted)" })),
        platform: t.Optional(t.String({ description: "api (default)" })),
        translateMode: t.Optional(t.String({ description: "'html' to translate preserving HTML structure, or omit for plain text" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        text,
        to,
        from: src,
        platform = "api",
        translateMode,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { data: text, to, platform };
      if (src) body.from = src;
      if (translateMode) body.translateMode = translateMode;
      return credentialJson(ctx, lingvanexCredential, "lingvanex", {
        target: "api",
        path: "translate",
        method: "POST",
        json: body,
      });
    },
  });
}
