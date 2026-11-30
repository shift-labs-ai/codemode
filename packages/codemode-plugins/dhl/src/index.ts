import { credentialJson, type CodemodePluginAPI } from "@shiftlabs/codemode";
import { dhlCredential } from "./credentials.js";
import * as t from "typebox";

export default function dhl(rl: CodemodePluginAPI) {
  rl.setName("dhl");
  rl.setVersion("0.1.0");
  rl.setCredential(dhlCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "DHL API key",
      env: "DHL_API_KEY",
    },
  });

  rl.registerAction("shipment.track", {
    access: "read",
    description: "Get tracking details for a shipment",
    inputSchema: t.Object(
      {
        trackingNumber: t.String({ description: "DHL tracking number" }),
        recipientPostalCode: t.Optional(t.String({ description: "Recipient postal code for more detailed info" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { trackingNumber, recipientPostalCode } = input as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = { trackingNumber };
      if (recipientPostalCode) qs.recipientPostalCode = recipientPostalCode;
      const data = (await credentialJson(ctx, dhlCredential, "dhl", {
        target: "api",
        path: "track/shipments",
        query: qs,
      })) as Record<string, unknown>;
      return data.shipments;
    },
  });
}
