/**
 * A codemode `Network` that reaches a tailnet through a Tailscale node of
 * its own.
 *
 * The node is a userspace `tailscaled` (no root, no TUN device) that this
 * process starts the first time a call needs it and stops once it has been
 * idle. It keeps its state in memory and joins as an ephemeral device, so
 * nothing about it is written to disk and every start is a fresh device
 * with the same tags, which is what the tailnet's access rules are written
 * against.
 *
 * Nothing listens on a port. The node's control socket is a file in `dir`,
 * which must be a folder only this process's user may enter: requests and
 * connections go through that socket, so no other user on the machine can
 * use the node. A folder that others can enter refuses to start a node.
 *
 * Without an exit node the network reaches tailnet devices only: a host
 * is dialed once it is found to be a device of the tailnet, by its
 * MagicDNS name, its short name or one of its Tailscale addresses.
 * Everything it carries is then encrypted end to end by Tailscale, which
 * is why plain http to a device is allowed (`secures`).
 *
 * With an exit node (`exitNode`), every other host is reached through that
 * device, so the internet sees the exit node's address, a phone's mobile
 * connection for one. The node resolves those names itself, through the
 * exit node's DNS where it offers one. Past the exit node the traffic is
 * ordinary internet, so plain http to such a host stays refused. What the
 * exit node may reach is the tailnet's to say: `autogroup:internet` leaves
 * out the exit node's own local network.
 */

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { BlockList, isIP } from "node:net";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { type Network, NetworkRefused } from "@shiftlabs/codemode";
import { bareHost, fetchOver } from "./fetch.js";
import {
  LocalApiError,
  localDial,
  logout,
  type NodeStatus,
  status,
  untilAborted,
} from "./localapi.js";
import type { TailscalePrograms } from "./programs.js";

export { LocalApiError } from "./localapi.js";
export {
  installTailscale,
  TAILSCALE_BINARIES,
  type TailscalePrograms,
} from "./programs.js";

export interface TailscaleOptions {
  /**
   * A folder only this process's user may enter (mode 0700, owned by it).
   * The node's control socket lives here. Created when missing.
   */
  dir: string;
  /**
   * The secret the node signs in with: a Tailscale OAuth client's secret
   * (`tskey-client-…`) allowed to create keys for `tags`, or an auth key.
   * It is never put on a command line.
   */
  authKey: string;
  /** The tags the node advertises, such as `["tag:vex-acme"]`. Required by an OAuth client. */
  tags: string[];
  /** The name the device takes on the tailnet. */
  hostname?: string;
  /**
   * The control server the node signs in to, when it is not Tailscale's:
   * a self-hosted Headscale, such as `https://headscale.example.com`.
   */
  controlUrl?: string;
  /**
   * A device of the tailnet to send every non-tailnet host through, by its
   * name or Tailscale address. The tailnet must approve it as an exit node
   * and let `tags` use it (`autogroup:internet`). Default: none, and only
   * tailnet devices are reachable.
   */
  exitNode?: string;
  /** Where `tailscaled` and `tailscale` are, or what installs them. */
  programs: TailscalePrograms | (() => Promise<TailscalePrograms>);
  /** Stop the node after this long without a call or an open connection. Default: 5 minutes. */
  idleMs?: number;
  /**
   * How long a start may take once its programs are in place: every wait
   * and every `tailscale` run in it shares this one deadline. A start
   * still going then is stopped and the call refused. Default: 60 seconds.
   */
  startTimeoutMs?: number;
  /** For a name in errors and logs. Default: the first tag. */
  name?: string;
}

/** The device a node joined the tailnet as, as `describe` reads it. */
export interface TailnetDevice {
  /** Its MagicDNS name. */
  name: string;
  /** Its Tailscale addresses. */
  addresses: string[];
  /** The tags the tailnet gave it, which its access rules are written against. */
  tags: string[];
  /**
   * The exit node it sends the internet through, when it has one, and
   * why that exit node cannot carry a call now (`unready`), when it
   * cannot.
   */
  exitNode?: { name: string; unready?: string };
}

