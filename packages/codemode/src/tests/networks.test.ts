/**
 * Networks: every request and connection an action makes goes through
 * the network its connection names, which the host configures.
 *
 * Pinned here:
 *   - a connection that names no network goes through `internet`: the
 *     host's, or this process's own `fetch` when the host gave none;
 *   - a connection that names one gets exactly that network as
 *     `ctx.network`, and its signed requests go through its `fetch`, never
 *     the global one;
 *   - a name the host did not configure refuses the call before anything
 *     reaches any network;
 *   - plain http is sent only to this machine or through a network that
 *     secures the hop to that host: refused on the internet and wherever
 *     `secures` says no, before any byte leaves, its answer waited on
 *     when the network has to look;
 *   - a network's refusal reaches the caller in its own words, from a
 *     request or from the token or role session the request needed;
 *   - a host that signs requests itself hears which network the call's
 *     connection names;
 *   - the requests a plugin makes without a credential (signed URLs,
 *     uploads to a grant) go through the call's network too;
 *   - this process's own network dials a TCP stream, and gives up on an
 *     aborted one before it opens;
 *   - `networkOf(ctx)` is the call's network, or this process's own
 *     outside a dispatched call, and `networkFetch(ctx)` is its fetch.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { after, afterEach, describe, it } from "node:test";
import { googleDownload } from "../../../codemode-plugins/_shared/googleAuth.js";
import {
  microsoftDownload,
  outlookUpload,
} from "../../../codemode-plugins/_shared/microsoftAuth.js";
import { putThroughGrant } from "../../../codemode-plugins/_shared/shiftUpload.js";
import tailscale from "../../../codemode-plugins/tailscale/src/index.js";
import type { CredentialBrokerCall } from "../credentials/transport.js";
import {
  awsCredential,
  awsJson,
  awsTarget,
  credentialJson,
  staticCredential,
} from "../index.js";
import {
  internet,
  type Network,
  NetworkRefused,
  networkFetch,
  networkOf,
} from "../network/network.js";
import type { PluginFunction } from "../plugin/api.js";
import type { ConnectionConfig } from "../plugin/types.js";
import { Codemode } from "../sdk.js";
import { stubFetch } from "./helpers/plugin.js";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const credential = staticCredential({
  id: "probe",
  auth: { kind: "bearer" },
  local: { secret: "token" },
  targets: (config) => ({
    api: {
      baseUrl: `${String(config.baseUrl)}api/`,
      methods: ["GET"],
    },
  }),
});

/** A plugin with one signed request and one look at its network. */
const probe: PluginFunction = (rl) => {
  rl.setName("probe");
  rl.setCredential(credential);
  rl.registerAction("get", {
    async execute(_input, ctx) {
      return credentialJson(ctx, credential, "probe", {
        target: "api",
        path: "items",
      });
    },
  });
  rl.registerAction("raw", {
    async execute(_input, ctx) {
      const res = await ctx.network?.fetch("https://example.test/raw");
      return res?.json();
    },
  });
};

/** A network that answers every request itself and records it. */
function recordingNetwork(secures?: (url: URL) => boolean) {
  const urls: string[] = [];
  const network: Network = {
    fetch: Object.assign(
      async (...[input]: Parameters<typeof fetch>) => {
        urls.push(input instanceof Request ? input.url : input.toString());
        return Response.json({ via: "network" });
      },
      { preconnect: () => {} },
    ),
    async dial() {
      throw new Error("not dialed in these tests");
    },
    ...(secures ? { secures } : {}),
  };
  return { network, urls };
}

function connection(baseUrl: string, network?: string): ConnectionConfig {
  return {
    name: "probe",
    plugin: "probe",
    config: { baseUrl, token: "t" },
    ...(network ? { network } : {}),
  };
}

/** Start `server` on a free loopback port, and answer the port. */
async function listening(server: Server): Promise<number> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return (server.address() as { port: number }).port;
}

/** Everything a stream sends until it ends, as text. */
function readAll(stream: Duplex): Promise<string> {
  return new Promise((r) => {
    let all = "";
    stream.on("data", (d) => (all += d));
    stream.on("end", () => r(all));
  });
}

/** Stub this process's fetch to answer `{ via: "global" }`, and record each URL it is sent. */
function recordGlobalFetch(): string[] {
  const urls: string[] = [];
  stubFetch(async (input) => {
    urls.push(input instanceof Request ? input.url : input.toString());
    return Response.json({ via: "global" });
  });
  return urls;
}

