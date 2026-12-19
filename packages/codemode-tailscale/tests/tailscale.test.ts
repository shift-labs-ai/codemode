/**
 * The Tailscale network, without a tailnet: a fake LocalAPI on a Unix
 * socket answers `status` and upgrades `dial` into a connection to a
 * local server, the way tailscaled hands over a stream.
 *
 * Pinned here:
 *   - a dial is an upgrade to `ts-dial` naming the host and port, and the
 *     socket it answers on carries the stream, keeping what the device
 *     sends first until the caller reads it; a malformed chunk, a head
 *     past 64 KiB and a node that hangs up unanswered each fail the read,
 *     and a call's signal ends a dial or status read the node never answers;
 *   - every kind of body goes out as the bytes fetch itself would send,
 *     its Content-Length their count, with the Content-Type it carries
 *     (a form's boundary) unless the caller names one;
 *   - fetch over dialed streams sends the request, with a Request's headers
 *     or the call's own in their place, as fetch does, names the URL's host
 *     in `Host`, returns status, headers and body, and follows no redirect;
 *     it takes a body off the connection only as the caller reads it;
 *     an IPv6 device is dialed without its brackets, and no address is
 *     ever TLS's server name;
 *   - only tailnet devices are reached: a name is looked up among the
 *     tailnet's devices, and anything else is refused before any dial;
 *   - a node starts only in a folder no other user may enter, whose
 *     control socket path is short enough to bind;
 *   - signing in names the login's tags, or none with a self-hosted
 *     control server, whose pre-tagged key carries them;
 *   - with an exit node, plain http is allowed to tailnet devices only:
 *     the rest crosses the internet past the exit node, and a device's
 *     name is known from the running node, so the first call to one by
 *     name goes through, and a device that joined since the node last
 *     looked is reached as a device, whatever the exit node's state;
 *   - the node itself, run by stand-in programs: it starts on the first
 *     call and signs in with the key from a file, carries a signed plain-
 *     http request to a device, refuses a non-device before dialing,
 *     sends through an exit node only while it carries traffic, stops
 *     on a failed sign-in, on close and when idle, logging the device out;
 *   - `describe()` starts the node and says what device it joined as
 *     (name, addresses, tags) and whether its exit node can carry a call,
 *     or refuses with the reason it could not sign in;
 *   - a Tailscale program that cannot be run, and a node whose status
 *     cannot be read, refuse the call with the reason (`NetworkRefused`);
 *   - a start has one deadline: a `tailscale` run still going then is
 *     killed, a status the node never answers ends, and the call is
 *     refused; a call whose signal stops it stops waiting on the start
 *     at once;
 *   - calls that arrive together share one start; a call already stopped,
 *     or stopped while it waits on the node's status or a dial, ends at
 *     once with its signal's reason; closing a node that is not running
 *     does nothing; closing one that is starting ends what the start
 *     runs, refuses its calls, and starts nothing after; a logout the
 *     node never answers holds a close five seconds at most.
 */

import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { connect, createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { after, before, describe, it } from "node:test";
import {
  Codemode,
  credentialJson,
  type Network,
  NetworkRefused,
  staticCredential,
} from "@shiftlabs/codemode";
import { fetchOver } from "../src/fetch.js";
import {
  assertPrivateDir,
  deviceAddress,
  exitNodeArgs,
  exitNodeNotSeenYet,
  exitNodeUnready,
  isTailnetAddress,
  isTailnetHost,
  type TailscaleNetwork,
  type TailscalePrograms,
  tailscale,
  upArgs,
} from "../src/index.js";
import { LocalApiError, localDial, status } from "../src/localapi.js";
import { standInConfig, writeStandIns } from "./stand-in.js";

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

/** A tailnet whose node routes through the device `phone`, online and offering itself. */
const EXIT_LIVE = {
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

let dir: string;
let socketPath: string;
let localApi: Server;
let target: Server;
let targetPort: number;
const dials: Array<{ host: string; port: string }> = [];
const seenHosts: string[] = [];
const seenHeaders: Array<Record<string, unknown>> = [];

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "ts-"));
  socketPath = join(dir, "s.sock");

  // The "device": an HTTP server that reports what it was asked.
  target = createHttpServer((req, res) => {
    seenHosts.push(String(req.headers.host));
    seenHeaders.push(req.headers);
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
    const stream = await localDial(socketPath, "100.101.2.2", 5432);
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
      localDial(socketPath, "100.99.99.99", 1),
      (e) =>
        e instanceof LocalApiError &&
        e.status === 502 &&
        /no route/.test(e.message),
    );
  });

  /** A LocalAPI socket that answers every request with `answer`. */
  async function answering(
    name: string,
    answer: (socket: import("node:net").Socket) => void,
  ): Promise<{ path: string; close(): void }> {
    const path = join(dir, name);
    const server = createTcpServer((socket) =>
      socket.once("data", () => answer(socket)),
    );
    await new Promise<void>((r) => server.listen(path, r));
    return { path, close: () => server.close() };
  }

  it("keeps what a device sends first until the caller reads it, as a socket from net.connect does", async () => {
    // A device that speaks first (a database's greeting): with the answer's
    // head, and in a write of its own after it.
    for (const [name, greet] of [
      [
        "greets-with-head.sock",
        (socket: import("node:net").Socket) =>
          socket.end("HTTP/1.1 101 Switching Protocols\r\n\r\ngreeting"),
      ],
      [
        "greets-after.sock",
        (socket: import("node:net").Socket) => {
          socket.write("HTTP/1.1 101 Switching Protocols\r\n\r\n");
          setTimeout(() => socket.end("greeting"), 5);
        },
      ],
    ] as const) {
      const api = await answering(name, greet);
      try {
        const stream = await localDial(api.path, "100.101.2.2", 3306);
        // Read only once the greeting has long arrived.
        await new Promise((r) => setTimeout(r, 50));
        const text = await new Promise<string>((resolve) => {
          let all = "";
          stream.on("data", (d) => (all += d));
          stream.on("end", () => resolve(all));
        });
        assert.equal(text, "greeting", name);
      } finally {
        api.close();
      }
    }
  });

  it("fails a read, not the process, on a chunk that arrives malformed", async () => {
    const api = await answering("bad-chunk.sock", (socket) => {
      socket.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n");
      // After the head, so the chunk is read as it arrives.
      setTimeout(() => socket.write("zz\r\nnot a size\r\n"), 20);
    });
    try {
      await assert.rejects(status(api.path), /malformed chunk/);
    } finally {
      api.close();
    }
  });

  it("refuses a head past 64 KiB, and an answer the node never gives", async () => {
    const oversized = await answering("oversized.sock", (socket) =>
      socket.end(`HTTP/1.1 200 OK\r\nX-Fill: ${"a".repeat(65 * 1024)}`),
    );
    const silent = await answering("hung-up.sock", (socket) => socket.end());
    try {
      await assert.rejects(status(oversized.path), /oversized header/);
      await assert.rejects(
        status(silent.path),
        /closed the connection before answering/,
      );
    } finally {
      oversized.close();
      silent.close();
    }
  });

  it("stops waiting on a node that never answers once the call's signal stops it, a dial and a status read alike", async () => {
    const mute = await answering("mute.sock", () => {});
    try {
      for (const [what, ask] of [
        ["dial", (s: AbortSignal) => localDial(mute.path, "100.101.2.2", 1, s)],
        ["status", (s: AbortSignal) => status(mute.path, s)],
      ] as const) {
        const reason = new Error("the run stopped");
        const stop = new AbortController();
        const asked = ask(stop.signal);
        await new Promise((r) => setTimeout(r, 50));
        const stopped = Date.now();
        stop.abort(reason);
        await assert.rejects(asked, (error) => error === reason, what);
        assert.ok(Date.now() - stopped < 200, what);
      }
    } finally {
      mute.close();
    }
  });
});