export interface TailscaleNetwork extends Network {
  /**
   * The device the node joined as, starting it to look when it is not
   * running. A node that cannot start refuses with its reason, as a call
   * would.
   */
  describe(signal?: AbortSignal): Promise<TailnetDevice>;
  /** Stop the node now, removing the device from the tailnet. */
  close(): Promise<void>;
  /** Whether a node is running. */
  readonly running: boolean;
}

const TAILNET = (() => {
  const list = new BlockList();
  list.addSubnet("100.64.0.0", 10, "ipv4");
  list.addSubnet("fd7a:115c:a1e0::", 48, "ipv6");
  return list;
})();

/** Whether `address`, a literal IP, is a Tailscale address. */
export function isTailnetAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return TAILNET.check(address, "ipv4");
  if (family === 6) return TAILNET.check(address, "ipv6");
  return false;
}

/** Unix socket paths are short on every platform; past this they fail to bind. */
const MAX_SOCKET_PATH = 100;

/** Refuse a folder that another user could enter, creating it private if missing. */
export function assertPrivateDir(dir: string): void {
  let info = statSync(dir, { throwIfNoEntry: false });
  if (!info) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    info = statSync(dir);
  }
  const uid = process.getuid?.();
  if (!info.isDirectory()) throw new Error(`Tailscale: ${dir} is not a folder`);
  if ((info.mode & 0o077) !== 0 || (uid !== undefined && info.uid !== uid))
    throw new Error(
      `Tailscale refuses to start a node in ${dir}: other users on this machine could enter it and use the node. It must be mode 0700 and owned by this user.`,
    );
}

/** The tailnet's MagicDNS suffix, lowercase; empty when the node reports none. */
function magicDnsSuffix(nodeStatus: NodeStatus): string {
  return (
    nodeStatus.CurrentTailnet?.MagicDNSSuffix ??
    nodeStatus.MagicDNSSuffix ??
    ""
  ).toLowerCase();
}

/** The device a host names, by MagicDNS name, short name or address. */
export function deviceAddress(
  nodeStatus: NodeStatus,
  host: string,
): string | undefined {
  const wanted = host.toLowerCase().replace(/\.$/, "");
  if (isIP(wanted)) return isTailnetAddress(wanted) ? wanted : undefined;
  const suffix = magicDnsSuffix(nodeStatus);
  const devices = [nodeStatus.Self, ...Object.values(nodeStatus.Peer ?? {})];
  for (const device of devices) {
    if (!device) continue;
    const full = (device.DNSName ?? "").toLowerCase().replace(/\.$/, "");
    const short =
      suffix && full.endsWith(`.${suffix}`)
        ? full.slice(0, -suffix.length - 1)
        : full.split(".")[0];
    if (wanted === full || wanted === short) {
      return (
        (device.TailscaleIPs ?? []).find((ip) => isIP(ip) === 4) ??
        device.TailscaleIPs?.[0]
      );
    }
  }
  return undefined;
}

/**
 * Whether `host` is a device of the tailnet as the node last saw it: a
 * Tailscale address, a device's name, or a name under the tailnet's
 * MagicDNS suffix. A name the node has not seen yet is not.
 */
export function isTailnetHost(
  nodeStatus: NodeStatus | undefined,
  host: string,
): boolean {
  const wanted = host
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (isTailnetAddress(wanted)) return true;
  if (!nodeStatus) return false;
  if (deviceAddress(nodeStatus, wanted) !== undefined) return true;
  const suffix = magicDnsSuffix(nodeStatus);
  return suffix !== "" && wanted.endsWith(`.${suffix}`);
}

/**
 * Why the exit node cannot carry a call now, or undefined when it can.
 * Tailscale removes an exit node's route once the device stops offering
 * itself, and a userspace node then dials the host from this machine's
 * own connection: a call must not be sent unless the exit node is set,
 * online and offering itself, or it would leave from the server instead.
 */
export function exitNodeUnready(nodeStatus: NodeStatus): string | undefined {
  const chosen = nodeStatus.ExitNodeStatus;
  if (!chosen?.ID) return "no exit node is in use";
  if (!chosen.Online) return "the exit node is offline";
  const peer = Object.values(nodeStatus.Peer ?? {}).find(
    (p) => p.ID === chosen.ID,
  );
  if (!peer) return "the exit node is not on the tailnet";
  if (!peer.ExitNodeOption) return "the exit node stopped running as one";
  if (!peer.ExitNode) return "this node is not routing through it";
  return undefined;
}

