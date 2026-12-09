import { configBase, staticCredential } from "@shiftlabs/codemode";

/** An API token, sent as `Authorization: Token …` to the server in config. */
export const kobotoolboxCredential = staticCredential({
  id: "kobotoolbox",
  auth: { kind: "apiKey", header: "Authorization", prefix: "Token " },
  local: { secret: "token" },
  targets: (config) => ({
    api: {
      baseUrl: configBase(config.url, "api/v2/"),
      methods: ["GET", "POST", "PATCH", "DELETE"],
    },
  }),
});