describe("fetch over dialed streams", () => {
  /** Dials a device of STATUS by name or address, as the network does. */
  const toDevice: Network["dial"] = async (host, port, options) => {
    const address = deviceAddress(STATUS, host);
    if (!address) throw new Error(`${host} is not a device`);
    return localDial(socketPath, address, port, options?.signal);
  };
  const fetch = fetchOver(toDevice);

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

  it("sends every kind of body as the same bytes, text by its UTF-8 length", async () => {
    const text = "שלום 😀 e\u0301";
    // A view whose bytes start past the start of their buffer.
    const view = Buffer.from("xxabcxx").subarray(2, 5);
    const cases: Array<[BodyInit, string]> = [
      [text, text],
      [new URLSearchParams({ a: "1 2", b: "ü" }), "a=1+2&b=%C3%BC"],
      [new TextEncoder().encode("buffer").buffer, "buffer"],
      [view, "abc"],
      [new Blob(["blob"]), "blob"],
      [
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("stream"));
            controller.close();
          },
        }),
        "stream",
      ],
    ];
    for (const [body, sent] of cases) {
      const res = await fetch("http://ops-grafana:3000/echo", {
        method: "POST",
        body,
      });
      assert.equal((await res.json()).body, sent, sent);
      assert.equal(
        seenHeaders.at(-1)?.["content-length"],
        String(Buffer.byteLength(sent)),
        sent,
      );
    }
  });

  it("sends the Content-Type a body carries, as fetch does, unless the caller names one", async () => {
    const form = new FormData();
    form.set("file", new Blob(["bytes"], { type: "text/plain" }), "a.txt");
    // What the runtime's own fetch would send (Bun and Node differ on text).
    const ownType = (body: BodyInit) =>
      new Request("http://x/", { method: "POST", body }).headers.get(
        "content-type",
      ) ?? undefined;
    const cases: Array<[BodyInit, RegExp | undefined]> = [
      ["text", undefined],
      [new URLSearchParams({ a: "1" }), /^application\/x-www-form-urlencoded/],
      [new Blob(["{}"], { type: "application/json" }), /^application\/json/],
      [new Blob(["untyped"]), undefined],
      [Buffer.from("bytes"), undefined],
    ];
    for (const [body, shape] of cases) {
      const type = ownType(body);
      if (shape) assert.match(type ?? "", shape);
      const res = await fetch("http://ops-grafana:3000/echo", {
        method: "POST",
        body,
      });
      await res.text();
      assert.equal(seenHeaders.at(-1)?.["content-type"], type, String(type));
    }
    // A form's boundary is in its Content-Type, which the server needs to read it.
    const res = await fetch("http://ops-grafana:3000/echo", {
      method: "POST",
      body: form,
    });
    const sent = (await res.json()).body as string;
    const boundary = /boundary=(.+)$/.exec(
      String(seenHeaders.at(-1)?.["content-type"]),
    )?.[1];
    assert.ok(boundary && sent.startsWith(`--${boundary}`), sent);
    // The caller's own Content-Type wins.
    const named = await fetch("http://ops-grafana:3000/echo", {
      method: "POST",
      body: "{}",
      headers: { "Content-Type": "application/json" },
    });
    await named.text();
    assert.equal(seenHeaders.at(-1)?.["content-type"], "application/json");
  });

  it("reaches a device by its IPv6 address: dialed bare, named in Host with its brackets", async () => {
    const res = await fetch("http://[fd7a:115c:a1e0::2]:3000/v6");
    assert.equal(res.status, 200);
    assert.deepEqual(dials.at(-1), { host: "fd7a:115c:a1e0::2", port: "3000" });
    assert.equal(seenHosts.at(-1), "[fd7a:115c:a1e0::2]:3000");
    await res.text();
  });

  it("a call cancelled during the TLS handshake ends it and closes the stream", async () => {
    // A peer that accepts the connection and never answers the handshake;
    // the call is cancelled once it is waiting on it.
    const controller = new AbortController();
    let closed!: () => void;
    const peerClosed = new Promise<void>((resolve) => (closed = resolve));
    const silent = createTcpServer((socket) => {
      socket.once("close", closed);
      socket.once("data", () => controller.abort(new Error("cancelled")));
    });
    await new Promise<void>((resolve) =>
      silent.listen(0, "127.0.0.1", resolve),
    );
    const at = (silent.address() as { port: number }).port;
    const stalled = fetchOver(async () => connect(at, "127.0.0.1"));
    try {
      await assert.rejects(
        stalled("https://orders-db.tail1234.ts.net/", {
          signal: controller.signal,
        }),
        /cancelled/,
      );
      await peerClosed;
    } finally {
      silent.close();
    }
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

  it("takes http and https only, refusing any other scheme before dialing", async () => {
    const before = dials.length;
    for (const url of [
      "ftp://ops-grafana/",
      "file:///etc/passwd",
      "ws://ops-grafana/",
    ])
      await assert.rejects(fetch(url), /takes http and https, not/, url);
    assert.equal(dials.length, before);
  });

  it("sends a Request's method, body and headers, or the call's own headers in their place, as fetch does", async () => {
    const res = await fetch(
      new Request("http://ops-grafana:3000/from-request", {
        method: "PUT",
        body: "payload",
        headers: { "x-from": "request", "x-kept": "yes" },
      }),
      { headers: { "x-from": "call" } },
    );
    assert.deepEqual(await res.json(), {
      method: "PUT",
      url: "/from-request",
      body: "payload",
    });
    assert.equal(seenHeaders.at(-1)?.["x-from"], "call");
    assert.equal(seenHeaders.at(-1)?.["x-kept"], undefined);
    const kept = await fetch(
      new Request("http://ops-grafana:3000/from-request", {
        headers: { "x-kept": "yes" },
      }),
    );
    await kept.text();
    assert.equal(seenHeaders.at(-1)?.["x-kept"], "yes");
  });

  it("answers a HEAD with no body", async () => {
    const res = await fetch("http://ops-grafana:3000/head", { method: "HEAD" });
    assert.equal(res.status, 200);
    assert.equal(res.body, null);
  });

  it("reads a body as the caller reads it, never taking all of it ahead", async () => {
    // A device that sends 32 MiB; what the dialed stream has taken off
    // the connection is its `bytesRead`.
    const size = 32 * 1024 * 1024;
    const device = createHttpServer((_req, res) =>
      res.end(Buffer.alloc(size, 120)),
    );
    await new Promise<void>((r) => device.listen(0, "127.0.0.1", r));
    const { port } = device.address() as { port: number };
    let dialed!: import("node:net").Socket;
    const direct = fetchOver(async () => {
      dialed = connect(port, "127.0.0.1");
      await new Promise((r) => dialed.once("connect", r));
      return dialed;
    });
    try {
      const res = await direct("http://ops-grafana/big");
      const reader = (res.body as ReadableStream<Uint8Array>).getReader();
      let read = (await reader.read()).value?.length ?? 0;
      await new Promise((r) => setTimeout(r, 200));
      assert.ok(
        dialed.bytesRead < size / 4,
        `${dialed.bytesRead} bytes taken after one read`,
      );
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        read += value.length;
      }
      assert.equal(read, size);
    } finally {
      device.close();
    }
  });

  it("hands the call's signal to the dial", async () => {
    const seen: Array<AbortSignal | undefined> = [];
    const spying = fetchOver((host, port, options) => {
      seen.push(options?.signal);
      return toDevice(host, port, options);
    });
    const controller = new AbortController();
    await (
      await spying("http://ops-grafana:3000/x", { signal: controller.signal })
    ).text();
    assert.deepEqual(seen, [controller.signal]);
  });

  it("puts no address in TLS's server name, which carries names only, an IPv6 one included", async () => {
    // A device that records the TLS ClientHello it is sent, its whole
    // record however it arrives (5-byte header, then its length), then
    // hangs up.
    const hellos: Buffer[] = [];
    const device = createTcpServer((socket) => {
      let hello = Buffer.alloc(0);
      socket.on("data", (chunk: Buffer) => {
        hello = Buffer.concat([hello, chunk]);
        if (hello.length < 5 || hello.length < 5 + hello.readUInt16BE(3))
          return;
        hellos.push(hello);
        socket.destroy();
      });
    });
    await new Promise<void>((r) => device.listen(0, "127.0.0.1", r));
    const { port } = device.address() as { port: number };
    const tls = fetchOver(async () => {
      const stream = connect(port, "127.0.0.1");
      await new Promise((r) => stream.once("connect", r));
      return stream;
    });
    try {
      for (const url of [
        "https://[fd7a:115c:a1e0::2]/",
        "https://ops-grafana.tail1234.ts.net/",
      ])
        await assert.rejects(tls(url), url);
      const [v6, named] = hellos.map((hello) => hello.toString("latin1"));
      assert.ok(!v6.includes("fd7a"), "an IPv6 address sent as a server name");
      assert.ok(named.includes("ops-grafana.tail1234.ts.net"));
    } finally {
      device.close();
    }
  });

  it("closes the dialed stream when the TLS handshake fails", async () => {
    // A device that answers plain text where TLS is expected.
    const plain = createTcpServer((socket) => socket.end("not tls\r\n"));
    await new Promise<void>((r) => plain.listen(0, "127.0.0.1", r));
    const { port } = plain.address() as { port: number };
    const opened: Duplex[] = [];
    const tls = fetchOver(async () => {
      const stream = connect(port, "127.0.0.1");
      await new Promise((r) => stream.once("connect", r));
      opened.push(stream);
      return stream;
    });
    try {
      await assert.rejects(tls("https://100.101.3.3/"));
      assert.equal(opened.length, 1);
      assert.equal(opened[0].destroyed, true);
    } finally {
      plain.close();
    }
  });
});

