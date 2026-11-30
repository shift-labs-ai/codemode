import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { actionNetworkCredential } from "./credentials.js";
import * as t from "typebox";

/** Public API base, used only for the resource links Action Network expects in bodies. */
const BASE_URL = "https://actionnetwork.org/api/v2";

/** Action Network's other fields for a resource, by their API names, sent as given. */
const fields = (resource: string) =>
  t.Record(t.String(), t.Unknown(), {
    description: `Other Action Network ${resource} fields by their API names (e.g. browser_url), sent as given`,
  });

async function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, actionNetworkCredential, "actionNetwork", {
    target: "api",
    path: endpoint,
    method,
    query,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

async function paginate(
  ctx: ActionContext,
  endpoint: string,
  itemsKey: string,
  limit?: number,
): Promise<unknown[]> {
  const results: unknown[] = [];
  let page = 1;

  while (true) {
    const data = (await apiRequest(ctx, "GET", endpoint, undefined, {
      page,
      per_page: 25,
    })) as {
      _embedded?: Record<string, unknown[]>;
      _links?: { next?: { href: string } };
    };

    const items = data._embedded?.[itemsKey] ?? [];
    results.push(...items);

    if (limit && results.length >= limit) return results.slice(0, limit);
    if (!data._links?.next) break;
    page++;
  }

  return results;
}

export default function actionNetwork(rl: CodemodePluginAPI) {
  rl.setName("actionNetwork");
  rl.setVersion("0.1.0");
  rl.setCredential(actionNetworkCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Action Network API key",
      env: "ACTION_NETWORK_API_KEY",
    },
  });

  // ── Attendance ──────────────────────────────────────

  rl.registerAction("attendance.create", {
    access: "write",
    description: "Record a person's attendance at an event",
    inputSchema: t.Object(
      {
        eventId: t.String({ description: "Event ID" }),
        personId: t.String({ description: "Person ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { eventId, personId } = input as {
        eventId: string;
        personId: string;
      };
      const body = {
        _links: {
          "osdi:person": {
            href: `${BASE_URL}/people/${personId}`,
          },
        },
      };
      return apiRequest(
        ctx,
        "POST",
        `events/${pathSegment(eventId)}/attendances`,
        body,
      );
    },
  });

  rl.registerAction("attendance.get", {
    access: "read",
    description: "Get a specific attendance record",
    inputSchema: t.Object(
      {
        eventId: t.String({ description: "Event ID" }),
        attendanceId: t.String({ description: "Attendance ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { eventId, attendanceId } = input as {
        eventId: string;
        attendanceId: string;
      };
      return apiRequest(
        ctx,
        "GET",
        `events/${pathSegment(eventId)}/attendances/${pathSegment(attendanceId)}`,
      );
    },
  });

  rl.registerAction("attendance.list", {
    access: "read",
    description: "List attendances for an event",
    inputSchema: t.Object(
      {
        eventId: t.String({ description: "Event ID" }),
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { eventId, limit } = input as { eventId: string; limit?: number };
      return paginate(
        ctx,
        `events/${pathSegment(eventId)}/attendances`,
        "osdi:attendances",
        limit,
      );
    },
  });

  // ── Event ───────────────────────────────────────────

  rl.registerAction("event.create", {
    access: "write",
    description: "Create a new event",
    inputSchema: t.Object(
      {
        title: t.String({ description: "Event title" }),
        originSystem: t.String({ description: "Origin system identifier" }),
        description: t.Optional(t.String({ description: "Event description" })),
        fields: t.Optional(fields("event")),
      },
      { additionalProperties: false },
    ),
    async execute({ title, originSystem, description, fields: other }, ctx) {
      const body: Record<string, unknown> = {
        ...other,
        title,
        origin_system: originSystem,
      };
      if (description) body.description = description;
      return apiRequest(ctx, "POST", "events", body);
    },
  });

  rl.registerAction("event.get", {
    access: "read",
    description: "Get a specific event",
    inputSchema: t.Object(
      {
        eventId: t.String({ description: "Event ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { eventId } = input as { eventId: string };
      return apiRequest(ctx, "GET", `events/${pathSegment(eventId)}`);
    },
  });

  rl.registerAction("event.list", {
    access: "read",
    description: "List all events",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "events", "osdi:events", limit);
    },
  });

  // ── Person ──────────────────────────────────────────

  rl.registerAction("person.create", {
    access: "write",
    description: "Create a new person",
    inputSchema: t.Object(
      {
        email: t.String({ description: "Email address" }),
        givenName: t.Optional(t.String({ description: "First name" })),
        familyName: t.Optional(t.String({ description: "Last name" })),
        fields: t.Optional(fields("person")),
      },
      { additionalProperties: false },
    ),
    async execute({ email, givenName, familyName, fields: other }, ctx) {
      const body: Record<string, unknown> = {
        person: {
          ...other,
          email_addresses: [
            { address: email, primary: true, status: "subscribed" },
          ],
          ...(givenName ? { given_name: givenName } : {}),
          ...(familyName ? { family_name: familyName } : {}),
        },
      };
      return apiRequest(ctx, "POST", "people", body);
    },
  });

  rl.registerAction("person.get", {
    access: "read",
    description: "Get a specific person",
    inputSchema: t.Object(
      {
        personId: t.String({ description: "Person ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { personId } = input as { personId: string };
      return apiRequest(ctx, "GET", `people/${pathSegment(personId)}`);
    },
  });

  rl.registerAction("person.list", {
    access: "read",
    description: "List all people",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "people", "osdi:people", limit);
    },
  });

  rl.registerAction("person.update", {
    access: "write",
    description: "Update a person",
    inputSchema: t.Object(
      {
        personId: t.String({ description: "Person ID" }),
        givenName: t.Optional(t.String({ description: "First name" })),
        familyName: t.Optional(t.String({ description: "Last name" })),
        fields: t.Optional(fields("person")),
      },
      { additionalProperties: false },
    ),
    async execute({ personId, givenName, familyName, fields: other }, ctx) {
      const body: Record<string, unknown> = { ...other };
      if (givenName !== undefined) body.given_name = givenName;
      if (familyName !== undefined) body.family_name = familyName;
      return apiRequest(ctx, "PUT", `people/${pathSegment(personId)}`, body);
    },
  });

  // ── Petition ────────────────────────────────────────

  rl.registerAction("petition.create", {
    access: "write",
    description: "Create a new petition",
    inputSchema: t.Object(
      {
        title: t.String({ description: "Petition title" }),
        originSystem: t.String({ description: "Origin system identifier" }),
        target: t.Optional(t.String({ description: "Comma-separated list of targets" })),
        fields: t.Optional(fields("petition")),
      },
      { additionalProperties: false },
    ),
    async execute({ title, originSystem, target, fields: other }, ctx) {
      const body: Record<string, unknown> = {
        ...other,
        title,
        origin_system: originSystem,
      };
      if (target) {
        body.target = (target as string)
          .split(",")
          .map((name) => ({ name: name.trim() }));
      }
      return apiRequest(ctx, "POST", "petitions", body);
    },
  });

  rl.registerAction("petition.get", {
    access: "read",
    description: "Get a specific petition",
    inputSchema: t.Object(
      {
        petitionId: t.String({ description: "Petition ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { petitionId } = input as { petitionId: string };
      return apiRequest(ctx, "GET", `petitions/${pathSegment(petitionId)}`);
    },
  });

  rl.registerAction("petition.list", {
    access: "read",
    description: "List all petitions",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "petitions", "osdi:petitions", limit);
    },
  });

  rl.registerAction("petition.update", {
    access: "write",
    description: "Update a petition",
    inputSchema: t.Object(
      {
        petitionId: t.String({ description: "Petition ID" }),
        title: t.Optional(t.String({ description: "Petition title" })),
        target: t.Optional(t.String({ description: "Comma-separated list of targets" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { petitionId, target, ...rest } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { ...rest };
      if (target) {
        body.target = (target as string)
          .split(",")
          .map((name) => ({ name: name.trim() }));
      }
      return apiRequest(
        ctx,
        "PUT",
        `petitions/${pathSegment(petitionId)}`,
        body,
      );
    },
  });

  // ── Signature ───────────────────────────────────────

  rl.registerAction("signature.create", {
    access: "write",
    description: "Add a signature to a petition",
    inputSchema: t.Object(
      {
        petitionId: t.String({ description: "Petition ID" }),
        personId: t.String({ description: "Person ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { petitionId, personId } = input as {
        petitionId: string;
        personId: string;
      };
      const body = {
        _links: {
          "osdi:person": { href: `${BASE_URL}/people/${personId}` },
        },
      };
      return apiRequest(
        ctx,
        "POST",
        `petitions/${pathSegment(petitionId)}/signatures`,
        body,
      );
    },
  });

  rl.registerAction("signature.get", {
    access: "read",
    description: "Get a specific signature",
    inputSchema: t.Object(
      {
        petitionId: t.String({ description: "Petition ID" }),
        signatureId: t.String({ description: "Signature ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { petitionId, signatureId } = input as {
        petitionId: string;
        signatureId: string;
      };
      return apiRequest(
        ctx,
        "GET",
        `petitions/${pathSegment(petitionId)}/signatures/${pathSegment(signatureId)}`,
      );
    },
  });

  rl.registerAction("signature.list", {
    access: "read",
    description: "List signatures on a petition",
    inputSchema: t.Object(
      {
        petitionId: t.String({ description: "Petition ID" }),
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { petitionId, limit } = input as {
        petitionId: string;
        limit?: number;
      };
      return paginate(
        ctx,
        `petitions/${pathSegment(petitionId)}/signatures`,
        "osdi:signatures",
        limit,
      );
    },
  });

  rl.registerAction("signature.update", {
    access: "write",
    description: "Update a signature",
    inputSchema: t.Object(
      {
        petitionId: t.String({ description: "Petition ID" }),
        signatureId: t.String({ description: "Signature ID" }),
        fields: fields("signature"),
      },
      { additionalProperties: false },
    ),
    async execute({ petitionId, signatureId, fields: changes }, ctx) {
      return apiRequest(
        ctx,
        "PUT",
        `petitions/${pathSegment(petitionId)}/signatures/${pathSegment(signatureId)}`,
        changes,
      );
    },
  });

  // ── Tag ─────────────────────────────────────────────

  rl.registerAction("tag.create", {
    access: "write",
    description: "Create a new tag",
    inputSchema: t.Object(
      {
        name: t.String({ description: "Tag name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { name } = input as { name: string };
      return apiRequest(ctx, "POST", "tags", { name });
    },
  });

  rl.registerAction("tag.get", {
    access: "read",
    description: "Get a specific tag",
    inputSchema: t.Object(
      {
        tagId: t.String({ description: "Tag ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tagId } = input as { tagId: string };
      return apiRequest(ctx, "GET", `tags/${pathSegment(tagId)}`);
    },
  });

  rl.registerAction("tag.list", {
    access: "read",
    description: "List all tags",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { limit } = (input as { limit?: number }) ?? {};
      return paginate(ctx, "tags", "osdi:tags", limit);
    },
  });

  // ── Person Tag ──────────────────────────────────────

  rl.registerAction("personTag.add", {
    access: "write",
    description: "Add a tag to a person",
    inputSchema: t.Object(
      {
        tagId: t.String({ description: "Tag ID" }),
        personId: t.String({ description: "Person ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tagId, personId } = input as { tagId: string; personId: string };
      const body = {
        _links: {
          "osdi:person": { href: `${BASE_URL}/people/${personId}` },
        },
      };
      return apiRequest(
        ctx,
        "POST",
        `tags/${pathSegment(tagId)}/taggings`,
        body,
      );
    },
  });

  rl.registerAction("personTag.remove", {
    access: "write",
    description: "Remove a tag from a person",
    inputSchema: t.Object(
      {
        tagId: t.String({ description: "Tag ID" }),
        taggingId: t.String({ description: "Tagging ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { tagId, taggingId } = input as {
        tagId: string;
        taggingId: string;
      };
      return apiRequest(
        ctx,
        "DELETE",
        `tags/${pathSegment(tagId)}/taggings/${pathSegment(taggingId)}`,
      );
    },
  });
}
