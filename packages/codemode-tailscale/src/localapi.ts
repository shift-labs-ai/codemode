/**
 * tailscaled's LocalAPI, spoken over its Unix socket. Nothing here opens
 * a TCP port: the socket is a file in a folder only this process's user
 * may enter, so no other user on the machine can drive the node or use
 * its connections.
 *
 * Three calls are used: `status`, to know the node is up and which
 * devices the tailnet has; `logout`, when the node stops; and
 * `localDial`, which asks the node for a TCP stream to a device. The dial
 * is the one `tailscale nc` makes: an HTTP upgrade to `ts-dial` that
 * hands the socket over as the stream once it answers 101.
 */

import { connect, type Socket } from "node:net";

/** The host name tailscaled's own clients put in LocalAPI requests. */
const LOCALAPI_HOST = "local-tailscaled.sock";
const MAX_HEADER_BYTES = 64 * 1024;

export interface PeerStatus {
  ID?: string;
  DNSName?: string;
  HostName?: string;
  TailscaleIPs?: string[];
  Online?: boolean;
  /** Whether this peer offers itself as an exit node. */
  ExitNodeOption?: boolean;
  /** Whether this node uses this peer as its exit node now. */
  ExitNode?: boolean;
  /** The tags the tailnet gave the device. */
  Tags?: string[];
}

export interface NodeStatus {
  BackendState?: string;
  Self?: PeerStatus;
  Peer?: Record<string, PeerStatus>;
  MagicDNSSuffix?: string;
  CurrentTailnet?: { MagicDNSSuffix?: string } | null;
  /** The exit node this node is set to use, when one is set. */
  ExitNodeStatus?: { ID?: string; Online?: boolean } | null;
}

/** A LocalAPI refusal: the node answered, with this status and text. */
export class LocalApiError extends Error {
  override name = "LocalApiError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** `promise`, or the signal's reason as soon as it stops the caller. */
export function untilAborted<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted)
    return Promise.reject(signal.reason ?? new Error("aborted"));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error("aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function open(socketPath: string, signal?: AbortSignal): Promise<Socket> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("aborted"));
      return;
    }
    const socket = connect({ path: socketPath });
    const onAbort = () => {
      socket.destroy();
      reject(signal?.reason ?? new Error("aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    socket.once("connect", () => {
      signal?.removeEventListener("abort", onAbort);
      resolve(socket);
    });
    socket.once("error", (error) => {
      signal?.removeEventListener("abort", onAbort);
      reject(error);
    });
  });
}

interface Head {
  status: number;
  headers: Map<string, string>;
  /** Bytes that arrived after the header, which belong to the body or stream. */
  rest: Buffer;
}

