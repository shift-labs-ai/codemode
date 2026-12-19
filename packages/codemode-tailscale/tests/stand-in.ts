/**
 * Stand-ins for the two Tailscale programs, for tests on a machine that
 * cannot run Tailscale's Linux builds. They are real processes the
 * network starts as it starts Tailscale's: `tailscaled` answers the
 * LocalAPI on its socket (status, logout, and dials it hands over to a
 * local port), and `tailscale` answers `up` and `set`. Both read what
 * to answer from `stand-in.json` in the node's folder, at each request,
 * and append what they were asked to `events.log` there.
 */

import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TailscalePrograms } from "../src/index.js";

export interface StandInConfig {
  /** What `status` answers. */
  status: Record<string, unknown>;
  /** With it, `status` never answers. */
  statusHangs?: boolean;
  /** With it, `status` is logged and answered this many milliseconds late. */
  statusDelayMs?: number;
  /** With it, `logout` is logged and never answered. */
  logoutHangs?: boolean;
  /** With it, a dial is logged and never answered. */
  dialHangs?: boolean;
  /** `host:port` dialed through the node → the local port that answers it. */
  routes: Record<string, number>;
  /** `tailscale up`'s exit code and output, `delayMs` late. Default: 0, nothing, at once. */
  up?: { code: number; output: string; delayMs?: number };
  /**
   * `tailscale set`'s exit code and output. Default: 0, nothing. With
   * `hang`, it never answers, and logs `hanging <pid>` instead.
   */
  set?: { code: number; output: string; hang?: boolean };
}

const DAEMON = `
const { appendFileSync, readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { connect } = require("node:net");
const { dirname, join } = require("node:path");
const socket = process.argv.find((a) => a.startsWith("--socket=")).slice(9);
const dir = dirname(socket);
const config = () => JSON.parse(readFileSync(join(dir, "stand-in.json"), "utf8"));
const log = (line) => appendFileSync(join(dir, "events.log"), line + "\\n");
log("tailscaled " + process.argv.slice(2).join(" "));
const server = createServer((req, res) => {
  if (req.url === "/localapi/v0/status") {
    if (config().statusHangs) return;
    const delayMs = config().statusDelayMs ?? 0;
    if (delayMs) log("status");
    setTimeout(() => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(config().status));
    }, delayMs);
    return;
  }
  if (req.url === "/localapi/v0/logout") {
    log("logout");
    if (config().logoutHangs) return;
    res.end();
    return;
  }
  res.statusCode = 404;
  res.end("no such endpoint");
});
server.on("upgrade", (req, sock) => {
  const target = req.headers["dial-host"] + ":" + req.headers["dial-port"];
  log("dial " + target);
  if (config().dialHangs) return;
  const port = config().routes[target];
  if (!port) {
    sock.end("HTTP/1.1 502 Bad Gateway\\r\\nContent-Length: 15\\r\\n\\r\\nno route to it\\n");
    return;
  }
  const upstream = connect(port, "127.0.0.1", () => {
    sock.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: ts-dial\\r\\nConnection: upgrade\\r\\n\\r\\n");
    upstream.pipe(sock);
    sock.pipe(upstream);
  });
  upstream.on("error", () => sock.destroy());
});
server.listen(socket);
process.on("SIGTERM", () => { log("stopped"); process.exit(0); });
`;

const CLI = `
const { appendFileSync, readFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const socket = process.argv.find((a) => a.startsWith("--socket=")).slice(9);
const dir = dirname(socket);
const config = JSON.parse(readFileSync(join(dir, "stand-in.json"), "utf8"));
const args = process.argv.slice(2);
appendFileSync(join(dir, "events.log"), "tailscale " + args.join(" ") + "\\n");
const answer = config[args[1]] ?? { code: 0, output: "" };
if (answer.hang) {
  appendFileSync(join(dir, "events.log"), "hanging " + process.pid + "\\n");
  setInterval(() => {}, 1000);
} else {
  setTimeout(() => {
    process.stdout.write(answer.output);
    process.exit(answer.code);
  }, answer.delayMs ?? 0);
}
`;

/** Both programs, written to `bin` and runnable. */
export function writeStandIns(bin: string): TailscalePrograms {
  const write = (name: string, source: string) => {
    const path = join(bin, name);
    writeFileSync(path, `#!${process.execPath}\n${source}`);
    chmodSync(path, 0o755);
    return path;
  };
  return {
    tailscaled: write("tailscaled", DAEMON),
    tailscale: write("tailscale", CLI),
  };
}

/** What the stand-ins answer for a node in `dir`. */
export function standInConfig(dir: string, config: StandInConfig): void {
  writeFileSync(join(dir, "stand-in.json"), JSON.stringify(config));
}