describe("which hosts are the tailnet's", () => {
  it("knows Tailscale's address ranges", () => {
    for (const yes of [
      "100.64.0.0",
      "100.64.0.1",
      "100.127.255.254",
      "100.127.255.255",
      "fd7a:115c:a1e0::5",
      "fd7a:115c:a1e0:ffff:ffff:ffff:ffff:ffff",
    ])
      assert.ok(isTailnetAddress(yes), yes);
    for (const no of [
      "100.63.255.255",
      "100.128.0.0",
      "100.128.0.1",
      "fd7a:115c:a1e1::",
      "fd7a:115c:a1df:ffff::1",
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

  it("answers a device's IPv4 address first, and its IPv6 one when it has no other", () => {
    const status = {
      ...STATUS,
      Peer: {
        v6: {
          DNSName: "v6-only.tail1234.ts.net.",
          TailscaleIPs: ["fd7a:115c:a1e0::9"],
        },
        both: {
          DNSName: "both.tail1234.ts.net.",
          TailscaleIPs: ["fd7a:115c:a1e0::8", "100.101.8.8"],
        },
      },
    };
    assert.equal(deviceAddress(status, "v6-only"), "fd7a:115c:a1e0::9");
    assert.equal(deviceAddress(status, "both"), "100.101.8.8");
  });

  it("reads the MagicDNS suffix from the node itself on a tailscaled that reports no current tailnet", () => {
    const older = {
      Peer: STATUS.Peer,
      MagicDNSSuffix: "tail1234.ts.net",
    };
    assert.equal(deviceAddress(older, "orders-db"), "100.101.2.2");
    assert.ok(isTailnetHost(older, "new-device.tail1234.ts.net"));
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
    for (const mode of [0o755, 0o750, 0o710, 0o701]) {
      chmodSync(shared, mode);
      assert.throws(
        () => assertPrivateDir(shared),
        /other users on this machine could enter it/,
        mode.toString(8),
      );
    }
    chmodSync(shared, 0o700);
    assertPrivateDir(shared);
  });

  it("refuses a path that is a file", () => {
    const file = join(dir, "a-file");
    writeFileSync(file, "");
    assert.throws(() => assertPrivateDir(file), /is not a folder/);
  });

  it("holds its control socket at a path short enough to bind: 100 characters, not 101", () => {
    const programs = { tailscaled: "/nonexistent", tailscale: "/nonexistent" };
    const base = { authKey: "tskey-auth-x", tags: ["tag:a"], programs };
    const at = (length: number) => {
      // `<folder>/tailscaled.sock`, the folder padded to make the length.
      const folder = join(dir, "p".repeat(length - dir.length - 17));
      mkdirSync(folder, { recursive: true });
      return join(folder, "tailscaled.sock").length === length
        ? folder
        : assert.fail("padding");
    };
    tailscale({ ...base, dir: at(100) });
    assert.throws(
      () => tailscale({ ...base, dir: at(101) }),
      /too long for a Unix socket/,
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

  it("secures a Tailscale address without starting a node", async () => {
    const network = tailscale({
      ...base,
      dir: join(dir, "exit-a"),
      exitNode: "gils-phone",
    });
    assert.equal(
      await network.secures?.(new URL("http://[fd7a:115c:a1e0::2]:3000/")),
      true,
    );
    assert.equal(
      await network.secures?.(new URL("http://100.101.2.2:3000/")),
      true,
    );
    assert.equal(network.running, false);
  });

  it("without one, every host the network reaches is a device", async () => {
    const network = tailscale({ ...base, dir: join(dir, "exit-b") });
    assert.equal(
      await network.secures?.(new URL("http://orders-db:3000/")),
      true,
    );
    assert.equal(network.running, false);
  });
});

describe("an exit node that goes away", () => {
  it("carries a call only while set, online and offering itself", () => {
    assert.equal(exitNodeUnready(EXIT_LIVE), undefined);
    assert.match(
      exitNodeUnready({ ...EXIT_LIVE, ExitNodeStatus: null }) ?? "",
      /no exit node/,
    );
    assert.match(
      exitNodeUnready({
        ...EXIT_LIVE,
        ExitNodeStatus: { ID: "nPhone", Online: false },
      }) ?? "",
      /offline/,
    );
    assert.match(
      exitNodeUnready({
        ...EXIT_LIVE,
        Peer: {
          ...EXIT_LIVE.Peer,
          phone: {
            ...EXIT_LIVE.Peer.phone,
            ExitNodeOption: false,
            ExitNode: false,
          },
        },
      }) ?? "",
      /stopped running as one/,
    );
    assert.match(
      exitNodeUnready({ ...EXIT_LIVE, Peer: STATUS.Peer }) ?? "",
      /not on the tailnet/,
    );
    assert.match(
      exitNodeUnready({
        ...EXIT_LIVE,
        Peer: {
          ...EXIT_LIVE.Peer,
          phone: { ...EXIT_LIVE.Peer.phone, ExitNode: false },
        },
      }) ?? "",
      /not routing through it/,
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

describe("a node of its own, run by stand-in Tailscale programs", () => {
  let bin: string;
  let programs: TailscalePrograms;
  let count = 0;
  const started: Array<{ close(): Promise<void> }> = [];

  before(() => {
    bin = join(dir, "bin");
    mkdirSync(bin, { recursive: true });
    programs = writeStandIns(bin);
  });
  after(async () => {
    for (const network of started) await network.close();
  });

  /** A node folder answered by the stand-ins, and the network over it. */
  function node(
    options: {
      exitNode?: string;
      idleMs?: number;
      startTimeoutMs?: number;
    } = {},
    config: Partial<Parameters<typeof standInConfig>[1]> = {},
  ) {
    const folder = join(dir, `n${++count}`);
    mkdirSync(folder, { mode: 0o700 });
    standInConfig(folder, {
      status: STATUS,
      routes: { [`100.101.3.3:${targetPort}`]: targetPort },
      ...config,
    });
    const network = tailscale({
      dir: folder,
      authKey: "tskey-client-k1-SECRET",
      tags: ["tag:vex-orders"],
      programs,
      startTimeoutMs: 10_000,
      ...options,
    });
    started.push(network);
    // Nothing logged yet when no program has started.
    const events = () => {
      const log = join(folder, "events.log");
      return existsSync(log)
        ? readFileSync(log, "utf8").trim().split("\n")
        : [];
    };
    return { network, folder, events };
  }

  it("starts on the first call, signs in with the key from a file, and reaches a device by name", async () => {
    const { network, events } = node();
    assert.equal(network.running, false);
    const res = await network.fetch(
      `http://ops-grafana.tail1234.ts.net:${targetPort}/api/health`,
    );
    assert.deepEqual(await res.json(), {
      method: "GET",
      url: "/api/health",
      body: "",
    });
    assert.equal(network.running, true);
    const up = events().find(
      (e) => e.startsWith("tailscale ") && e.includes(" up "),
    );
    assert.ok(up, events().join("\n"));
    assert.match(up, /--auth-key=file:\S+authkey/);
    assert.match(up, /--shields-up/);
    assert.match(up, /--advertise-tags=tag:vex-orders/);
    assert.ok(!events().some((e) => e.includes("SECRET")));
    assert.ok(events().includes(`dial 100.101.3.3:${targetPort}`));
  });

  it("refuses, naming why, when tailscaled cannot be run, and the process lives on", async () => {
    const folder = join(dir, `n${++count}`);
    mkdirSync(folder, { mode: 0o700 });
    // A program this process may not execute, as a jail refuses one.
    const locked = join(dir, "locked-tailscaled");
    writeFileSync(locked, "#!/bin/sh\nexit 0\n", { mode: 0o600 });
    const network = tailscale({
      dir: folder,
      authKey: "tskey-auth-x",
      tags: ["tag:vex-orders"],
      programs: { tailscaled: locked, tailscale: programs.tailscale },
      startTimeoutMs: 5_000,
    });
    started.push(network);
    const begun = Date.now();
    await assert.rejects(
      network.fetch(`http://ops-grafana.tail1234.ts.net:${targetPort}/`),
      (error: Error) =>
        error.name === "NetworkRefused" &&
        /tailscaled could not be started \(.*EACCES/.test(error.message),
    );
    // Refused at once, not after the start timeout.
    assert.ok(Date.now() - begun < 2_000);
    assert.equal(network.running, false);
  });

  it("refuses, naming why, when the tailscale program cannot be run, and stops the node it started", async () => {
    const folder = join(dir, `n${++count}`);
    mkdirSync(folder, { mode: 0o700 });
    standInConfig(folder, { status: STATUS, routes: {} });
    const locked = join(dir, "locked-tailscale");
    writeFileSync(locked, "#!/bin/sh\nexit 0\n", { mode: 0o600 });
    const network = tailscale({
      dir: folder,
      authKey: "tskey-auth-x",
      tags: ["tag:vex-orders"],
      programs: { tailscaled: programs.tailscaled, tailscale: locked },
      startTimeoutMs: 5_000,
    });
    started.push(network);
    await assert.rejects(
      network.fetch(`http://ops-grafana.tail1234.ts.net:${targetPort}/`),
      (error: Error) =>
        error instanceof NetworkRefused &&
        /tailscale could not be started \(.*EACCES/.test(error.message),
    );
    assert.equal(network.running, false);
  });

  it("with an exit node, refuses a call whose node status cannot be read, dialing nothing", async () => {
    const { network, folder, events } = node(
      { exitNode: "phone" },
      {
        status: EXIT_LIVE,
        routes: { [`example.com:${targetPort}`]: targetPort },
      },
    );
    await (await network.fetch(`http://example.com:${targetPort}/`)).text();
    const dialed = events().filter((e) => e.startsWith("dial ")).length;
    // The stand-in daemon cannot answer the status from a config it
    // cannot read.
    writeFileSync(join(folder, "stand-in.json"), "{");
    await assert.rejects(
      network.fetch(`http://example.com:${targetPort}/again`),
      (error) =>
        error instanceof NetworkRefused &&
        /the node's status could not be read/.test(error.message),
    );
    assert.equal(events().filter((e) => e.startsWith("dial ")).length, dialed);
  });

  /** One signed GET of `api/health` beneath `base`, through `network`, as a host runs it. */
  async function signedGet(network: Network, base: string) {
    const credential = staticCredential({
      id: "grafana",
      auth: { kind: "bearer" },
      local: { secret: "token" },
      targets: { api: { baseUrl: base, methods: ["GET"] } },
    });
    const rl = Codemode.create({
      plugins: [
        (api) => {
          api.setName("grafana");
          api.setCredential(credential);
          api.registerAction("health", {
            execute: (_input, ctx) =>
              credentialJson(ctx, credential, "grafana", {
                target: "api",
                path: "api/health",
              }),
          });
        },
      ],
      connections: [
        {
          name: "grafana",
          plugin: "grafana",
          network: "ops",
          config: { token: "t" },
        },
      ],
      networks: { ops: network },
    });
    try {
      return await rl.execute("return await grafana.health()");
    } finally {
      rl.dispose();
    }
  }

  const health = { method: "GET", url: "/api/health", body: "" };

  it("refuses a signed call with the reason its node could not start, never as an outcome that may be unknown", async () => {
    // A folder others may enter, and programs whose installer fails:
    // neither starts a node, and nothing is sent.
    const shared = join(dir, `n${++count}`);
    mkdirSync(shared, { mode: 0o700 });
    chmodSync(shared, 0o755);
    const installer = join(dir, `n${++count}`);
    mkdirSync(installer, { mode: 0o700 });
    const cases: Array<[TailscaleNetwork, RegExp]> = [
      [
        tailscale({
          dir: shared,
          authKey: "tskey-auth-x",
          tags: ["tag:vex-orders"],
          programs,
        }),
        /other users on this machine could enter it/,
      ],
      [
        tailscale({
          dir: installer,
          authKey: "tskey-auth-x",
          tags: ["tag:vex-orders"],
          programs: async () => {
            throw new Error(
              "tailscaled is not installed: run codemode binaries install",
            );
          },
          // With an exit node, plain http asks the node which hosts it
          // secures, so the refusal comes from that question.
          exitNode: "phone",
        }),
        /tailscaled is not installed: run codemode binaries install/,
      ],
    ];
    for (const [network, reason] of cases) {
      started.push(network);
      const out = await signedGet(network, `http://ops-grafana:${targetPort}/`);
      assert.match(out.error ?? "", reason);
      assert.match(out.error ?? "", /the node could not start/);
      assert.doesNotMatch(out.error ?? "", /outcome may be unknown/);
      assert.equal(network.running, false);
    }
    // A network's own fetch rejects with the network's refusal, by type.
    await assert.rejects(
      cases[0][0].fetch(`http://ops-grafana:${targetPort}/`),
      (error) =>
        error instanceof NetworkRefused && /could enter it/.test(error.message),
    );
    chmodSync(shared, 0o700);
  });

  it("carries a signed plain-http request to a device, through a host's networks", async () => {
    const { network } = node();
    const out = await signedGet(network, `http://ops-grafana:${targetPort}/`);
    assert.equal(out.error, undefined);
    assert.deepEqual(out.result, health);
  });

  it("with an exit node, carries a signed plain-http request to a device by name on its first call", async () => {
    const { network } = node({ exitNode: "phone" }, { status: EXIT_LIVE });
    assert.equal(network.running, false);
    const out = await signedGet(network, `http://ops-grafana:${targetPort}/`);
    assert.equal(out.error, undefined);
    assert.deepEqual(out.result, health);
  });

  it("with an exit node, refuses a signed plain-http request to an internet host, sending nothing", async () => {
    const { network, events } = node(
      { exitNode: "phone" },
      {
        status: EXIT_LIVE,
        routes: { [`example.com:${targetPort}`]: targetPort },
      },
    );
    const out = await signedGet(network, `http://example.com:${targetPort}/`);
    assert.match(
      out.error ?? "",
      /Plain http is sent only to this machine or through a network/,
    );
    assert.ok(!events().some((e) => e.startsWith("dial ")));
  });

  it("refuses a host that is not a device of the tailnet, dialing nothing", async () => {
    const { network, events } = node();
    for (const host of ["example.com", "10.0.0.5", "metadata.google.internal"])
      await assert.rejects(
        network.fetch(`http://${host}/`),
        (error) =>
          error instanceof NetworkRefused &&
          /is not a device this network can reach/.test(error.message),
        host,
      );
    assert.ok(!events().some((e) => e.startsWith("dial ")));
  });

  it("names the host as called, its port and the rules when the node cannot reach a device", async () => {
    const { network } = node({}, { routes: {} });
    await assert.rejects(
      network.dial("ops-grafana", 5432),
      (error) =>
        error instanceof NetworkRefused &&
        /ops-grafana:5432 is not reachable \(no route to it\)/.test(
          error.message,
        ),
    );
    await assert.rejects(
      network.fetch(`http://ops-grafana:${targetPort}/`),
      (error) =>
        error instanceof NetworkRefused &&
        error.message.includes(`ops-grafana:${targetPort} is not reachable`),
    );
  });

  it("with an exit node, sends a non-tailnet host only while the exit node carries it", async () => {
    const { network, folder, events } = node(
      { exitNode: "phone" },
      {
        status: {
          ...EXIT_LIVE,
          ExitNodeStatus: { ID: "nPhone", Online: false },
        },
        routes: { [`example.com:${targetPort}`]: targetPort },
      },
    );
    await assert.rejects(
      network.fetch(`http://example.com:${targetPort}/`),
      (error) =>
        error instanceof NetworkRefused &&
        /example\.com was not called, because the exit node is offline \(phone\)/.test(
          error.message,
        ),
    );
    assert.ok(!events().some((e) => e.startsWith("dial ")));
    assert.ok(
      events().some((e) => /tailscale .* set --exit-node=phone/.test(e)),
    );
    standInConfig(folder, {
      status: EXIT_LIVE,
      routes: { [`example.com:${targetPort}`]: targetPort },
    });
    const res = await network.fetch(`http://example.com:${targetPort}/out`);
    assert.equal(res.status, 200);
    assert.ok(events().includes(`dial example.com:${targetPort}`));
  });

  it("with an exit node, reaches a device that joined since the node last looked, the exit node offline", async () => {
    const { network, folder } = node(
      { exitNode: "phone" },
      { status: EXIT_LIVE },
    );
    await (await network.fetch(`http://ops-grafana:${targetPort}/`)).text();
    standInConfig(folder, {
      status: {
        ...EXIT_LIVE,
        ExitNodeStatus: { ID: "nPhone", Online: false },
        Peer: {
          ...EXIT_LIVE.Peer,
          k3: {
            DNSName: "new-device.tail1234.ts.net.",
            TailscaleIPs: ["100.101.3.3"],
            Online: true,
          },
        },
      },
      routes: { [`100.101.3.3:${targetPort}`]: targetPort },
    });
    const res = await network.fetch(`http://new-device:${targetPort}/joined`);
    assert.deepEqual(await res.json(), {
      method: "GET",
      url: "/joined",
      body: "",
    });
  });

  it("refuses with the sign-in's own words when the node cannot sign in, and stops it", async () => {
    const { network, events } = node(
      {},
      { up: { code: 1, output: "invalid key: revoked" } },
    );
    await assert.rejects(
      network.fetch(`http://ops-grafana:${targetPort}/`),
      (error) =>
        error instanceof NetworkRefused &&
        // In its own words, not wrapped in another refusal.
        /^Tailscale \(tag:vex-orders\) could not sign in: invalid key: revoked/.test(
          error.message,
        ),
    );
    assert.equal(network.running, false);
    assert.ok(events().includes("logout"));
  });

  /** The pid a hanging stand-in `tailscale` logged, once it has. */
  async function hangingPid(events: () => string[]): Promise<number> {
    for (;;) {
      const line = events().find((e) => e.startsWith("hanging "));
      if (line) return Number(line.slice("hanging ".length));
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  /** Whether a process is gone, waited for up to `waitMs`. */
  async function gone(pid: number, waitMs = 2_000): Promise<boolean> {
    const until = Date.now() + waitMs;
    while (Date.now() < until) {
      try {
        process.kill(pid, 0);
      } catch {
        return true;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    return false;
  }

  it("refuses at the start's one deadline when tailscale set hangs, killing it and stopping the node", async () => {
    const hangs = {
      status: EXIT_LIVE,
      routes: {},
      set: { code: 0, output: "", hang: true },
    };
    // The node takes two of its three seconds to join, so a deadline
    // counted again for `tailscale set` would run past the start's.
    const { network, folder, events } = node(
      { exitNode: "phone", startTimeoutMs: 3_000 },
      { ...hangs, status: { ...EXIT_LIVE, BackendState: "Starting" } },
    );
    const joined = setTimeout(() => standInConfig(folder, hangs), 2_000);
    const begun = Date.now();
    await assert.rejects(
      network.fetch(`http://ops-grafana:${targetPort}/`),
      (error) =>
        error instanceof NetworkRefused &&
        /timed out choosing the exit node/.test(error.message),
    );
    clearTimeout(joined);
    // One deadline for the whole start, not a fresh one for its last step.
    assert.ok(Date.now() - begun < 4_000, `${Date.now() - begun} ms`);
    assert.ok(await gone(await hangingPid(events)), "tailscale set still runs");
    assert.equal(network.running, false);
    assert.ok(events().includes("logout"));
    assert.ok(!events().some((e) => e.startsWith("dial ")));
  });

  it("counts a wait against the same deadline as the runs before it", async () => {
    // Signing in takes two of the three seconds, and the node never joins.
    const { network, events } = node(
      { startTimeoutMs: 3_000 },
      {
        status: { ...STATUS, BackendState: "Starting" },
        up: { code: 0, output: "", delayMs: 2_000 },
      },
    );
    const begun = Date.now();
    await assert.rejects(
      network.fetch(`http://ops-grafana:${targetPort}/`),
      (error) =>
        error instanceof NetworkRefused &&
        /timed out joining the tailnet/.test(error.message),
    );
    assert.ok(Date.now() - begun < 4_000, `${Date.now() - begun} ms`);
    assert.equal(network.running, false);
    assert.ok(events().includes("logout"));
  });

  it("refuses at the start's deadline when the node never answers its status", async () => {
    const { network, events } = node(
      { startTimeoutMs: 2_000 },
      { status: STATUS, routes: {}, statusHangs: true },
    );
    const begun = Date.now();
    await assert.rejects(
      network.fetch(`http://ops-grafana:${targetPort}/`),
      (error) =>
        error instanceof NetworkRefused &&
        /timed out starting tailscaled/.test(error.message),
    );
    assert.ok(Date.now() - begun < 3_000, `${Date.now() - begun} ms`);
    assert.equal(network.running, false);
    assert.ok(!events().some((e) => e.startsWith("dial ")));
  });

  it("stops waiting on a start when the call's signal stops it", async () => {
    const { network, events } = node(
      { exitNode: "phone", startTimeoutMs: 3_000 },
      { status: EXIT_LIVE, set: { code: 0, output: "", hang: true } },
    );
    const stop = new AbortController();
    const call = network.dial("ops-grafana", targetPort, {
      signal: stop.signal,
    });
    const pid = await hangingPid(events);
    const stopped = Date.now();
    stop.abort(new Error("the run stopped"));
    await assert.rejects(call, /the run stopped/);
    assert.ok(Date.now() - stopped < 500, `${Date.now() - stopped} ms`);
    // The start itself still ends at its deadline, killing what it ran.
    assert.ok(await gone(pid, 5_000), "tailscale set still runs");
    assert.equal(network.running, false);
    assert.ok(!events().some((e) => e.startsWith("dial ")));
  });

  it("starts one node for calls that arrive together, and carries each of them", async () => {
    const { network, events } = node();
    const answers = await Promise.all(
      [1, 2, 3].map(async (n) =>
        (
          await network.fetch(`http://ops-grafana:${targetPort}/together/${n}`)
        ).json(),
      ),
    );
    assert.deepEqual(
      answers.map((a) => a.url),
      ["/together/1", "/together/2", "/together/3"],
    );
    assert.equal(events().filter((e) => e.startsWith("tailscaled ")).length, 1);
    assert.equal(events().filter((e) => / up /.test(e)).length, 1);
  });

  it("refuses a call whose signal stopped before it began, with its reason, at once", async () => {
    const { network, events } = node();
    const reason = new Error("the run had already ended");
    const begun = Date.now();
    await assert.rejects(
      network.dial("ops-grafana", targetPort, {
        signal: AbortSignal.abort(reason),
      }),
      (error) => error === reason,
    );
    // Not after the start it would otherwise wait on.
    assert.ok(Date.now() - begun < 200, `${Date.now() - begun} ms`);
    assert.ok(!events().some((e) => e.startsWith("dial ")));
  });

  it("with an exit node, stops waiting on a status the node never answers once the call's signal stops it", async () => {
    const routes = { [`example.com:${targetPort}`]: targetPort };
    const { network, folder, events } = node(
      { exitNode: "phone" },
      { status: EXIT_LIVE, routes },
    );
    await (await network.fetch(`http://example.com:${targetPort}/`)).text();
    const dialed = events().filter((e) => e.startsWith("dial ")).length;
    standInConfig(folder, { status: EXIT_LIVE, routes, statusHangs: true });
    const reason = new Error("the run stopped");
    const stop = new AbortController();
    const call = network.dial("example.com", targetPort, {
      signal: stop.signal,
    });
    await new Promise((r) => setTimeout(r, 100));
    const stopped = Date.now();
    stop.abort(reason);
    await assert.rejects(call, (error) => error === reason);
    assert.ok(Date.now() - stopped < 200, `${Date.now() - stopped} ms`);
    assert.equal(events().filter((e) => e.startsWith("dial ")).length, dialed);
  });

  it("stops waiting on a dial the node never answers once the call's signal stops it, with its reason", async () => {
    const { network, folder, events } = node();
    await (await network.fetch(`http://ops-grafana:${targetPort}/`)).text();
    standInConfig(folder, { status: STATUS, routes: {}, dialHangs: true });
    const reason = new Error("the run stopped");
    const stop = new AbortController();
    const call = network.dial("ops-grafana", targetPort, {
      signal: stop.signal,
    });
    while (events().filter((e) => e.startsWith("dial ")).length < 2)
      await new Promise((r) => setTimeout(r, 20));
    const stopped = Date.now();
    stop.abort(reason);
    await assert.rejects(call, (error) => error === reason);
    assert.ok(Date.now() - stopped < 200, `${Date.now() - stopped} ms`);
  });

  it("closed during a start, ends the tailscale run it waits on and refuses the call", async () => {
    const { network, events } = node(
      { exitNode: "phone", startTimeoutMs: 10_000 },
      {
        status: EXIT_LIVE,
        routes: {},
        set: { code: 0, output: "", hang: true },
      },
    );
    const refused = assert.rejects(
      network.dial("ops-grafana", targetPort),
      (error) =>
        error instanceof NetworkRefused &&
        /stopped while choosing the exit node/.test(error.message),
    );
    const pid = await hangingPid(events);
    await network.close();
    // At once, not at the start's deadline ten seconds on.
    assert.ok(await gone(pid, 1_000), "tailscale set still runs");
    await refused;
    assert.equal(network.running, false);
  });

  it("closed while its programs are found, starts no node after", async () => {
    const folder = join(dir, `n${++count}`);
    mkdirSync(folder, { mode: 0o700 });
    standInConfig(folder, { status: STATUS, routes: {} });
    let found!: () => void;
    const finding = new Promise<void>((r) => (found = r));
    let asked!: () => void;
    const looking = new Promise<void>((r) => (asked = r));
    const network = tailscale({
      dir: folder,
      authKey: "tskey-auth-x",
      tags: ["tag:vex-orders"],
      programs: async () => {
        asked();
        await finding;
        return programs;
      },
    });
    started.push(network);
    const refused = assert.rejects(
      network.dial("ops-grafana", targetPort),
      (error) =>
        error instanceof NetworkRefused &&
        /stopped while starting/.test(error.message),
    );
    await looking;
    await network.close();
    found();
    await refused;
    assert.equal(network.running, false);
    assert.ok(!existsSync(join(folder, "events.log")), "a program started");
  });

  it("closed while the node answers that it joined, refuses the call and dials nothing", async () => {
    // The node is still logging out, so it answers what was asked before.
    const { network, events } = node(
      {},
      { status: STATUS, statusDelayMs: 300, logoutHangs: true },
    );
    const refused = assert.rejects(
      network.dial("ops-grafana", targetPort),
      (error) =>
        error instanceof NetworkRefused &&
        /stopped while starting/.test(error.message),
    );
    // The status asked after signing in is the join's.
    const joining = () => {
      const all = events();
      const up = all.findIndex((e) => e.includes(" up "));
      return up >= 0 && all.slice(up).includes("status");
    };
    while (!joining()) await new Promise((r) => setTimeout(r, 20));
    const closing = network.close();
    await refused;
    await closing;
    assert.equal(network.running, false);
    assert.ok(
      !events().some((e) => e.startsWith("dial ")),
      events().join("\n"),
    );
  });

  it("closes a node that never started, and one already closed, doing nothing more", async () => {
    const never = node();
    await never.network.close();
    await never.network.close();
    assert.equal(never.network.running, false);
    assert.deepEqual(never.events(), []);
    const once = node();
    await (
      await once.network.fetch(`http://ops-grafana:${targetPort}/`)
    ).text();
    await once.network.close();
    await once.network.close();
    assert.equal(once.events().filter((e) => e === "logout").length, 1);
  });

  it("describes the device it joined as: name, addresses and tags, starting the node to look", async () => {
    const { network } = node(
      {},
      {
        status: {
          ...STATUS,
          Self: { ...STATUS.Self, Tags: ["tag:vex-orders"] },
        },
      },
    );
    assert.equal(network.running, false);
    assert.deepEqual(await network.describe(), {
      name: "vex-orders.tail1234.ts.net",
      addresses: ["100.101.1.1", "fd7a:115c:a1e0::1"],
      tags: ["tag:vex-orders"],
    });
    assert.equal(network.running, true);
  });

  it("describes its exit node: ready to carry a call, or why not", async () => {
    const ready = node({ exitNode: "phone" }, { status: EXIT_LIVE });
    assert.deepEqual((await ready.network.describe()).exitNode, {
      name: "phone",
    });
    const offline = node(
      { exitNode: "phone" },
      {
        status: {
          ...EXIT_LIVE,
          ExitNodeStatus: { ID: "nPhone", Online: false },
        },
      },
    );
    assert.deepEqual((await offline.network.describe()).exitNode, {
      name: "phone",
      unready: "the exit node is offline",
    });
  });

  it("describes nothing when the node cannot sign in: the refusal names why", async () => {
    const { network } = node(
      {},
      { up: { code: 1, output: "invalid key: unable to validate API key" } },
    );
    await assert.rejects(network.describe(), (error: Error) => {
      assert.equal(error.name, "NetworkRefused");
      assert.match(error.message, /could not sign in: invalid key/);
      return true;
    });
    assert.equal(network.running, false);
  });

  it("logs the device out and stops when closed", async () => {
    const { network, events } = node();
    await (await network.fetch(`http://ops-grafana:${targetPort}/`)).text();
    await network.close();
    assert.equal(network.running, false);
    assert.ok(events().includes("logout"));
    assert.ok(events().includes("stopped"));
  });

  it("stops within its grace when the node never answers the logout", async () => {
    const { network, folder, events } = node();
    await (await network.fetch(`http://ops-grafana:${targetPort}/`)).text();
    standInConfig(folder, { status: STATUS, routes: {}, logoutHangs: true });
    const begun = Date.now();
    await network.close();
    // Five seconds' grace for the logout, then the node is ended.
    assert.ok(Date.now() - begun < 7_000, `${Date.now() - begun} ms`);
    assert.equal(network.running, false);
    assert.ok(events().includes("logout"));
    assert.ok(events().includes("stopped"));
  });

  it("stops after its idle time without a call, and starts again on the next", async () => {
    const { network, events } = node({ idleMs: 1_000 });
    await (await network.fetch(`http://ops-grafana:${targetPort}/`)).text();
    const deadline = Date.now() + 5_000;
    while (network.running && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 100));
    assert.equal(network.running, false);
    assert.ok(events().includes("logout"));
    await (await network.fetch(`http://ops-grafana:${targetPort}/`)).text();
    assert.equal(network.running, true);
    assert.equal(events().filter((e) => e.startsWith("tailscaled ")).length, 2);
  });
});
