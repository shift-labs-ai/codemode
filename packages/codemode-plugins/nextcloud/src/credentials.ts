import { AuthError, configBase, staticCredential } from "@shiftlabs/codemode";

/**
 * A username and password (or app token) as HTTP Basic, on two targets of
 * the connection's server: the WebDAV base it names, and the OCS API
 * beneath the server root, found before `/remote.php/`. A WebDAV URL
 * without that segment is refused: its OCS base cannot be known. The
 * server is https, or plain http, which the transport sends only to this
 * machine or through a network that secures it.
 */
export const nextcloudCredential = staticCredential({
  id: "nextcloud",
  auth: { kind: "basic" },
  local: { username: "username", password: "password" },
  targets: (config) => {
    const dav = configBase(config.webDavUrl, "");
    const root = dav.indexOf("/remote.php/");
    if (root < 0) throw new AuthError("invalid_credentials");
    return {
      dav: { baseUrl: dav, methods: ["DELETE", "MKCOL", "COPY", "MOVE"] },
      ocs: {
        baseUrl: configBase(dav.slice(0, root), "ocs/"),
        methods: ["GET", "POST", "PUT", "DELETE"],
        allowedHeaders: ["OCS-APIRequest"],
      },
    };
  },
});
