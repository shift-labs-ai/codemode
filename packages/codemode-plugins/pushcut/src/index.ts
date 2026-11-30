import { credentialJson, pathSegment, type CodemodePluginAPI } from "@shiftlabs/codemode";
import { pushcutCredential } from "./credentials.js";
import * as t from "typebox";

export default function pushcut(rl: CodemodePluginAPI) {
  rl.setName("pushcut");
  rl.setVersion("0.1.0");
  rl.setCredential(pushcutCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Pushcut API key",
      env: "PUSHCUT_API_KEY",
    },
  });

  rl.registerAction("notification.send", {
    access: "write",
    description: "Send a Pushcut notification",
    inputSchema: t.Object(
      {
        notificationName: t.String({ description: "Notification name or ID" }),
        text: t.Optional(t.String({ description: "Override notification text" })),
        title: t.Optional(t.String({ description: "Override notification title" })),
        input: t.Optional(t.String({ description: "Value passed as input to the action" })),
        devices: t.Optional(t.Array(t.Unknown(), { description: "Array of device IDs (default: all)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (p.text) body.text = p.text;
      if (p.title) body.title = p.title;
      if (p.input) body.input = p.input;
      if (p.devices) body.devices = p.devices;
      return credentialJson(ctx, pushcutCredential, "pushcut", {
        target: "api",
        path: `notifications/${pathSegment(p.notificationName)}`,
        method: "POST",
        json: body,
      });
    },
  });
}