/** How long a stop waits on the node to log out, and then to exit. */
const STOP_GRACE_MS = 5_000;

/** How long a new node waits for its exit node to appear among the tailnet's devices. */
const EXIT_NODE_LOOKUP_MS = 10_000;

/** Whether `tailscale set --exit-node` refused only because the node does not know the device yet. */
export function exitNodeNotSeenYet(answer: string): boolean {
  return /must be IP or (unique node name|peer hostname)|no node found/i.test(
    answer,
  );
}

/** Sends every non-tailnet host through `exitNode`. */
export function exitNodeArgs(socketPath: string, exitNode: string): string[] {
  return [`--socket=${socketPath}`, "set", `--exit-node=${exitNode}`];
}

/** Whether the secret is a Tailscale OAuth client's, not an auth key. */
function isOAuthSecret(secret: string): boolean {
  return secret.startsWith("tskey-client-");
}

/**
 * How the node signs in. `--shields-up`: it accepts no connection from
 * the tailnet. The node only ever dials out, and in userspace mode
 * tailscaled would otherwise hand an incoming connection to whatever
 * listens on this machine's loopback (tailscale/tailscale#1454), the
 * host's own services included, should a policy ever let a peer in.
 */
export function upArgs(
  socketPath: string,
  keyFile: string,
  options: Pick<
    TailscaleOptions,
    "authKey" | "tags" | "hostname" | "controlUrl"
  >,
): string[] {
  return [
    `--socket=${socketPath}`,
    "up",
    `--auth-key=file:${keyFile}`,
    // An OAuth client's secret creates a device only with the tags it
    // asks for; an auth key carries its own, and a control server such
    // as Headscale refuses a device that asks for them again.
    ...(isOAuthSecret(options.authKey)
      ? [`--advertise-tags=${options.tags.join(",")}`]
      : []),
    ...(options.hostname ? [`--hostname=${options.hostname}`] : []),
    ...(options.controlUrl ? [`--login-server=${options.controlUrl}`] : []),
    "--shields-up",
    "--accept-dns=false",
    "--timeout=45s",
  ];
}

