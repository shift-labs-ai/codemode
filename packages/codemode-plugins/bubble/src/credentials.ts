import {
  configBase,
  configChoice,
  hostLabel,
  staticCredential,
} from "@shiftlabs/codemode";

/**
 * A Data API token, sent as a bearer to the app's own base: the app's
 * bubbleapps.io host, or the self-hosted domain, with the version-test
 * path prefix when the connection targets the development environment.
 * A self-hosted connection must name its domain, by https or by plain
 * http, which the transport sends only to this machine or through a
 * network that secures it; it is never sent to bubbleapps.io instead.
 */
export const bubbleCredential = staticCredential({
  id: "bubble",
  auth: { kind: "bearer" },
  local: { secret: "apiToken" },
  targets: (config) => {
    const path =
      configChoice(config.environment, ["live", "development"], "live") ===
      "development"
        ? "version-test/api/1.1/"
        : "api/1.1/";
    const baseUrl =
      configChoice(
        config.hosting,
        ["bubbleHosted", "selfHosted"],
        "bubbleHosted",
      ) === "selfHosted"
        ? configBase(config.domain, path)
        : `https://${hostLabel(config.appName)}.bubbleapps.io/${path}`;
    return {
      api: {
        baseUrl,
        methods: ["GET", "POST", "PATCH", "DELETE"],
      },
    };
  },
});
