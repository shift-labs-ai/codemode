import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { bannerbearCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  const json =
    body && Object.keys(body).length > 0 && method !== "GET" ? body : undefined;
  return credentialJson(ctx, bannerbearCredential, "bannerbear", {
    target: "api",
    path,
    method,
    ...(json !== undefined ? { json } : {}),
  });
}

export default function bannerbear(rl: CodemodePluginAPI) {
  rl.setName("bannerbear");
  rl.setVersion("0.1.0");
  rl.setCredential(bannerbearCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Bannerbear API key",
      env: "BANNERBEAR_API_KEY",
    },
  });

  // ── Image ───────────────────────────────────────────

  rl.registerAction("image.create", {
    access: "write",
    description: "Create an image from a template",
    inputSchema: t.Object(
      {
        templateId: t.String({ description: "Template UID" }),
        modifications: t.Optional(t.Array(t.Unknown(), { description: "Array of modification objects (name, text, color, image_url, etc.)" })),
        webhookUrl: t.Optional(t.String({ description: "Webhook URL to notify on completion" })),
        metadata: t.Optional(t.String({ description: "Custom metadata string" })),
        waitForImage: t.Optional(t.Boolean({ description: "Wait for image to finish processing (polls until complete)" })),
        maxTries: t.Optional(t.Number({ description: "Max poll attempts when waiting (default: 3)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        templateId,
        modifications,
        webhookUrl,
        metadata,
        waitForImage,
        maxTries = 3,
      } = (input ?? {}) as Record<string, unknown>;

      const body: Record<string, unknown> = { template: templateId };
      if (modifications) body.modifications = modifications;
      if (webhookUrl) body.webhook_url = webhookUrl;
      if (metadata) body.metadata = metadata;

      let result = (await apiRequest(ctx, "POST", "images", body)) as Record<
        string,
        unknown
      >;

      if (waitForImage && result.status !== "completed") {
        let tries = maxTries as number;
        while (tries > 0) {
          await new Promise((r) => setTimeout(r, 2000));
          result = (await apiRequest(
            ctx,
            "GET",
            `images/${pathSegment(result.uid)}`,
          )) as Record<string, unknown>;
          if (result.status === "completed") break;
          tries--;
        }
        if (result.status !== "completed") {
          throw new Error(
            "Image did not finish processing after multiple tries",
          );
        }
      }

      return result;
    },
  });

  rl.registerAction("image.get", {
    access: "read",
    description: "Get an image by ID",
    inputSchema: t.Object(
      {
        imageId: t.String({ description: "Image UID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { imageId } = input as { imageId: string };
      return apiRequest(ctx, "GET", `images/${pathSegment(imageId)}`);
    },
  });

  // ── Template ────────────────────────────────────────

  rl.registerAction("template.get", {
    access: "read",
    description: "Get a template by ID",
    inputSchema: t.Object(
      {
        templateId: t.String({ description: "Template UID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { templateId } = input as { templateId: string };
      return apiRequest(ctx, "GET", `templates/${pathSegment(templateId)}`);
    },
  });

  rl.registerAction("template.list", {
    access: "read",
    description: "List all templates",
    async execute(_input, ctx) {
      return apiRequest(ctx, "GET", "templates");
    },
  });
}
