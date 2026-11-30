import {
  type ActionContext,
  credentialJson,
  credentialOk,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { homeAssistantCredential } from "./credentials.js";
import * as t from "typebox";

/** One Home Assistant call: every endpoint is a path beneath /api/. */
function ha(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, homeAssistantCredential, "homeAssistant", {
    target: "api",
    path: endpoint,
    method,
    query: qs,
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

export default function homeAssistant(rl: CodemodePluginAPI) {
  rl.setName("homeAssistant");
  rl.setVersion("0.1.0");
  rl.setCredential(homeAssistantCredential);

  rl.setConnectionSchema({
    host: {
      type: "string",
      required: true,
      description: "Home Assistant host (e.g. 192.168.1.100)",
      env: "HASS_HOST",
    },
    port: {
      type: "number",
      required: false,
      description: "Port (default: 8123)",
      default: "8123",
    },
    ssl: {
      type: "boolean",
      required: false,
      description: "Use HTTPS",
      default: "false",
    },
    accessToken: {
      type: "string",
      required: true,
      description: "Long-lived access token",
      env: "HASS_TOKEN",
    },
  });

  rl.registerAction("config.get", {
    access: "read",
    description: "Get Home Assistant configuration",
    async execute(_input, ctx) {
      return ha(ctx, "GET", "config");
    },
  });

  rl.registerAction("config.check", {
    access: "read",
    description: "Check if configuration is valid",
    async execute(_input, ctx) {
      return ha(ctx, "POST", "config/core/check_config");
    },
  });

  rl.registerAction("service.list", {
    access: "read",
    description: "List available services",
    async execute(_input, ctx) {
      return ha(ctx, "GET", "services");
    },
  });

  rl.registerAction("service.call", {
    access: "write",
    description: "Call a service",
    inputSchema: t.Object(
      {
        domain: t.String({ description: "Service domain (e.g. light, switch)" }),
        service: t.String({ description: "Service name (e.g. turn_on)" }),
        serviceData: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Service data (e.g. {entity_id: 'light.kitchen'})" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { domain, service, serviceData } = input as Record<string, unknown>;
      return ha(
        ctx,
        "POST",
        `services/${pathSegment(domain)}/${pathSegment(service)}`,
        (serviceData as Record<string, unknown>) ?? {},
      );
    },
  });

  rl.registerAction("state.list", {
    access: "read",
    description: "List all entity states",
    async execute(_input, ctx) {
      return ha(ctx, "GET", "states");
    },
  });

  rl.registerAction("state.get", {
    access: "read",
    description: "Get state of an entity",
    inputSchema: t.Object(
      {
        entityId: t.String({ description: "Entity ID (e.g. light.kitchen)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return ha(
        ctx,
        "GET",
        `states/${pathSegment((input as { entityId: string }).entityId)}`,
      );
    },
  });

  rl.registerAction("state.set", {
    access: "write",
    description: "Set/update state of an entity",
    inputSchema: t.Object(
      {
        entityId: t.String({ description: "Entity ID" }),
        state: t.String({ description: "New state value" }),
        attributes: t.Optional(t.Record(t.String(), t.Unknown(), { description: "State attributes" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { entityId, state, attributes } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { state };
      if (attributes) body.attributes = attributes;
      return ha(ctx, "POST", `states/${pathSegment(entityId)}`, body);
    },
  });

  rl.registerAction("event.list", {
    access: "read",
    description: "List event types",
    async execute(_input, ctx) {
      return ha(ctx, "GET", "events");
    },
  });

  rl.registerAction("event.fire", {
    access: "write",
    description: "Fire an event",
    inputSchema: t.Object(
      {
        eventType: t.String({ description: "Event type" }),
        eventData: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Event data" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { eventType, eventData } = input as Record<string, unknown>;
      return ha(
        ctx,
        "POST",
        `events/${pathSegment(eventType)}`,
        (eventData as Record<string, unknown>) ?? {},
      );
    },
  });

  rl.registerAction("log.getErrors", {
    access: "read",
    description: "Get error log",
    async execute(_input, ctx) {
      return ha(ctx, "GET", "error_log");
    },
  });

  rl.registerAction("log.getLogbook", {
    access: "read",
    description: "Get logbook entries",
    inputSchema: t.Object(
      {
        entityId: t.Optional(t.String({ description: "Filter by entity ID" })),
        startTime: t.Optional(t.String({ description: "Start time (ISO 8601)" })),
        endTime: t.Optional(t.String({ description: "End time (ISO 8601)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { entityId, startTime, endTime } = (input ?? {}) as Record<
        string,
        unknown
      >;
      let endpoint = "logbook";
      if (startTime) endpoint += `/${pathSegment(startTime)}`;
      const qs: Record<string, unknown> = {};
      if (entityId) qs.entity = entityId;
      if (endTime) qs.end_time = endTime;
      return ha(ctx, "GET", endpoint, undefined, qs);
    },
  });

  rl.registerAction("template.render", {
    access: "read",
    description: "Render a Jinja2 template",
    inputSchema: t.Object(
      {
        template: t.String({ description: "Jinja2 template string" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      // /api/template answers the rendered value as plain text, not JSON.
      const res = await credentialOk(
        ctx,
        homeAssistantCredential,
        "homeAssistant",
        {
          target: "api",
          path: "template",
          method: "POST",
          json: { template: (input as { template: string }).template },
        },
      );
      return res.text();
    },
  });

  rl.registerAction("history.get", {
    access: "read",
    description: "Get state history for entities",
    inputSchema: t.Object(
      {
        entityIds: t.Optional(t.String({ description: "Comma-separated entity IDs" })),
        startTime: t.Optional(t.String({ description: "Start time (ISO 8601)" })),
        endTime: t.Optional(t.String({ description: "End time" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { entityIds, startTime, endTime } = (input ?? {}) as Record<
        string,
        unknown
      >;
      let endpoint = "history/period";
      if (startTime) endpoint += `/${pathSegment(startTime)}`;
      const qs: Record<string, unknown> = {};
      if (entityIds) qs.filter_entity_id = entityIds;
      if (endTime) qs.end_time = endTime;
      return ha(ctx, "GET", endpoint, undefined, qs);
    },
  });
}