describe("the network a connection names", () => {
  it("is the internet when it names none: this process's own fetch", async () => {
    const global = recordGlobalFetch();
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://api.test/")],
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.equal(out.error, undefined);
      assert.deepEqual(out.result, { via: "global" });
      assert.deepEqual(global, ["https://api.test/api/items"]);
    } finally {
      rl.dispose();
    }
  });

  it("is the host's internet network when the host configures one", async () => {
    const global = recordGlobalFetch();
    const internet = recordingNetwork();
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://api.test/")],
      networks: { internet: internet.network },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.deepEqual(out.result, { via: "network" });
      assert.deepEqual(internet.urls, ["https://api.test/api/items"]);
      assert.deepEqual(global, []);
    } finally {
      rl.dispose();
    }
  });

  it("carries signed and raw requests alike, never the global fetch", async () => {
    const global = recordGlobalFetch();
    const acme = recordingNetwork();
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://grafana.acme/", "acme")],
      networks: { acme: acme.network },
    });
    try {
      assert.deepEqual((await rl.execute("return await probe.get()")).result, {
        via: "network",
      });
      assert.deepEqual((await rl.execute("return await probe.raw()")).result, {
        via: "network",
      });
      assert.deepEqual(acme.urls, [
        "https://grafana.acme/api/items",
        "https://example.test/raw",
      ]);
      assert.deepEqual(global, []);
    } finally {
      rl.dispose();
    }
  });

  it("is the internet when it names none, even where the host configures other networks", async () => {
    const global = recordGlobalFetch();
    const ops = recordingNetwork();
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://api.test/")],
      networks: { ops: ops.network },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.deepEqual(out.result, { via: "global" });
      assert.deepEqual(global, ["https://api.test/api/items"]);
      assert.deepEqual(ops.urls, []);
    } finally {
      rl.dispose();
    }
  });

  it("is this process's own when it names internet and the host configured only others", async () => {
    const global = recordGlobalFetch();
    const ops = recordingNetwork();
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://api.test/", "internet")],
      networks: { ops: ops.network },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.deepEqual(out.result, { via: "global" });
      assert.deepEqual(global, ["https://api.test/api/items"]);
      assert.deepEqual(ops.urls, []);
    } finally {
      rl.dispose();
    }
  });

  it("is never a name the networks object inherits, such as constructor", async () => {
    const global = recordGlobalFetch();
    const ops = recordingNetwork();
    for (const inherited of ["constructor", "toString", "__proto__"]) {
      const rl = Codemode.create({
        plugins: [probe],
        connections: [connection("https://grafana.acme/", inherited)],
        networks: { ops: ops.network },
      });
      try {
        const out = await rl.execute("return await probe.get()");
        assert.match(
          out.error ?? "",
          new RegExp(
            `goes through network "${inherited}", which this host has not configured`,
          ),
          inherited,
        );
      } finally {
        rl.dispose();
      }
    }
    assert.deepEqual(global, []);
    assert.deepEqual(ops.urls, []);
  });

  it("refuses a name the host did not configure, reaching nothing", async () => {
    const global = recordGlobalFetch();
    const other = recordingNetwork();
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://grafana.acme/", "acme")],
      networks: { other: other.network },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.match(
        out.error ?? "",
        /goes through network "acme", which this host has not configured/,
      );
      assert.deepEqual(global, []);
      assert.deepEqual(other.urls, []);
    } finally {
      rl.dispose();
    }
  });
});

