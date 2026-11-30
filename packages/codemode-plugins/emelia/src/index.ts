import {
  type ActionContext,
  credentialJson,
  graphqlFailed,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { emeliaCredential } from "./credentials.js";
import * as t from "typebox";

async function gql(
  ctx: ActionContext,
  query: string,
  variables?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> = { query };
  if (variables) body.variables = variables;
  const data = (await credentialJson(ctx, emeliaCredential, "emelia", {
    target: "gql",
    path: "graphql",
    method: "POST",
    json: body,
  })) as Record<string, unknown>;
  if (data.errors) throw graphqlFailed("emelia", data.errors);
  return data.data as Record<string, unknown>;
}

export default function emelia(rl: CodemodePluginAPI) {
  rl.setName("emelia");
  rl.setVersion("0.1.0");
  rl.setCredential(emeliaCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Emelia API key",
      env: "EMELIA_API_KEY",
    },
  });

  // ── Campaign ────────────────────────────────────────

  rl.registerAction("campaign.create", {
    access: "write",
    description: "Create a new campaign",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Campaign name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = await gql(
        ctx,
        `
        mutation createCampaign($name: String!) {
          createCampaign(name: $name) { _id name status createdAt provider startAt estimatedEnd }
        }`,
        { name: (input as { name: string }).name },
      );
      return data.createCampaign;
    },
  });

  rl.registerAction("campaign.get", {
    access: "read",
    description: "Get a campaign by ID",
    inputSchema: t.Object(
      {
        campaignId: t.String({ description: "Campaign ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = await gql(
        ctx,
        `
        query campaign($id: ID!) {
          campaign(id: $id) {
            _id name status createdAt provider startAt estimatedEnd
            schedule { dailyContact dailyLimit minInterval maxInterval trackLinks trackOpens timeZone days start end }
            recipients { total_count }
          }
        }`,
        { id: (input as { campaignId: string }).campaignId },
      );
      return data.campaign;
    },
  });

  rl.registerAction("campaign.list", {
    access: "read",
    description: "List all campaigns",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = await gql(
        ctx,
        `
        query all_campaigns {
          all_campaigns {
            _id name status createdAt
            stats { mailsSent uniqueOpensPercent opens linkClickedPercent repliedPercent bouncedPercent unsubscribePercent progressPercent }
          }
        }`,
      );
      const campaigns = data.all_campaigns as unknown[];
      if (limit) return campaigns.slice(0, limit);
      return campaigns;
    },
  });

  rl.registerAction("campaign.addContact", {
    access: "write",
    description: "Add a contact to a campaign",
    inputSchema: t.Object(
      {
        campaignId: t.String({ description: "Campaign ID" }),
        email: t.String({ description: "Contact email" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        customFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom fields as key-value pairs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { campaignId, email, firstName, lastName, customFields } =
        input as Record<string, unknown>;
      const contact: Record<string, unknown> = { email };
      if (firstName) contact.firstName = firstName;
      if (lastName) contact.lastName = lastName;
      if (customFields) Object.assign(contact, customFields);
      const data = await gql(
        ctx,
        `
        mutation AddContactToCampaignHook($id: ID!, $contact: JSON!) {
          addContactToCampaignHook(id: $id, contact: $contact)
        }`,
        { id: campaignId, contact },
      );
      return { contactId: data.addContactToCampaignHook };
    },
  });

  rl.registerAction("campaign.start", {
    access: "write",
    description: "Start a campaign",
    inputSchema: t.Object(
      {
        campaignId: t.String({ description: "Campaign ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await gql(
        ctx,
        `mutation startCampaign($id: ID!) { startCampaign(id: $id) }`,
        { id: (input as { campaignId: string }).campaignId },
      );
      return { success: true };
    },
  });

  rl.registerAction("campaign.pause", {
    access: "write",
    description: "Pause a campaign",
    inputSchema: t.Object(
      {
        campaignId: t.String({ description: "Campaign ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      await gql(
        ctx,
        `mutation pauseCampaign($id: ID!) { pauseCampaign(id: $id) }`,
        { id: (input as { campaignId: string }).campaignId },
      );
      return { success: true };
    },
  });

  rl.registerAction("campaign.duplicate", {
    access: "write",
    description: "Duplicate a campaign",
    inputSchema: t.Object(
      {
        campaignId: t.String({ description: "Source campaign ID" }),
        name: t.String({ description: "New campaign name" }),
        copySettings: t.Optional(t.Boolean({ description: "Copy settings (default: true)" })),
        copyMails: t.Optional(t.Boolean({ description: "Copy mail templates (default: true)" })),
        copyContacts: t.Optional(t.Boolean({ description: "Copy contacts (default: false)" })),
        copyProvider: t.Optional(t.Boolean({ description: "Copy provider (default: true)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        campaignId,
        name,
        copySettings = true,
        copyMails = true,
        copyContacts = false,
        copyProvider = true,
      } = input as Record<string, unknown>;
      const data = await gql(
        ctx,
        `
        mutation duplicateCampaign($fromId: ID!, $name: String!, $copySettings: Boolean!, $copyMails: Boolean!, $copyContacts: Boolean!, $copyProvider: Boolean!) {
          duplicateCampaign(fromId: $fromId, name: $name, copySettings: $copySettings, copyMails: $copyMails, copyContacts: $copyContacts, copyProvider: $copyProvider)
        }`,
        {
          fromId: campaignId,
          name,
          copySettings,
          copyMails,
          copyContacts,
          copyProvider,
        },
      );
      return { _id: data.duplicateCampaign };
    },
  });

  // ── Contact List ────────────────────────────────────

  rl.registerAction("contactList.list", {
    access: "read",
    description: "List all contact lists",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input ?? {}) as { limit?: number };
      const data = await gql(
        ctx,
        `
        query contact_lists {
          contact_lists { _id name contactCount fields usedInCampaign }
        }`,
      );
      const lists = data.contact_lists as unknown[];
      if (limit) return lists.slice(0, limit);
      return lists;
    },
  });

  rl.registerAction("contactList.addContact", {
    access: "write",
    description: "Add a contact to a contact list",
    inputSchema: t.Object(
      {
        contactListId: t.String({ description: "Contact list ID" }),
        email: t.String({ description: "Contact email" }),
        firstName: t.Optional(t.String({ description: "First name" })),
        lastName: t.Optional(t.String({ description: "Last name" })),
        customFields: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Custom fields as key-value pairs" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { contactListId, email, firstName, lastName, customFields } =
        input as Record<string, unknown>;
      const contact: Record<string, unknown> = { email };
      if (firstName) contact.firstName = firstName;
      if (lastName) contact.lastName = lastName;
      if (customFields) Object.assign(contact, customFields);
      const data = await gql(
        ctx,
        `
        mutation AddContactsToListHook($id: ID!, $contact: JSON!) {
          addContactsToListHook(id: $id, contact: $contact)
        }`,
        { id: contactListId, contact },
      );
      return { contactId: data.addContactsToListHook };
    },
  });
}
