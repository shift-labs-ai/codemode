import tailscale from "../../../../codemode-plugins/tailscale/src/index.js";
import type { CredentialFixture } from "./fixture.js";

export default {
  plugin: tailscale,
  name: "tailscale",
  config: {
    clientId: "ts_client",
    clientSecret: "tskey-client-ts_secret",
    // A fresh grant in the flat CLI fields, so the local run signs
    // without a token request first.
    accessToken: "ts_access",
    accessTokenExpiresAt: 4102444800000,
  },
  secrets: ["clientSecret", "accessToken"],
  action: "device.get",
  input: { deviceId: "n123" },
  response: { id: "n123" },
  target: "api",
  wire: {
    url: "https://api.tailscale.com/api/v2/device/n123?fields=all",
    header: ["authorization", "Bearer ts_access"],
  },
} satisfies CredentialFixture;
