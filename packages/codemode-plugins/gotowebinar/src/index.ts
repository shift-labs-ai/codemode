import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { gotowebinarCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: unknown,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, gotowebinarCredential, "gotowebinar", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    ...(body !== undefined && method !== "GET" && method !== "DELETE"
      ? { json: body }
      : {}),
  });
}

function getConn(ctx: ActionContext) {
  return {
    organizerKey: ctx.connection.config.organizerKey as string,
  };
}

export default function gotowebinar(rl: CodemodePluginAPI) {
  rl.setName("gotowebinar");
  rl.setVersion("0.1.0");
  rl.setCredential(gotowebinarCredential);

  rl.setConnectionSchema({
    accessToken: {
      type: "string",
      required: true,
      description: "GoTo OAuth2 access token",
      env: "GOTO_ACCESS_TOKEN",
    },
    organizerKey: {
      type: "string",
      required: true,
      description: "Organizer key",
      env: "GOTO_ORGANIZER_KEY",
    },
  });

  // ── Webinar ─────────────────────────────────────────

  rl.registerAction("webinar.create", {
    access: "write",
    description: "Create a webinar",
    inputSchema: t.Object(
      {
        subject: t.String({ description: "Webinar subject" }),
        times: t.Array(t.Unknown(), { description: "Array of {startTime, endTime} (ISO 8601)" }),
        description: t.Optional(t.String({ description: "Description" })),
        timeZone: t.Optional(t.String({ description: "Time zone" })),
        type: t.Optional(t.String({ description: "single_session, series, sequence" })),
        isPasswordProtected: t.Optional(t.Boolean({ description: "Require password" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        subject,
        times,
        description: desc,
        timeZone,
        type,
        isPasswordProtected,
      } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      const body: Record<string, unknown> = { subject, times };
      if (desc) body.description = desc;
      if (timeZone) body.timeZone = timeZone;
      if (type) body.type = type;
      if (isPasswordProtected !== undefined)
        body.isPasswordProtected = isPasswordProtected;
      return apiRequest(
        ctx,
        "POST",
        `organizers/${pathSegment(organizerKey)}/webinars`,
        body,
      );
    },
  });

  rl.registerAction("webinar.get", {
    access: "read",
    description: "Get a webinar",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment((input as { webinarKey: string }).webinarKey)}`,
      );
    },
  });

  rl.registerAction("webinar.list", {
    access: "read",
    description: "List webinars",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organizerKey } = getConn(ctx);
      const data = (await apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars`,
      )) as Record<string, unknown>;
      const list =
        (data._embedded as Record<string, unknown>)?.webinars ?? data;
      if ((input as Record<string, unknown>)?.limit && Array.isArray(list))
        return (list as unknown[]).slice(0, (input as { limit: number }).limit);
      return list;
    },
  });

  rl.registerAction("webinar.update", {
    access: "write",
    description: "Update a webinar",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        subject: t.Optional(t.String({ description: "New subject" })),
        description: t.Optional(t.String({ description: "New description" })),
        times: t.Optional(t.Array(t.Unknown(), { description: "New times" })),
        timeZone: t.Optional(t.String({ description: "New time zone" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        webinarKey,
        subject,
        description: desc,
        times,
        timeZone,
      } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      const body: Record<string, unknown> = {};
      if (subject) body.subject = subject;
      if (desc) body.description = desc;
      if (times) body.times = times;
      if (timeZone) body.timeZone = timeZone;
      return apiRequest(
        ctx,
        "PUT",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}`,
        body,
      );
    },
  });

  rl.registerAction("webinar.delete", {
    access: "write",
    description: "Delete a webinar",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        sendCancellationEmails: t.Optional(t.Boolean({ description: "Send cancellation emails" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, sendCancellationEmails } = input as Record<
        string,
        unknown
      >;
      const { organizerKey } = getConn(ctx);
      const qs: Record<string, unknown> = {};
      if (sendCancellationEmails !== undefined)
        qs.sendCancellationEmails = sendCancellationEmails;
      await apiRequest(
        ctx,
        "DELETE",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}`,
        undefined,
        qs,
      );
      return { success: true };
    },
  });

  // ── Registrant ──────────────────────────────────────

  rl.registerAction("registrant.create", {
    access: "write",
    description: "Register a person for a webinar",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        firstName: t.String({ description: "First name" }),
        lastName: t.String({ description: "Last name" }),
        email: t.String({ description: "Email" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, firstName, lastName, email } = input as Record<
        string,
        unknown
      >;
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "POST",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/registrants`,
        { firstName, lastName, email },
      );
    },
  });

  rl.registerAction("registrant.get", {
    access: "read",
    description: "Get a registrant",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        registrantKey: t.String({ description: "Registrant key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, registrantKey } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/registrants/${pathSegment(registrantKey)}`,
      );
    },
  });

  rl.registerAction("registrant.list", {
    access: "read",
    description: "List registrants for a webinar",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment((input as { webinarKey: string }).webinarKey)}/registrants`,
      );
    },
  });

  rl.registerAction("registrant.delete", {
    access: "write",
    description: "Delete a registrant",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        registrantKey: t.String({ description: "Registrant key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, registrantKey } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      await apiRequest(
        ctx,
        "DELETE",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/registrants/${pathSegment(registrantKey)}`,
      );
      return { success: true };
    },
  });

  // ── Session ─────────────────────────────────────────

  rl.registerAction("session.get", {
    access: "read",
    description: "Get a session",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        sessionKey: t.String({ description: "Session key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, sessionKey } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/sessions/${pathSegment(sessionKey)}`,
      );
    },
  });

  rl.registerAction("session.list", {
    access: "read",
    description: "List sessions for a webinar",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment((input as { webinarKey: string }).webinarKey)}/sessions`,
      );
    },
  });

  rl.registerAction("session.getPerformance", {
    access: "read",
    description: "Get session performance details",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        sessionKey: t.String({ description: "Session key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, sessionKey } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/sessions/${pathSegment(sessionKey)}/performance`,
      );
    },
  });

  // ── Attendee ────────────────────────────────────────

  rl.registerAction("attendee.get", {
    access: "read",
    description: "Get an attendee",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        sessionKey: t.String({ description: "Session key" }),
        registrantKey: t.String({ description: "Registrant key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, sessionKey, registrantKey } = input as Record<
        string,
        unknown
      >;
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/sessions/${pathSegment(sessionKey)}/attendees/${pathSegment(registrantKey)}`,
      );
    },
  });

  rl.registerAction("attendee.list", {
    access: "read",
    description: "List attendees for a session",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        sessionKey: t.String({ description: "Session key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, sessionKey } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/sessions/${pathSegment(sessionKey)}/attendees`,
      );
    },
  });

  // ── Coorganizer ─────────────────────────────────────

  rl.registerAction("coorganizer.create", {
    access: "write",
    description: "Add a co-organizer to a webinar",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        external: t.Boolean({ description: "true for external, false for internal" }),
        organizerKey: t.Optional(t.String({ description: "Organizer key (internal)" })),
        givenName: t.Optional(t.String({ description: "First name (external)" })),
        email: t.Optional(t.String({ description: "Email (external)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        webinarKey,
        external,
        organizerKey: coorgKey,
        givenName,
        email,
      } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      const body: Record<string, unknown> = { external };
      if (coorgKey) body.organizerKey = coorgKey;
      if (givenName) body.givenName = givenName;
      if (email) body.email = email;
      return apiRequest(
        ctx,
        "POST",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/coorganizers`,
        [body],
      );
    },
  });

  rl.registerAction("coorganizer.list", {
    access: "read",
    description: "List co-organizers",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment((input as { webinarKey: string }).webinarKey)}/coorganizers`,
      );
    },
  });

  rl.registerAction("coorganizer.delete", {
    access: "write",
    description: "Remove a co-organizer",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        coorganizerKey: t.String({ description: "Co-organizer key" }),
        external: t.Optional(t.Boolean({ description: "Whether external" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, coorganizerKey, external } = input as Record<
        string,
        unknown
      >;
      const { organizerKey } = getConn(ctx);
      const qs: Record<string, unknown> = {};
      if (external !== undefined) qs.external = external;
      await apiRequest(
        ctx,
        "DELETE",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/coorganizers/${pathSegment(coorganizerKey)}`,
        undefined,
        qs,
      );
      return { success: true };
    },
  });

  // ── Panelist ────────────────────────────────────────

  rl.registerAction("panelist.create", {
    access: "write",
    description: "Add a panelist to a webinar",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        name: t.String({ description: "Panelist name" }),
        email: t.String({ description: "Panelist email" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, name, email } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "POST",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/panelists`,
        [{ name, email }],
      );
    },
  });

  rl.registerAction("panelist.list", {
    access: "read",
    description: "List panelists",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { organizerKey } = getConn(ctx);
      return apiRequest(
        ctx,
        "GET",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment((input as { webinarKey: string }).webinarKey)}/panelists`,
      );
    },
  });

  rl.registerAction("panelist.delete", {
    access: "write",
    description: "Remove a panelist",
    inputSchema: t.Object(
      {
        webinarKey: t.String({ description: "Webinar key" }),
        panelistKey: t.String({ description: "Panelist key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { webinarKey, panelistKey } = input as Record<string, unknown>;
      const { organizerKey } = getConn(ctx);
      await apiRequest(
        ctx,
        "DELETE",
        `organizers/${pathSegment(organizerKey)}/webinars/${pathSegment(webinarKey)}/panelists/${pathSegment(panelistKey)}`,
      );
      return { success: true };
    },
  });
}
