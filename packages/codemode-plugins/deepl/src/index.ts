import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { deeplCredential } from "./credentials.js";
import * as t from "typebox";

async function apiRequest(
  ctx: ActionContext,
  method: "GET" | "POST",
  endpoint: string,
  params?: Record<string, unknown>,
): Promise<unknown> {
  const given = Object.values(params ?? {}).some(
    (v) => v !== undefined && v !== null,
  );
  // DeepL takes form-encoded bodies, not JSON.
  return credentialJson(ctx, deeplCredential, "deepl", {
    target: "api",
    path: endpoint,
    method,
    ...(method === "GET" ? { query: params } : given ? { form: params } : {}),
  });
}

export default function deepl(rl: CodemodePluginAPI) {
  rl.setName("deepl");
  rl.setVersion("0.1.0");
  rl.setCredential(deeplCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "DeepL API authentication key",
      env: "DEEPL_API_KEY",
    },
    plan: {
      type: "string",
      required: false,
      description: "'free' (default) or 'pro'",
      env: "DEEPL_PLAN",
      default: "free",
    },
  });

  rl.registerAction("language.translate", {
    access: "write",
    description: "Translate text to a target language",
    inputSchema: t.Object(
      {
        text: t.String({ description: "Text to translate" }),
        targetLang: t.String({ description: "Target language code (e.g. DE, FR, ES, EN-US, EN-GB, JA, ZH)" }),
        sourceLang: t.Optional(t.String({ description: "Source language code (auto-detected if omitted)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { text, targetLang, sourceLang } = input as Record<string, unknown>;
      const params: Record<string, unknown> = {
        text,
        target_lang: targetLang,
      };
      if (sourceLang) {
        params.source_lang = ["EN-GB", "EN-US"].includes(sourceLang as string)
          ? "EN"
          : sourceLang;
      }
      const data = (await apiRequest(
        ctx,
        "POST",
        "translate",
        params,
      )) as Record<string, unknown>;
      const translations = data.translations as Array<Record<string, unknown>>;
      return translations?.[0] ?? data;
    },
  });

  rl.registerAction("language.list", {
    access: "read",
    description: "List available target languages",
    inputSchema: t.Object(
      {
        type: t.Optional(t.String({ description: "'source' or 'target' (default: target)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { type = "target" } = (input ?? {}) as { type?: string };
      return apiRequest(ctx, "GET", "languages", { type });
    },
  });
}
