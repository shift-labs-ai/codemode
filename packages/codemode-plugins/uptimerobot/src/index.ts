import {
  type ActionContext,
  credentialJson,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { uptimerobotCredential } from "./credentials.js";
import * as t from "typebox";

/** An UptimeRobot form call; an answer whose stat is not "ok" is a failure. */
async function apiRequest(
  ctx: ActionContext,
  endpoint: string,
  body: Record<string, unknown> = {},
): Promise<unknown> {
  const data = await credentialJson<Record<string, unknown>>(
    ctx,
    uptimerobotCredential,
    "uptimerobot",
    { target: "api", path: endpoint, method: "POST", form: body },
  );
  if (data.stat !== "ok")
    throw new Error(`UptimeRobot error: ${JSON.stringify(data)}`);
  return data;
}

export default function uptimerobot(rl: CodemodePluginAPI) {
  rl.setName("uptimerobot");
  rl.setVersion("0.1.0");
  rl.setCredential(uptimerobotCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "UptimeRobot API key",
      env: "UPTIMEROBOT_API_KEY",
    },
  });

  // ── Account ─────────────────────────────────────────

  rl.registerAction("account.get", {
    access: "read",
    description: "Get account details",
    inputSchema: t.Object({}, { additionalProperties: false }),
    async execute(_input, ctx) {
      const data = (await apiRequest(ctx, "getAccountDetails")) as Record<
        string,
        unknown
      >;
      return data.account;
    },
  });

  // ── Monitor ─────────────────────────────────────────

  rl.registerAction("monitor.create", {
    access: "write",
    description: "Create a monitor",
    inputSchema: t.Object(
      {
        friendlyName: t.String(),
        url: t.String(),
        type: t.Number({ description: "1=HTTP(s), 2=Keyword, 3=Ping, 4=Port, 5=Heartbeat" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(ctx, "newMonitor", {
        friendly_name: p.friendlyName,
        url: p.url,
        type: p.type,
      })) as Record<string, unknown>;
      return data.monitor;
    },
  });

  rl.registerAction("monitor.get", {
    access: "read",
    description: "Get a monitor by ID",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "getMonitors", {
        monitors: (input as Record<string, unknown>).id,
      })) as Record<string, unknown>;
      return data.monitors;
    },
  });

  rl.registerAction("monitor.list", {
    access: "read",
    description: "List monitors",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.limit) body.limit = p.limit;
      const data = (await apiRequest(ctx, "getMonitors", body)) as Record<
        string,
        unknown
      >;
      return data.monitors;
    },
  });

  rl.registerAction("monitor.update", {
    access: "write",
    description: "Update a monitor",
    inputSchema: t.Object(
      {
        id: t.String(),
        friendlyName: t.Optional(t.String()),
        url: t.Optional(t.String()),
        type: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...fields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { id };
      if (fields.friendlyName) body.friendly_name = fields.friendlyName;
      if (fields.url) body.url = fields.url;
      if (fields.type) body.type = fields.type;
      const data = (await apiRequest(ctx, "editMonitor", body)) as Record<
        string,
        unknown
      >;
      return data.monitor;
    },
  });

  rl.registerAction("monitor.delete", {
    access: "write",
    description: "Delete a monitor",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "deleteMonitor", {
        id: (input as Record<string, unknown>).id,
      })) as Record<string, unknown>;
      return data.monitor;
    },
  });

  rl.registerAction("monitor.reset", {
    access: "write",
    description: "Reset a monitor's stats",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "resetMonitor", {
        id: (input as Record<string, unknown>).id,
      })) as Record<string, unknown>;
      return data.monitor;
    },
  });

  // ── Alert Contact ───────────────────────────────────

  rl.registerAction("alertContact.create", {
    access: "write",
    description: "Create an alert contact",
    inputSchema: t.Object(
      {
        friendlyName: t.String(),
        value: t.String({ description: "Email or phone" }),
        type: t.Number({ description: "1=SMS, 2=Email, 3=Twitter, 5=Pushbullet, 11=Slack" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(ctx, "newAlertContact", {
        friendly_name: p.friendlyName,
        value: p.value,
        type: p.type,
      })) as Record<string, unknown>;
      return data.alertcontact;
    },
  });

  rl.registerAction("alertContact.get", {
    access: "read",
    description: "Get an alert contact by ID",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "getAlertContacts", {
        alert_contacts: (input as Record<string, unknown>).id,
      })) as Record<string, unknown>;
      return data.alert_contacts;
    },
  });

  rl.registerAction("alertContact.list", {
    access: "read",
    description: "List alert contacts",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const body: Record<string, unknown> = {};
      if ((input as Record<string, unknown>)?.limit)
        body.limit = (input as Record<string, unknown>).limit;
      const data = (await apiRequest(ctx, "getAlertContacts", body)) as Record<
        string,
        unknown
      >;
      return data.alert_contacts;
    },
  });

  rl.registerAction("alertContact.update", {
    access: "write",
    description: "Update an alert contact",
    inputSchema: t.Object(
      {
        id: t.String(),
        friendlyName: t.Optional(t.String()),
        value: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...fields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { id };
      if (fields.friendlyName) body.friendly_name = fields.friendlyName;
      if (fields.value) body.value = fields.value;
      const data = (await apiRequest(ctx, "editAlertContact", body)) as Record<
        string,
        unknown
      >;
      return data.alert_contact;
    },
  });

  rl.registerAction("alertContact.delete", {
    access: "write",
    description: "Delete an alert contact",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "deleteAlertContact", {
        id: (input as Record<string, unknown>).id,
      })) as Record<string, unknown>;
      return data.alert_contact;
    },
  });

  // ── Maintenance Window ──────────────────────────────

  rl.registerAction("maintenanceWindow.create", {
    access: "write",
    description: "Create a maintenance window",
    inputSchema: t.Object(
      {
        friendlyName: t.String(),
        type: t.Number({ description: "1=Once, 2=Daily, 3=Weekly, 4=Monthly" }),
        startTime: t.String({ description: "ISO datetime for once, HH:mm for recurring" }),
        duration: t.Number({ description: "Duration in minutes" }),
        value: t.Optional(t.Number({ description: "Day of week (1-7) or month (1-28) for weekly/monthly" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        friendly_name: p.friendlyName,
        type: p.type,
        start_time: p.startTime,
        duration: p.duration,
      };
      if (p.value) body.value = p.value;
      const data = (await apiRequest(ctx, "newMWindow", body)) as Record<
        string,
        unknown
      >;
      return data.mwindow;
    },
  });

  rl.registerAction("maintenanceWindow.get", {
    access: "read",
    description: "Get a maintenance window",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "getMWindows", {
        mwindows: (input as Record<string, unknown>).id,
      })) as Record<string, unknown>;
      return data.mwindows;
    },
  });

  rl.registerAction("maintenanceWindow.list", {
    access: "read",
    description: "List maintenance windows",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const body: Record<string, unknown> = {};
      if ((input as Record<string, unknown>)?.limit)
        body.limit = (input as Record<string, unknown>).limit;
      const data = (await apiRequest(ctx, "getMWindows", body)) as Record<
        string,
        unknown
      >;
      return data.mwindows;
    },
  });

  rl.registerAction("maintenanceWindow.update", {
    access: "write",
    description: "Update a maintenance window",
    inputSchema: t.Object(
      {
        id: t.String(),
        friendlyName: t.Optional(t.String()),
        duration: t.Optional(t.Number()),
        startTime: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...fields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { id };
      if (fields.friendlyName) body.friendly_name = fields.friendlyName;
      if (fields.duration) body.duration = fields.duration;
      if (fields.startTime) body.start_time = fields.startTime;
      const data = (await apiRequest(ctx, "editMWindow", body)) as Record<
        string,
        unknown
      >;
      return data.mwindow;
    },
  });

  rl.registerAction("maintenanceWindow.delete", {
    access: "write",
    description: "Delete a maintenance window",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return apiRequest(ctx, "deleteMWindow", {
        id: (input as Record<string, unknown>).id,
      });
    },
  });

  // ── Public Status Page ──────────────────────────────

  rl.registerAction("publicStatusPage.create", {
    access: "write",
    description: "Create a public status page",
    inputSchema: t.Object(
      {
        friendlyName: t.String(),
        monitors: t.String({ description: "Monitor IDs (comma-separated or 0 for all)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await apiRequest(ctx, "newPSP", {
        friendly_name: p.friendlyName,
        monitors: p.monitors,
      })) as Record<string, unknown>;
      return data.psp;
    },
  });

  rl.registerAction("publicStatusPage.get", {
    access: "read",
    description: "Get a public status page",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "getPSPs", {
        psps: (input as Record<string, unknown>).id,
      })) as Record<string, unknown>;
      return data.psps;
    },
  });

  rl.registerAction("publicStatusPage.list", {
    access: "read",
    description: "List public status pages",
    inputSchema: t.Object(
      {
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const body: Record<string, unknown> = {};
      if ((input as Record<string, unknown>)?.limit)
        body.limit = (input as Record<string, unknown>).limit;
      const data = (await apiRequest(ctx, "getPSPs", body)) as Record<
        string,
        unknown
      >;
      return data.psps;
    },
  });

  rl.registerAction("publicStatusPage.update", {
    access: "write",
    description: "Update a public status page",
    inputSchema: t.Object(
      {
        id: t.String(),
        friendlyName: t.Optional(t.String()),
        monitors: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { id, ...fields } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { id };
      if (fields.friendlyName) body.friendly_name = fields.friendlyName;
      if (fields.monitors) body.monitors = fields.monitors;
      const data = (await apiRequest(ctx, "editPSP", body)) as Record<
        string,
        unknown
      >;
      return data.psp;
    },
  });

  rl.registerAction("publicStatusPage.delete", {
    access: "write",
    description: "Delete a public status page",
    inputSchema: t.Object(
      {
        id: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const data = (await apiRequest(ctx, "deletePSP", {
        id: (input as Record<string, unknown>).id,
      })) as Record<string, unknown>;
      return data.psp;
    },
  });
}
