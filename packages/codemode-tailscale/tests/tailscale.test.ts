/**
 * The Tailscale network, without a tailnet: a fake LocalAPI on a Unix
 * socket answers `status` and upgrades `dial` into a connection to a
 * local server, the way tailscaled hands over a stream.
 *
 * Pinned here:
 *   - a dial is an upgrade to `ts-dial` naming the host and port, and the
 *     socket it answers on carries the stream;
 *   - fetch over dialed streams sends the request, names the URL's host in
 *     `Host`, returns status, headers and body, and follows no redirect;
 *   - only tailnet devices are reached: a name is looked up among the
 *     tailnet's devices, and anything else is refused before any dial;
 *   - a node starts only in a folder no other user may enter;
 *   - with an exit node, plain http is allowed to tailnet devices only:
 *     the rest crosses the internet past the exit node.
 */

import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { connect, createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fetchOver } from "../src/fetch.js";
import {
  assertPrivateDir,
  deviceAddress,
  exitNodeArgs,
  exitNodeNotSeenYet,
  exitNodeUnready,
  isTailnetAddress,
  isTailnetHost,
  tailscale,
  upArgs,
} from "../src/index.js";
import { dial, LocalApiError, status } from "../src/localapi.js";

const STATUS = {
  BackendState: "Running",
  CurrentTailnet: { MagicDNSSuffix: "tail1234.ts.net" },
  Self: {
    DNSName: "vex-orders.tail1234.ts.net.",
    TailscaleIPs: ["100.101.1.1", "fd7a:115c:a1e0::1"],
  },
  Peer: {
    k1: {
      DNSName: "orders-db.tail1234.ts.net.",
      TailscaleIPs: ["100.101.2.2", "fd7a:115c:a1e0::2"],
      Online: true,
    },
    k2: {
      DNSName: "ops-grafana.tail1234.ts.net.",
      TailscaleIPs: ["100.101.3.3"],
      Online: true,
    },
  },
};

let dir: string;
let socketPath: string;
let localApi: Server;
let target: Server;
let targetPort: number;
const dials: Array<{ host: string; port: string }> = [];
const seenHosts: string[] = [];

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "ts-"));
  socketPath = join(dir, "s.sock");

  // The "device": an HTTP server that reports what it was asked.
  target = createHttpServer((req, res) => {
    seenHosts.push(String(req.headers.host));
    if (req.url === "/moved") {
      res.writeHead(302, { location: "https://evil.example/" });
      res.end();
      return;
    }
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ method: req.method, url: req.url, body }));
    });
  });
  await new Promise<void>((r) => target.listen(0, "127.0.0.1", r));
  targetPort = (target.address() as { port: number }).port;

  // The fake tailscaled: status, and dial upgraded into the device above.
  localApi = createHttpServer((req, res) => {
    if (req.url === "/localapi/v0/status") {
      // As tailscaled answers: chunked, with no Content-Length.
      res.setHeader("content-type", "application/json");
      const body = JSON.stringify(STATUS);
      const half = Math.floor(body.length / 2);
      res.write(body.slice(0, half));
      setTimeout(() => res.end(body.slice(half)), 5);
      return;
    }
    res.statusCode = 404;
    res.end("no such endpoint");
  });
  localApi.on("upgrade", (req, socket) => {
    const host = String(req.headers["dial-host"]);
    const port = String(req.headers["dial-port"]);
    dials.push({ host, port });
    if (req.headers.upgrade !== "ts-dial" || host === "100.99.99.99") {
      socket.end(
        "HTTP/1.1 502 Bad Gateway\r\nContent-Length: 15\r\n\r\nno route to it\n",
      );
      return;
    }
    const upstream = connect(targetPort, "127.0.0.1", () => {
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: ts-dial\r\nConnection: upgrade\r\n\r\n",
      );
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
  });
  await new Promise<void>((r) => localApi.listen(socketPath, r));
});

