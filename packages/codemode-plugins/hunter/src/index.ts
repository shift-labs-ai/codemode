import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { hunterCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  path: string,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, hunterCredential, "hunter", {
    target: "api",
    path,
    query: qs,
  });
}

export default function hunter(rl: CodemodePluginAPI) {
  rl.setName("hunter");
  rl.setVersion("0.1.0");
  rl.setCredential(hunterCredential);
  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Hunter.io API key",
      env: "HUNTER_API_KEY",
    },
  });

  rl.registerAction("domainSearch", {
    access: "read",
    description: "Search for email addresses associated with a domain",
    inputSchema: t.Object(
      {
        domain: t.String({ description: "Domain name (e.g. example.com)" }),
        type: t.Optional(t.String({ description: "personal or generic" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { domain, type, limit } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = { domain };
      if (type) qs.type = type;
      if (limit) qs.limit = limit;
      const data = (await apiRequest(ctx, "domain-search", qs)) as Record<
        string,
        unknown
      >;
      return data.data;
    },
  });

  rl.registerAction("emailFinder", {
    access: "read",
    description: "Find the email address of a person",
    inputSchema: t.Object(
      {
        domain: t.String({ description: "Domain" }),
        firstName: t.String({ description: "First name" }),
        lastName: t.String({ description: "Last name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { domain, firstName, lastName } = input as Record<string, unknown>;
      const data = (await apiRequest(ctx, "email-finder", {
        domain,
        first_name: firstName,
        last_name: lastName,
      })) as Record<string, unknown>;
      return data.data;
    },
  });

  rl.registerAction("emailVerifier", {
    access: "read",
    description: "Verify an email address",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Email to verify" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "email-verifier", {
        email: (input as { email: string }).email,
      })) as Record<string, unknown>;
      return data.data;
    },
  });
}
