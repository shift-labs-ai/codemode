import type { CodemodePluginAPI } from "@shiftlabs/codemode";

/**
 * The login a host's tailnet signs in with, kept as a connection so a
 * host stores it as it stores any other: encrypted, at a level, with who
 * connected it. It has no actions: the network it starts is the host's
 * (`tailscale()`), and what the agent calls goes through it. Each field
 * names its variable (`env`), which is what makes it part of the login.
 */
export default function tailnet(rl: CodemodePluginAPI) {
  rl.setName("tailnet");
  rl.setVersion("0.1.0");
  rl.setConnectionSchema({
    authKey: {
      type: "string",
      required: true,
      env: "TAILSCALE_AUTH_KEY",
      description:
        "A Tailscale auth key (tskey-auth-…: reusable, ephemeral, tagged with the tag below), or an OAuth client secret (tskey-client-…) allowed to create keys for that tag. Each start joins as a new ephemeral device.",
    },
    tags: {
      type: "string",
      required: true,
      env: "TAILSCALE_TAGS",
      description:
        "The tag the device joins with, such as tag:vex-orders. The tailnet's access rules decide what it reaches.",
    },
    hostname: {
      type: "string",
      required: false,
      env: "TAILSCALE_HOSTNAME",
      description:
        "The device's name on the tailnet. Default: the name the host gives it, else this machine's.",
    },
    exitNode: {
      type: "string",
      required: false,
      env: "TAILSCALE_EXIT_NODE",
      description:
        "A device to send every non-tailnet host through, such as a phone running as an exit node, so the internet sees its address. When it is off, calls are refused, never sent from the server. Default: none, and only tailnet devices are reachable.",
    },
    controlUrl: {
      type: "string",
      required: false,
      env: "TAILSCALE_CONTROL_URL",
      description:
        "The control server to sign in to, for a self-hosted Headscale tailnet. Default: Tailscale's.",
    },
  });
}