after(() => {
  localApi.close();
  target.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the LocalAPI", () => {
  it("answers the node's status, which tailscaled sends chunked", async () => {
    const s = await status(socketPath);
    assert.equal(s.BackendState, "Running");
  });

  it("dials by upgrading to ts-dial, and the socket carries the stream", async () => {
    const stream = await dial(socketPath, "100.101.2.2", 5432);
    assert.deepEqual(dials.at(-1), { host: "100.101.2.2", port: "5432" });
    stream.write(
      "GET /direct HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n",
    );
    const text = await new Promise<string>((r) => {
      let all = "";
      stream.on("data", (d) => (all += d));
      stream.on("end", () => r(all));
    });
    assert.match(text, /"url":"\/direct"/);
  });

  it("reports a refused dial with the node's words", async () => {
    await assert.rejects(
      dial(socketPath, "100.99.99.99", 1),
      (e) =>
        e instanceof LocalApiError &&
        e.status === 502 &&
        /no route/.test(e.message),
    );
  });
});

describe("fetch over dialed streams", () => {
  const fetch = fetchOver(
    (host, port, signal) => dial(socketPath, host, port, signal),
    async (host) =>
      deviceAddress(STATUS, host) ??
      Promise.reject(new Error(`${host} is not a device`)),
  );

  it("sends method, path, body and the URL's own host", async () => {
    const res = await fetch(
      "http://ops-grafana.tail1234.ts.net:3000/api/search?q=1",
      {
        method: "POST",
        body: Buffer.from("hello"),
        headers: { "x-test": "1" },
      },
    );
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      method: "POST",
      url: "/api/search?q=1",
      body: "hello",
    });
    assert.equal(seenHosts.at(-1), "ops-grafana.tail1234.ts.net:3000");
    assert.deepEqual(dials.at(-1), { host: "100.101.3.3", port: "3000" });
  });

  it("answers a redirect as it is when asked, and fails it otherwise", async () => {
    const manual = await fetch("http://ops-grafana:3000/moved", {
      redirect: "manual",
    });
    assert.equal(manual.status, 302);
    await assert.rejects(
      fetch("http://ops-grafana:3000/moved"),
      /redirect, which is not followed/,
    );
  });

  it("refuses a host that is not a device before dialing", async () => {
    const before = dials.length;
    await assert.rejects(fetch("http://example.com/"), /not a device/);
    assert.equal(dials.length, before);
  });
});

describe("which hosts are the tailnet's", () => {
  it("knows Tailscale's address ranges", () => {
    for (const yes of ["100.64.0.1", "100.127.255.254", "fd7a:115c:a1e0::5"])
      assert.ok(isTailnetAddress(yes), yes);
    for (const no of [
      "100.63.255.255",
      "100.128.0.1",
      "10.0.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "fd00::1",
      "example.com",
    ])
      assert.ok(!isTailnetAddress(no), no);
  });

  it("finds a device by MagicDNS name, short name or address, and nothing else", () => {
    assert.equal(
      deviceAddress(STATUS, "orders-db.tail1234.ts.net"),
      "100.101.2.2",
    );
    assert.equal(
      deviceAddress(STATUS, "orders-db.tail1234.ts.net."),
      "100.101.2.2",
    );
    assert.equal(deviceAddress(STATUS, "ORDERS-DB"), "100.101.2.2");
    assert.equal(deviceAddress(STATUS, "100.101.3.3"), "100.101.3.3");
    assert.equal(deviceAddress(STATUS, "10.0.0.5"), undefined);
    assert.equal(deviceAddress(STATUS, "orders-db.evil.example"), undefined);
    assert.equal(deviceAddress(STATUS, "metadata.google.internal"), undefined);
  });
});

describe("the node's folder", () => {
  it("is created private when missing", () => {
    const fresh = join(dir, "fresh", "node");
    assertPrivateDir(fresh);
  });

  it("refuses a folder other users may enter", () => {
    const shared = join(dir, "shared");
    assertPrivateDir(shared);
    chmodSync(shared, 0o755);
    assert.throws(
      () => assertPrivateDir(shared),
      /other users on this machine could enter it/,
    );
  });
});