describe("plain http", () => {
  it("is refused on the internet before anything is sent", async () => {
    const global = recordGlobalFetch();
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("http://grafana.lan:3000/")],
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.match(
        out.error ?? "",
        /Plain http is sent only to this machine or through a network/,
      );
      assert.deepEqual(global, []);
    } finally {
      rl.dispose();
    }
  });

  it("is sent to this machine, by address or by name, where it never leaves it", async () => {
    const global = recordGlobalFetch();
    const bases = [
      "http://127.0.0.1:8931/",
      "http://localhost:8931/",
      "http://[::1]:8931/",
    ];
    for (const base of bases) {
      const rl = Codemode.create({
        plugins: [probe],
        connections: [connection(base)],
      });
      try {
        const out = await rl.execute("return await probe.get()");
        assert.equal(out.error, undefined, base);
      } finally {
        rl.dispose();
      }
    }
    assert.deepEqual(
      global,
      bases.map((base) => `${base}api/items`),
    );
  });

  it("goes through a network that secures the hop to that host", async () => {
    const tailnet = recordingNetwork(
      (url) => url.hostname === "grafana.tailnet.ts.net",
    );
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("http://grafana.tailnet.ts.net:3000/", "ops")],
      networks: { ops: tailnet.network },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.equal(out.error, undefined);
      assert.deepEqual(tailnet.urls, [
        "http://grafana.tailnet.ts.net:3000/api/items",
      ]);
    } finally {
      rl.dispose();
    }
  });

  it("is refused on that network for a host it does not secure", async () => {
    const tailnet = recordingNetwork(
      (url) => url.hostname === "grafana.tailnet.ts.net",
    );
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("http://elsewhere.example:3000/", "ops")],
      networks: { ops: tailnet.network },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.match(
        out.error ?? "",
        /Plain http is sent only to this machine or through a network/,
      );
      assert.deepEqual(tailnet.urls, []);
    } finally {
      rl.dispose();
    }
  });
});

describe("a network that secures some hosts", () => {
  it("is asked as itself, so a network whose secures is a method of its own works", async () => {
    class Tailnet implements Network {
      readonly urls: string[] = [];
      readonly devices = new Set(["grafana.tailnet.ts.net"]);
      fetch = Object.assign(
        async (...[input]: Parameters<typeof fetch>) => {
          this.urls.push(input.toString());
          return Response.json({ via: "tailnet" });
        },
        { preconnect: () => {} },
      );
      async dial(): Promise<never> {
        throw new Error("not dialed in these tests");
      }
      secures(url: URL): boolean {
        return this.devices.has(url.hostname);
      }
    }
    const tailnet = new Tailnet();
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("http://grafana.tailnet.ts.net:3000/", "ops")],
      networks: { ops: tailnet },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.equal(out.error, undefined);
      assert.deepEqual(tailnet.urls, [
        "http://grafana.tailnet.ts.net:3000/api/items",
      ]);
    } finally {
      rl.dispose();
    }
  });

  it("is waited on when it answers once it has looked", async () => {
    const looked: string[] = [];
    const tailnet = recordingNetwork();
    tailnet.network.secures = async (url) => {
      await new Promise((r) => setTimeout(r, 5));
      looked.push(url.hostname);
      return url.hostname === "grafana";
    };
    for (const [base, sent] of [
      ["http://grafana:3000/", true],
      ["http://example.com/", false],
    ] as const) {
      const rl = Codemode.create({
        plugins: [probe],
        connections: [connection(base, "ops")],
        networks: { ops: tailnet.network },
      });
      try {
        const out = await rl.execute("return await probe.get()");
        if (sent) assert.equal(out.error, undefined, base);
        else
          assert.match(
            out.error ?? "",
            /Plain http is sent only to this machine or through a network/,
            base,
          );
      } finally {
        rl.dispose();
      }
    }
    assert.deepEqual(looked, ["grafana", "example.com"]);
    assert.deepEqual(tailnet.urls, ["http://grafana:3000/api/items"]);
  });

  it("is held to its word: only true secures a host, not a value that merely reads as yes", async () => {
    for (const answer of [1, "true", {}, "yes"]) {
      const tailnet = recordingNetwork();
      tailnet.network.secures = (() => answer) as unknown as Network["secures"];
      const rl = Codemode.create({
        plugins: [probe],
        connections: [connection("http://grafana:3000/", "ops")],
        networks: { ops: tailnet.network },
      });
      try {
        const out = await rl.execute("return await probe.get()");
        assert.match(
          out.error ?? "",
          /Plain http is sent only to this machine or through a network/,
          JSON.stringify(answer),
        );
        assert.deepEqual(tailnet.urls, [], JSON.stringify(answer));
      } finally {
        rl.dispose();
      }
    }
  });

  it("sends plain http to this machine whatever it says", async () => {
    const tailnet = recordingNetwork(() => false);
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("http://localhost:8931/", "ops")],
      networks: { ops: tailnet.network },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.equal(out.error, undefined);
      assert.deepEqual(tailnet.urls, ["http://localhost:8931/api/items"]);
    } finally {
      rl.dispose();
    }
  });
});

