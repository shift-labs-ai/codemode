import {
  type ActionContext,
  credentialJson,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { brandfetchCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  domain: string,
): Promise<Record<string, unknown>> {
  return credentialJson(ctx, brandfetchCredential, "brandfetch", {
    target: "api",
    path: `brands/${pathSegment(domain)}`,
  }) as Promise<Record<string, unknown>>;
}

export default function brandfetch(rl: CodemodePluginAPI) {
  rl.setName("brandfetch");
  rl.setVersion("0.1.0");
  rl.setCredential(brandfetchCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Brandfetch API key",
      env: "BRANDFETCH_API_KEY",
    },
  });

  rl.registerAction("brand.getLogos", {
    access: "read",
    description: "Get a company's logos and icons",
    inputSchema: t.Object(
      {
        domain: t.String({ description: "Company domain (e.g. nike.com)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { domain } = input as { domain: string };
      const data = await apiRequest(ctx, domain);
      return data.logos;
    },
  });

  rl.registerAction("brand.getColors", {
    access: "read",
    description: "Get a company's brand colors",
    inputSchema: t.Object(
      {
        domain: t.String({ description: "Company domain" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { domain } = input as { domain: string };
      const data = await apiRequest(ctx, domain);
      return data.colors;
    },
  });

  rl.registerAction("brand.getFonts", {
    access: "read",
    description: "Get a company's fonts",
    inputSchema: t.Object(
      {
        domain: t.String({ description: "Company domain" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { domain } = input as { domain: string };
      const data = await apiRequest(ctx, domain);
      return data.fonts;
    },
  });

  rl.registerAction("brand.getCompany", {
    access: "read",
    description: "Get a company's data (name, description, etc.)",
    inputSchema: t.Object(
      {
        domain: t.String({ description: "Company domain" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { domain } = input as { domain: string };
      const data = await apiRequest(ctx, domain);
      return data.company;
    },
  });

  rl.registerAction("brand.getIndustry", {
    access: "read",
    description: "Get a company's industry classification",
    inputSchema: t.Object(
      {
        domain: t.String({ description: "Company domain" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { domain } = input as { domain: string };
      return apiRequest(ctx, domain);
    },
  });
}