describe("signing in", () => {
  it("accepts no connection from the tailnet, takes the key from a file and names its tags", () => {
    const args = upArgs("/n/s.sock", "/n/authkey", {
      authKey: "tskey-client-abc-secret",
      tags: ["tag:vex-orders"],
      hostname: "vex-orders",
    });
    assert.ok(args.includes("--shields-up"));
    assert.ok(args.includes("--auth-key=file:/n/authkey"));
    assert.ok(args.includes("--advertise-tags=tag:vex-orders"));
    assert.ok(!args.some((a) => a.includes("tskey-")));
    assert.ok(!args.some((a) => a.startsWith("--login-server")));
  });

  it("signs in to a self-hosted control server when the login names one", () => {
    const args = upArgs("/n/s.sock", "/n/authkey", {
      authKey: "hskey-auth-abc",
      tags: ["tag:vex-orders"],
      controlUrl: "https://headscale.example.com",
    });
    assert.ok(args.includes("--login-server=https://headscale.example.com"));
    // A pre-tagged auth key carries its tags; asking again is refused by Headscale.
    assert.ok(!args.some((a) => a.startsWith("--advertise-tags")));
  });
});

describe("an exit node", () => {
  const programs = { tailscaled: "/nonexistent", tailscale: "/nonexistent" };
  const base = { authKey: "tskey-auth-x", tags: ["tag:vex-agent"], programs };

  it("is chosen with tailscale set, once the node has joined", () => {
    assert.deepEqual(exitNodeArgs("/n/s.sock", "gils-phone"), [
      "--socket=/n/s.sock",
      "set",
      "--exit-node=gils-phone",
    ]);
  });

  it("knows a tailnet host by address, device name or MagicDNS suffix", () => {
    assert.ok(isTailnetHost(STATUS, "100.101.2.2"));
    assert.ok(isTailnetHost(STATUS, "[fd7a:115c:a1e0::2]"));
    assert.ok(isTailnetHost(STATUS, "orders-db"));
    assert.ok(isTailnetHost(STATUS, "new-device.tail1234.ts.net"));
    assert.ok(!isTailnetHost(STATUS, "example.com"));
    assert.ok(!isTailnetHost(STATUS, "tail1234.ts.net.evil.example"));
    assert.ok(!isTailnetHost(undefined, "orders-db"));
  });

  it("leaves plain http allowed to tailnet devices only", () => {
    const network = tailscale({
      ...base,
      dir: join(dir, "exit-a"),
      exitNode: "gils-phone",
    });
    assert.equal(network.secures?.(new URL("http://example.com/")), false);
    assert.equal(network.secures?.(new URL("http://100.101.2.2:3000/")), true);
  });

  it("without one, every host the network reaches is a device", () => {
    const network = tailscale({ ...base, dir: join(dir, "exit-b") });
    assert.equal(network.secures?.(new URL("http://orders-db:3000/")), true);
  });
});

describe("an exit node that goes away", () => {
  const live = {
    ...STATUS,
    ExitNodeStatus: { ID: "nPhone", Online: true },
    Peer: {
      ...STATUS.Peer,
      phone: {
        ID: "nPhone",
        DNSName: "phone.tail1234.ts.net.",
        TailscaleIPs: ["100.101.9.9"],
        Online: true,
        ExitNodeOption: true,
        ExitNode: true,
      },
    },
  };

  it("carries a call only while set, online and offering itself", () => {
    assert.equal(exitNodeUnready(live), undefined);
    assert.match(
      exitNodeUnready({ ...live, ExitNodeStatus: null }) ?? "",
      /no exit node/,
    );
    assert.match(
      exitNodeUnready({
        ...live,
        ExitNodeStatus: { ID: "nPhone", Online: false },
      }) ?? "",
      /offline/,
    );
    assert.match(
      exitNodeUnready({
        ...live,
        Peer: {
          ...live.Peer,
          phone: { ...live.Peer.phone, ExitNodeOption: false, ExitNode: false },
        },
      }) ?? "",
      /stopped running as one/,
    );
    assert.match(
      exitNodeUnready({ ...live, Peer: STATUS.Peer }) ?? "",
      /not on the tailnet/,
    );
  });
});

describe("choosing the exit node", () => {
  it("waits only while the node does not know the device yet", () => {
    assert.ok(
      exitNodeNotSeenYet(
        'invalid value "phone" for --exit-node; must be IP or peer hostname',
      ),
    );
    assert.ok(
      exitNodeNotSeenYet(
        "invalid value for --exit-node; must be IP or unique node name",
      ),
    );
    assert.ok(
      !exitNodeNotSeenYet('node "phone" is not advertising an exit node'),
    );
    assert.ok(!exitNodeNotSeenYet(""));
  });
});