describe("a network's refusal", () => {
  it("reaches the caller in the network's own words, not as an unknown outcome", async () => {
    const refusing: Network = {
      fetch: Object.assign(
        async () => {
          throw new NetworkRefused(
            "Tailscale (tag:vex-ops): grafana is not a device on this tailnet",
          );
        },
        { preconnect: () => {} },
      ),
      async dial() {
        throw new NetworkRefused("not dialed");
      },
      secures: () => true,
    };
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("http://grafana.tailnet.ts.net:3000/", "ops")],
      networks: { ops: refusing },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.match(out.error ?? "", /grafana is not a device on this tailnet/);
      assert.doesNotMatch(out.error ?? "", /remote outcome may be unknown/);
    } finally {
      rl.dispose();
    }
  });

  it("reaches the caller from the request for a token or a role session, which nothing was sent for either", async () => {
    const asked: string[] = [];
    const refusing: Network = {
      fetch: Object.assign(
        async (...[input]: Parameters<typeof fetch>) => {
          asked.push(new URL(input.toString()).host);
          throw new NetworkRefused(
            "Tailscale (tag:vex-ops): the exit node is offline",
          );
        },
        { preconnect: () => {} },
      ),
      async dial() {
        throw new NetworkRefused("not dialed");
      },
    };
    const aws = awsCredential({
      id: "fleet",
      targets: () => ({ ssm: awsTarget("ssm", "eu-west-1") }),
    });
    const fleet: PluginFunction = (rl) => {
      rl.setName("fleet");
      rl.setCredential(aws);
      rl.registerAction("describe", {
        execute: (_input, ctx) =>
          awsJson(ctx, aws, "fleet", {
            target: "ssm",
            operation: "AmazonSSM.DescribeInstanceInformation",
            version: "1.1",
          }),
      });
    };
    const rl = Codemode.create({
      plugins: [tailscale, fleet],
      connections: [
        {
          name: "tailscale",
          plugin: "tailscale",
          network: "ops",
          config: { clientId: "k", clientSecret: "tskey-client-s" },
        },
        {
          name: "fleet",
          plugin: "fleet",
          network: "ops",
          config: {
            accessKeyId: "AKIAEXAMPLE",
            secretAccessKey: "s",
            roleArn: "arn:aws:iam::123456789012:role/fleet-readonly",
            region: "eu-west-1",
          },
        },
      ],
      networks: { ops: refusing },
    });
    try {
      for (const code of [
        "return await tailscale.device.list()",
        "return await fleet.describe()",
      ]) {
        const out = await rl.execute(code);
        assert.match(out.error ?? "", /the exit node is offline/, code);
        assert.doesNotMatch(
          out.error ?? "",
          /outcome may be unknown|Credential storage failed|Invalid authentication definition/,
          code,
        );
      }
      // The token's and the role session's requests, and nothing past them.
      assert.deepEqual(asked, [
        "api.tailscale.com",
        "sts.eu-west-1.amazonaws.com",
      ]);
    } finally {
      rl.dispose();
    }
  });

  it("is known by its name, so a driver built against another copy of codemode is heard too", async () => {
    const refusal = Object.assign(
      new Error("Tailscale (tag:vex-ops): the exit node is offline"),
      { name: "NetworkRefused" },
    );
    const refusing: Network = {
      fetch: Object.assign(
        async () => {
          throw refusal;
        },
        { preconnect: () => {} },
      ),
      async dial() {
        throw refusal;
      },
      secures: () => true,
    };
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://grafana.acme/", "ops")],
      networks: { ops: refusing },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.match(out.error ?? "", /the exit node is offline/);
      assert.doesNotMatch(out.error ?? "", /remote outcome may be unknown/);
    } finally {
      rl.dispose();
    }
  });
});

describe("requests without a credential", () => {
  const dir = mkdtempSync(join(tmpdir(), "codemode-networks-"));
  const file = join(dir, "clip.mp3");
  writeFileSync(file, "ID3");
  const helpers: Array<
    [string, (ctx: { network: Network }) => Promise<unknown>]
  > = [
    [
      "an upload to a signed grant",
      (ctx) =>
        putThroughGrant(
          ctx,
          {
            method: "PUT",
            url: "https://uploads.example/signed",
            headers: {},
            expiresAt: "2026-09-22T13:00:00.000Z",
          },
          file,
          "audio/mpeg",
        ),
    ],
    [
      "a Google-signed download",
      (ctx) => googleDownload(ctx, "https://lh3.googleusercontent.com/t"),
    ],
    [
      "a Graph-signed download",
      (ctx) =>
        microsoftDownload(
          ctx,
          "microsoftFiles",
          "https://tenant.sharepoint.com/download",
          { maxBytes: 1024, oversize: "too large" },
        ),
    ],
    [
      "an Outlook upload session",
      (ctx) =>
        outlookUpload(ctx, "https://outlook.office.com/upload", {
          method: "DELETE",
        }),
    ],
  ];

  for (const [what, send] of helpers)
    it(`${what} goes through the call's network, never this process's fetch`, async () => {
      const global = recordGlobalFetch();
      const ops = recordingNetwork();
      await send({ network: ops.network });
      assert.equal(ops.urls.length, 1, what);
      assert.deepEqual(global, []);
    });

  after(() => rmSync(dir, { recursive: true, force: true }));
});

