import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { clearbitCredential } from "./credentials.js";
import * as t from "typebox";

async function apiRequest(
  ctx: ActionContext,
  target: "person" | "company" | "autocomplete",
  endpoint: string,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, clearbitCredential, "clearbit", {
    target,
    path: endpoint,
    query: qs,
  });
}

export default function clearbit(rl: CodemodePluginAPI) {
  rl.setName("clearbit");
  rl.setVersion("0.1.0");
  rl.setCredential(clearbitCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Clearbit API key",
      env: "CLEARBIT_API_KEY",
    },
  });

  rl.registerAction("person.enrich", {
    access: "read",
    description: "Look up a person by email address",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Email address" }),
        givenName: t.Optional(t.String({ description: "First name hint" })),
        familyName: t.Optional(t.String({ description: "Last name hint" })),
        ipAddress: t.Optional(t.String({ description: "IP address hint" })),
        location: t.Optional(t.String({ description: "Location hint" })),
        company: t.Optional(t.String({ description: "Company name hint" })),
        companyDomain: t.Optional(t.String({ description: "Company domain hint" })),
        linkedin: t.Optional(t.String({ description: "LinkedIn URL hint" })),
        twitter: t.Optional(t.String({ description: "Twitter handle hint" })),
        facebook: t.Optional(t.String({ description: "Facebook URL hint" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        email,
        givenName,
        familyName,
        ipAddress,
        location,
        company,
        companyDomain,
        linkedin,
        twitter,
        facebook,
      } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { email };
      if (givenName) qs.given_name = givenName;
      if (familyName) qs.family_name = familyName;
      if (ipAddress) qs.ip_address = ipAddress;
      if (location) qs.location = location;
      if (company) qs.company = company;
      if (companyDomain) qs.company_domain = companyDomain;
      if (linkedin) qs.linkedin = linkedin;
      if (twitter) qs.twitter = twitter;
      if (facebook) qs.facebook = facebook;
      return apiRequest(ctx, "person", "people/find", qs);
    },
  });

  rl.registerAction("company.enrich", {
    access: "read",
    description: "Look up a company by domain",
    inputSchema: t.Object(
      {
        domain: t.String({ description: "Company domain" }),
        companyName: t.Optional(t.String({ description: "Company name hint" })),
        linkedin: t.Optional(t.String({ description: "LinkedIn URL hint" })),
        twitter: t.Optional(t.String({ description: "Twitter handle hint" })),
        facebook: t.Optional(t.String({ description: "Facebook URL hint" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { domain, companyName, linkedin, twitter, facebook } = (input ??
        {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = { domain };
      if (companyName) qs.company_name = companyName;
      if (linkedin) qs.linkedin = linkedin;
      if (twitter) qs.twitter = twitter;
      if (facebook) qs.facebook = facebook;
      return apiRequest(ctx, "company", "companies/find", qs);
    },
  });

  rl.registerAction("company.autocomplete", {
    access: "read",
    description: "Autocomplete company names",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Partial company name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name } = input as { name: string };
      return apiRequest(ctx, "autocomplete", "companies/suggest", {
        query: name,
      });
    },
  });
}