/** Read an HTTP/1.1 response head off `socket`, keeping what follows it. */
function readHead(socket: Socket): Promise<Head> {
  return new Promise((resolve, reject) => {
    let buffered = Buffer.alloc(0);
    const cleanup = () => {
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("end", onEnd);
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onEnd = () => {
      cleanup();
      reject(new Error("tailscaled closed the connection before answering"));
    };
    const onData = (chunk: Buffer) => {
      buffered = Buffer.concat([buffered, chunk]);
      const end = buffered.indexOf("\r\n\r\n");
      if (end === -1) {
        if (buffered.length > MAX_HEADER_BYTES) {
          cleanup();
          socket.destroy();
          reject(new Error("tailscaled answered with an oversized header"));
        }
        return;
      }
      cleanup();
      socket.pause();
      const [statusLine, ...lines] = buffered
        .subarray(0, end)
        .toString("latin1")
        .split("\r\n");
      const status = Number(statusLine.split(" ")[1]);
      const headers = new Map<string, string>();
      for (const line of lines) {
        const colon = line.indexOf(":");
        if (colon > 0)
          headers.set(
            line.slice(0, colon).trim().toLowerCase(),
            line.slice(colon + 1).trim(),
          );
      }
      resolve({ status, headers, rest: buffered.subarray(end + 4) });
    };
    socket.on("data", onData);
    socket.once("error", onError);
    socket.once("end", onEnd);
  });
}

function request(
  socket: Socket,
  method: string,
  path: string,
  headers: Record<string, string> = {},
): void {
  const lines = [
    `${method} ${path} HTTP/1.1`,
    `Host: ${LOCALAPI_HOST}`,
    // tailscaled refuses LocalAPI calls that look like they came from a
    // browser; this is how its own CLI says it is not one.
    "Sec-Tailscale: localapi",
    ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`),
    "",
    "",
  ];
  socket.write(lines.join("\r\n"));
}

/**
 * Read a whole non-upgraded response body: by Content-Length, or, as
 * tailscaled answers most calls, chunked; otherwise to the end.
 */
async function readBody(socket: Socket, head: Head): Promise<string> {
  const length = Number(head.headers.get("content-length"));
  const chunked = /chunked/i.test(head.headers.get("transfer-encoding") ?? "");
  let buffered = head.rest;
  const done = (): boolean =>
    chunked
      ? dechunk(buffered) !== undefined
      : Number.isFinite(length) && buffered.length >= length;
  if (!done()) {
    socket.resume();
    await new Promise<void>((resolve, reject) => {
      socket.on("data", (chunk: Buffer) => {
        buffered = Buffer.concat([buffered, chunk]);
        // A malformed chunk fails this read, not the process.
        try {
          if (done()) resolve();
        } catch (error) {
          reject(error);
        }
      });
      socket.once("end", () => resolve());
      socket.once("error", reject);
    });
  }
  const body = chunked
    ? (dechunk(buffered) ?? Buffer.alloc(0))
    : Number.isFinite(length)
      ? buffered.subarray(0, length)
      : buffered;
  return body.toString("utf8");
}

/** A chunked body decoded, or undefined while its last chunk has not arrived. */
function dechunk(data: Buffer): Buffer | undefined {
  const parts: Buffer[] = [];
  let at = 0;
  for (;;) {
    const lineEnd = data.indexOf("\r\n", at);
    if (lineEnd === -1) return undefined;
    const size = Number.parseInt(
      data.subarray(at, lineEnd).toString("latin1").split(";")[0],
      16,
    );
    if (!Number.isFinite(size))
      throw new Error("tailscaled sent a malformed chunk");
    if (size === 0) return Buffer.concat(parts);
    const start = lineEnd + 2;
    if (data.length < start + size + 2) return undefined;
    parts.push(data.subarray(start, start + size));
    at = start + size + 2;
  }
}

/**
 * `exchange` on a new connection to the node, which is closed when the
 * exchange fails. A call whose signal stops it stops at once, with the
 * signal's reason, whatever the node has yet to answer.
 */
async function over<T>(
  socketPath: string,
  signal: AbortSignal | undefined,
  exchange: (socket: Socket) => Promise<T>,
): Promise<T> {
  const socket = await open(socketPath, signal);
  try {
    return await untilAborted(exchange(socket), signal);
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

/** One LocalAPI call that answers JSON. */
function call<T>(
  socketPath: string,
  method: string,
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  return over(socketPath, signal, async (socket) => {
    try {
      request(socket, method, path, {
        Connection: "close",
        "Content-Length": "0",
      });
      const head = await readHead(socket);
      const body = await readBody(socket, head);
      if (head.status < 200 || head.status >= 300)
        throw new LocalApiError(head.status, body.trim());
      return (body ? JSON.parse(body) : undefined) as T;
    } finally {
      socket.destroy();
    }
  });
}

/** The node's status: an answer that is not a JSON object rejects. */
export async function status(
  socketPath: string,
  signal?: AbortSignal,
): Promise<NodeStatus> {
  const answer = await call<unknown>(
    socketPath,
    "GET",
    "/localapi/v0/status",
    signal,
  );
  if (!answer || typeof answer !== "object" || Array.isArray(answer))
    throw new Error("tailscaled answered no status");
  return answer as NodeStatus;
}

export async function logout(
  socketPath: string,
  signal?: AbortSignal,
): Promise<void> {
  await call(socketPath, "POST", "/localapi/v0/logout", signal);
}

/**
 * A TCP stream to `host:port` through the node. Answers the socket to
 * tailscaled itself, which carries the stream once the node has dialed.
 */
export function localDial(
  socketPath: string,
  host: string,
  port: number,
  signal?: AbortSignal,
): Promise<Socket> {
  return over(socketPath, signal, async (socket) => {
    request(socket, "POST", "/localapi/v0/dial", {
      Upgrade: "ts-dial",
      Connection: "upgrade",
      "Dial-Host": host,
      "Dial-Port": String(port),
      "Content-Length": "0",
    });
    const head = await readHead(socket);
    if (head.status !== 101) {
      const body = await readBody(socket, head).catch(() => "");
      throw new LocalApiError(head.status, body.trim());
    }
    if (head.rest.length > 0) socket.unshift(head.rest);
    // Neither paused nor flowing, as a socket fresh from `net.connect`:
    // what the device sends first waits for the caller's first read.
    socket.readableFlowing = null;
    return socket;
  });
}