export function tailscale(options: TailscaleOptions): TailscaleNetwork {
  const name = options.name ?? options.tags[0] ?? "tailscale";
  const idleMs = options.idleMs ?? 5 * 60_000;
  const startTimeoutMs = options.startTimeoutMs ?? 60_000;
  const socketPath = join(options.dir, "tailscaled.sock");
  if (socketPath.length > MAX_SOCKET_PATH)
    throw new Error(
      `Tailscale: the socket path ${socketPath} is too long for a Unix socket`,
    );

  let daemon: ChildProcess | undefined;
  /** The `tailscale` runs a start is waiting on, which a stop ends. */
  const runs = new Set<ChildProcess>();
  /** Counts stops: a start that sees it change was stopped, and starts nothing more. */
  let stops = 0;
  let starting: Promise<void> | undefined;
  let lastStatus: NodeStatus | undefined;
  let open = 0;
  let lastUsed = 0;
  let idleTimer: ReturnType<typeof setInterval> | undefined;

  const programs = async () =>
    typeof options.programs === "function"
      ? options.programs()
      : options.programs;

  /**
   * A program that fails to spawn (missing, not executable, or outside
   * what this process may execute): the node's refusal, never an error
   * left to crash the process or to read as a request that may have gone
   * out.
   */
  const unrunnable = (program: "tailscaled" | "tailscale", error: Error) =>
    new NetworkRefused(
      `Tailscale (${name}): ${program} could not be started (${error.message}). The server's Tailscale programs are missing or this agent may not run them.`,
    );

  /**
   * The running node's status. One that cannot be read refuses the call:
   * it is looked up before anything is sent.
   */
  async function currentStatus(signal?: AbortSignal): Promise<NodeStatus> {
    try {
      return await status(socketPath, signal);
    } catch (error) {
      // A call its signal stopped ends with the signal's reason.
      if (signal?.aborted) throw error;
      throw new NetworkRefused(
        `Tailscale (${name}): the node's status could not be read (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }

  const timedOut = (what: string, last?: unknown) =>
    new NetworkRefused(
      `Tailscale (${name}): timed out ${what}${last instanceof Error ? `: ${last.message}` : ""}`,
    );

  /** Probe until it answers, tailscaled exits, or the start's deadline passes. */
  async function waitFor<T>(
    what: string,
    deadline: number,
    probe: (signal: AbortSignal) => Promise<T | undefined>,
  ): Promise<T> {
    let last: unknown;
    while (Date.now() < deadline) {
      if (!daemon || daemon.exitCode !== null)
        throw new NetworkRefused(
          `Tailscale (${name}): tailscaled exited while ${what}`,
        );
      try {
        // A probe the node never answers ends at the deadline, its read with it.
        const value = await probe(
          AbortSignal.timeout(Math.max(0, deadline - Date.now())),
        );
        if (value !== undefined) return value;
      } catch (error) {
        if (error instanceof NetworkRefused) throw error;
        last = error;
      }
      await new Promise((r) =>
        setTimeout(r, Math.min(250, Math.max(0, deadline - Date.now()))),
      );
    }
    throw timedOut(what, last);
  }

  /** Run the `tailscale` program; one still running at `deadline` is killed and refused. */
  async function run(
    program: string,
    args: string[],
    what: string,
    deadline: number,
  ): Promise<{ code: number; output: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(program, args, {
        stdio: ["ignore", "pipe", "pipe"],
        env: cleanEnv(),
      });
      runs.add(child);
      const timer = setTimeout(
        () => {
          child.kill("SIGKILL");
          reject(timedOut(what));
        },
        Math.max(0, deadline - Date.now()),
      );
      let output = "";
      child.stdout?.on("data", (d) => (output += d));
      child.stderr?.on("data", (d) => (output += d));
      child.once("error", (error) => {
        clearTimeout(timer);
        runs.delete(child);
        reject(unrunnable("tailscale", error));
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        runs.delete(child);
        // No code: a signal ended it, the node's stop or the deadline's.
        if (code === null)
          reject(
            new NetworkRefused(
              `Tailscale (${name}): the node was stopped while ${what}`,
            ),
          );
        else resolve({ code, output });
      });
    });
  }

  async function start(): Promise<void> {
    const stopsBefore = stops;
    /**
     * A start that a stop overtook starts nothing more and is refused: no
     * node outlives its close, and no call goes out through one closing.
     */
    const refuseIfStopped = () => {
      if (stops !== stopsBefore)
        throw new NetworkRefused(
          `Tailscale (${name}): the node was stopped while starting`,
        );
    };
    assertPrivateDir(options.dir);
    const { tailscaled, tailscale: cli } = await programs();
    // One deadline for the whole start, from when the programs are in
    // place: every wait and every `tailscale` run below shares it.
    const deadline = Date.now() + startTimeoutMs;
    await rm(socketPath, { force: true });
    refuseIfStopped();
    daemon = spawn(
      tailscaled,
      [
        "--tun=userspace-networking",
        "--state=mem:",
        `--statedir=${join(options.dir, "state")}`,
        `--socket=${socketPath}`,
        "--port=0",
      ],
      // Its logs stay in the node's own folder, not under $HOME.
      {
        stdio: ["ignore", "ignore", "pipe"],
        env: { ...cleanEnv(), TS_LOGS_DIR: join(options.dir, "logs") },
      },
    );
    let stderr = "";
    daemon.stderr?.on("data", (d) => {
      stderr = (stderr + d).slice(-4000);
    });
    let failedToStart: Error | undefined;
    daemon.once("error", (error) => {
      failedToStart = error;
    });
    const exited = daemon;
    exited.once("exit", () => {
      if (daemon === exited) {
        daemon = undefined;
        lastStatus = undefined;
      }
    });
    await waitFor("starting tailscaled", deadline, async (signal) => {
      if (failedToStart) throw unrunnable("tailscaled", failedToStart);
      await status(socketPath, signal);
      return true;
    });

    // The key goes in a file in the private folder, read once and removed:
    // a command line is readable by every user on the machine.
    const keyFile = join(options.dir, "authkey");
    const key = isOAuthSecret(options.authKey)
      ? `${options.authKey}?ephemeral=true&preauthorized=true`
      : options.authKey;
    await writeFile(keyFile, key, { mode: 0o600 });
    try {
      const up = await run(
        cli,
        upArgs(socketPath, keyFile, options),
        "signing in",
        deadline,
      );
      if (up.code !== 0)
        throw new NetworkRefused(
          `Tailscale (${name}) could not sign in: ${up.output.trim() || stderr.trim()}. Reconnect the Tailscale login: its secret may be revoked, or not allowed to create keys for ${options.tags.join(", ")}.`,
        );
    } finally {
      await rm(keyFile, { force: true });
    }
    const joined = await waitFor(
      "joining the tailnet",
      deadline,
      async (signal) => {
        const s = await status(socketPath, signal);
        return s.BackendState === "Running" ? s : undefined;
      },
    );
    // Set once the node has joined: a name resolves only against the
    // tailnet's device list, which reaches a new node a moment later.
    // Only that is waited out; any other answer, such as a device that
    // is not running as an exit node, refuses at once.
    if (options.exitNode) {
      const exit = options.exitNode;
      const lookupEnds = Math.min(Date.now() + EXIT_NODE_LOOKUP_MS, deadline);
      for (;;) {
        refuseIfStopped();
        const result = await run(
          cli,
          exitNodeArgs(socketPath, exit),
          "choosing the exit node",
          deadline,
        );
        if (result.code === 0) break;
        const answer = result.output.trim();
        if (!exitNodeNotSeenYet(answer) || Date.now() >= lookupEnds)
          throw new NetworkRefused(
            `Tailscale (${name}) could not use ${exit} as its exit node: ${answer || "no answer"}. The device must be online and running as an exit node, approved as one, and the tailnet's access rules must let ${options.tags.join(", ")} use it (autogroup:internet).`,
          );
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    // A node still logging out answers what was asked before its stop.
    refuseIfStopped();
    lastStatus = joined;
    watchIdle();
  }

  /**
   * The node, started if it is not running. A call whose signal stops it
   * stops waiting at once; the start it shared with other calls goes on,
   * bounded by its deadline.
   */
  async function ensure(signal?: AbortSignal): Promise<void> {
    lastUsed = Date.now();
    if (daemon && daemon.exitCode === null && lastStatus && !starting) return;
    if (!starting)
      starting = start()
        .catch(async (error) => {
          await stop();
          // Nothing was sent: whatever kept the node from starting (a
          // folder others may enter, programs that will not install)
          // refuses the call with its reason.
          throw error instanceof NetworkRefused
            ? error
            : new NetworkRefused(
                `Tailscale (${name}): the node could not start (${error instanceof Error ? error.message : String(error)})`,
              );
        })
        .finally(() => {
          starting = undefined;
        });
    await untilAborted(starting, signal);
  }

  function watchIdle(): void {
    if (idleTimer) return;
    idleTimer = setInterval(
      () => {
        if (open === 0 && Date.now() - lastUsed >= idleMs) void stop();
      },
      Math.max(1_000, Math.min(idleMs / 2, 30_000)),
    );
    idleTimer.unref?.();
  }

  async function stop(): Promise<void> {
    stops++;
    for (const run of runs) run.kill("SIGKILL");
    if (idleTimer) clearInterval(idleTimer);
    idleTimer = undefined;
    const running = daemon;
    daemon = undefined;
    lastStatus = undefined;
    if (!running) return;
    // Logging out removes the ephemeral device now, not when Tailscale
    // notices it went quiet; a node that never answers holds a stop no
    // longer than its grace.
    await logout(socketPath, AbortSignal.timeout(STOP_GRACE_MS)).catch(
      () => {},
    );
    running.kill("SIGTERM");
    await new Promise<void>((resolve) => {
      // Gone already, or never started: nothing to wait for.
      if (running.exitCode !== null || running.pid === undefined)
        return resolve();
      const timer = setTimeout(() => {
        running.kill("SIGKILL");
        resolve();
      }, STOP_GRACE_MS);
      running.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    await rm(socketPath, { force: true });
  }

  /**
   * The running node's view of the tailnet, looked at again when `host`
   * is not a device in it: a device may have joined since the last look.
   */
  async function statusFor(
    host: string,
    signal?: AbortSignal,
  ): Promise<NodeStatus> {
    await ensure(signal);
    if (lastStatus && deviceAddress(lastStatus, host)) return lastStatus;
    lastStatus = await currentStatus(signal);
    return lastStatus;
  }

  async function requireDevice(
    host: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const address = deviceAddress(await statusFor(host, signal), host);
    if (!address)
      throw new NetworkRefused(
        `Tailscale (${name}): ${host} is not a device this network can reach: it is not on the tailnet, or the tailnet's access rules give ${options.tags.join(", ")} no way to it. Name a device by its MagicDNS name or Tailscale address.`,
      );
    return address;
  }

  /**
   * What is dialed for `host`: a tailnet device's address, or with an exit
   * node any other host as it is, for the node to resolve and send
   * through that device.
   */
  async function targetOf(host: string, signal?: AbortSignal): Promise<string> {
    if (isTailnetAddress(host)) {
      await ensure(signal);
      return host;
    }
    if (!options.exitNode) return requireDevice(host, signal);
    // A host that is not a device has the node's status looked at again
    // right before each dial: a device may have joined since, and the node
    // would otherwise fall back to this machine's own connection the
    // moment the exit node goes.
    const nodeStatus = await statusFor(host, signal);
    const device = deviceAddress(nodeStatus, host);
    if (device) return device;
    const unready = exitNodeUnready(nodeStatus);
    if (unready)
      throw new NetworkRefused(
        `Tailscale (${name}): ${host} was not called, because ${unready} (${options.exitNode}). Calls to the internet go only through the exit node; turn it back on and try again.`,
      );
    return host;
  }

  const dial: Network["dial"] = async (host, port, dialOptions) => {
    const address = await targetOf(host, dialOptions?.signal);
    let stream: Duplex;
    try {
      stream = await localDial(socketPath, address, port, dialOptions?.signal);
    } catch (error) {
      // A call its signal stopped ends with the signal's reason.
      if (dialOptions?.signal?.aborted) throw error;
      const detail =
        error instanceof LocalApiError ? error.message : String(error);
      throw new NetworkRefused(
        address === host && options.exitNode && !isTailnetAddress(host)
          ? `Tailscale (${name}): ${host}:${port} is not reachable through the exit node ${options.exitNode} (${detail}). Check that it is online and still running as an exit node.`
          : `Tailscale (${name}): ${host}:${port} is not reachable (${detail}). Check that the tailnet's access rules let ${options.tags.join(", ")} reach that port, and that the device is online.`,
      );
    }
    open++;
    lastUsed = Date.now();
    stream.once("close", () => {
      open--;
      lastUsed = Date.now();
    });
    return stream;
  };

  return {
    fetch: fetchOver(dial),
    dial,
    // Without an exit node every host reached is a device of the tailnet,
    // which Tailscale encrypts to end to end. With one, only those are:
    // the rest travels the internet past the exit node. A name is known
    // to be a device only from the running node's list of them.
    secures: async (url: URL) => {
      if (!options.exitNode) return true;
      const host = bareHost(url);
      return (
        isTailnetAddress(host) || isTailnetHost(await statusFor(host), host)
      );
    },
    describe: async (signal) => {
      await ensure(signal);
      lastStatus = await currentStatus(signal);
      const self = lastStatus.Self ?? {};
      const unready = options.exitNode
        ? exitNodeUnready(lastStatus)
        : undefined;
      return {
        name: (self.DNSName ?? self.HostName ?? "").replace(/\.$/, ""),
        addresses: self.TailscaleIPs ?? [],
        tags: self.Tags ?? [],
        ...(options.exitNode
          ? {
              exitNode: {
                name: options.exitNode,
                ...(unready ? { unready } : {}),
              },
            }
          : {}),
      };
    },
    close: stop,
    get running() {
      return daemon !== undefined && daemon.exitCode === null;
    },
  };
}

/**
 * The node's environment: this process's, less anything that would send
 * its traffic through a proxy or carry a secret it does not need.
 */
function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "HOME", "TMPDIR", "LANG", "TZ"])
    if (process.env[key] !== undefined) env[key] = process.env[key];
  return env;
}