describe("this process's own network", () => {
  it("dials a TCP stream to the host and port", async () => {
    const server = createServer((socket) => socket.end("hello"));
    const port = await listening(server);
    try {
      const stream = await internet().dial("127.0.0.1", port);
      assert.equal(await readAll(stream), "hello");
    } finally {
      server.close();
    }
  });

  it("gives up on a dial whose signal is already aborted, with its reason, before connecting", async () => {
    let connected = 0;
    const server = createServer((socket) => {
      connected++;
      socket.end();
    });
    const port = await listening(server);
    try {
      const reason = new Error("the run ended");
      await assert.rejects(
        internet().dial("127.0.0.1", port, {
          signal: AbortSignal.abort(reason),
        }),
        (error) => error === reason,
      );
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(connected, 0);
    } finally {
      server.close();
    }
  });

  it("is what networkOf answers outside a dispatched call, and the call's own network inside one", async () => {
    const ops = recordingNetwork();
    assert.equal(networkOf({ network: ops.network }), ops.network);
    assert.equal(networkFetch({ network: ops.network }), ops.network.fetch);
    const global = recordGlobalFetch();
    const res = await networkFetch({})("https://api.test/own");
    assert.deepEqual(await res.json(), { via: "global" });
    assert.deepEqual(global, ["https://api.test/own"]);
    const server = createServer((socket) => socket.end("own"));
    const port = await listening(server);
    try {
      const stream = await networkOf({}).dial("127.0.0.1", port);
      assert.equal(await readAll(stream), "own");
    } finally {
      server.close();
    }
  });

  it("rejects a dial the host refuses, with the system's error", async () => {
    const server = createServer();
    const port = await listening(server);
    await new Promise<void>((r) => server.close(() => r()));
    await assert.rejects(internet().dial("127.0.0.1", port), {
      code: "ECONNREFUSED",
    });
  });
});

describe("a host that signs requests itself", () => {
  it("hears the network the call's connection names", async () => {
    const calls: CredentialBrokerCall[] = [];
    const acme = recordingNetwork();
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://grafana.acme/", "acme")],
      networks: { acme: acme.network },
      credentialBroker: (call) => {
        calls.push(call);
        return {
          request: async () => Response.json({ via: "broker" }),
          probe: async () => ({ outcome: "accepted", status: 200 }),
        };
      },
    });
    try {
      await rl.execute("return await probe.get()");
      assert.equal(calls.length, 1);
      assert.equal(calls[0].network, "acme");
    } finally {
      rl.dispose();
    }
  });

  it("hears no network for a connection that names none", async () => {
    const calls: CredentialBrokerCall[] = [];
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://grafana.acme/")],
      credentialBroker: (call) => {
        calls.push(call);
        return {
          request: async () => Response.json({ via: "broker" }),
          probe: async () => ({ outcome: "accepted", status: 200 }),
        };
      },
    });
    try {
      await rl.execute("return await probe.get()");
      assert.equal(calls.length, 1);
      assert.equal(Object.hasOwn(calls[0], "network"), false);
    } finally {
      rl.dispose();
    }
  });

  it("is never asked to sign for a connection whose network the host has not configured", async () => {
    const calls: CredentialBrokerCall[] = [];
    const rl = Codemode.create({
      plugins: [probe],
      connections: [connection("https://grafana.acme/", "acme")],
      credentialBroker: (call) => {
        calls.push(call);
        return {
          request: async () => Response.json({ via: "broker" }),
          probe: async () => ({ outcome: "accepted", status: 200 }),
        };
      },
    });
    try {
      const out = await rl.execute("return await probe.get()");
      assert.match(out.error ?? "", /has not configured/);
      assert.equal(calls.length, 0);
    } finally {
      rl.dispose();
    }
  });
});
