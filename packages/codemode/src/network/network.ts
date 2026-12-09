/**
 * The one way out. Every request an action makes, and every connection it
 * opens, goes through the `Network` its connection names, so the host
 * chooses where a connection's traffic goes and sees all of it.
 *
 * A connection names its network in `network`, which the host sets, never
 * the plugin, the way it sets `owner`. A connection that names none uses
 * the host's `internet` network, which by default is this process's own
 * `fetch` and `net.connect`. A name the host has not configured refuses
 * the call: traffic meant for a private network never falls back to the
 * internet.
 *
 * Core knows nothing of any particular network. A driver (Tailscale is the
 * first, in `@shiftlabs/codemode-tailscale`) is a value of this interface
 * that the host passes in `networks`.
 */

import { connect } from "node:net";
import type { Duplex } from "node:stream";

export interface DialOptions {
  /** Aborting gives up on a connection still being opened. */
  signal?: AbortSignal;
}

export interface Network {
  /** HTTP through this network. */
  fetch: typeof globalThis.fetch;
  /**
   * A TCP stream to `host:port` through this network, for a protocol that
   * is not HTTP, such as a database's.
   */
  dial(host: string, port: number, options?: DialOptions): Promise<Duplex>;
  /**
   * Whether this network itself encrypts and authenticates the connection
   * to `url`'s host, so a plain http request to it is safe. The credential
   * transport sends plain http only to such a host or to this machine,
   * signed or not. A network that learns its hosts by starting, such as a
   * tailnet node, answers once it has looked. Absent: never.
   */
  secures?(url: URL): boolean | Promise<boolean>;
}

/**
 * A network's refusal of a request or connection before anything was
 * sent: the host it names is not one the network reaches, or the network
 * could not start. Its message says why, for the person who can fix it,
 * and it reaches the caller as it is: nothing went out, so no "remote
 * outcome may be unknown" stands in for it.
 */
export class NetworkRefused extends Error {
  override name = "NetworkRefused";
}

/**
 * The network an action goes out through: its call's, or this process's
 * own outside a call the engine dispatched (a plugin's own test calling
 * `execute` directly). An action that opens a connection dials with it.
 */
export function networkOf(ctx: { network?: Network }): Network {
  return ctx.network ?? defaultInternet;
}

/** The `fetch` an action makes a request with: `networkOf(ctx).fetch`. */
export function networkFetch(ctx: {
  network?: Network;
}): typeof globalThis.fetch {
  return networkOf(ctx).fetch;
}

/** The network a connection that names none goes through. */
export const DEFAULT_NETWORK = "internet";

/**
 * This process's own way out: the global `fetch`, read at each call so a
 * host that wraps it (to count or to log requests) still sees every
 * request, and `net.connect`.
 */
export function internet(): Network {
  const fetch = (...[input, init]: Parameters<typeof globalThis.fetch>) =>
    globalThis.fetch(input, init);
  return {
    // Bun's `fetch` type carries `preconnect`; pass the global's through.
    fetch: Object.assign(fetch, {
      preconnect: (url: string | URL) => globalThis.fetch.preconnect?.(url),
    }),
    dial: (host, port, options) => dialDirect(host, port, options),
  };
}

function dialDirect(
  host: string,
  port: number,
  options: DialOptions = {},
): Promise<Duplex> {
  const { signal } = options;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Dial aborted"));
      return;
    }
    const socket = connect({ host, port });
    const onAbort = () => {
      socket.destroy();
      reject(signal?.reason ?? new Error("Dial aborted"));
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

/**
 * The network a connection's traffic goes through: the one it names, or
 * the host's `internet` network, or this process's own when the host
 * configured none. Refuses a name the host has not configured.
 */
export function connectionNetwork(
  networks: Readonly<Record<string, Network>> | undefined,
  connection: { name: string; network?: string },
): Network {
  const name = connection.network ?? DEFAULT_NETWORK;
  if (networks && Object.hasOwn(networks, name)) return networks[name];
  if (name === DEFAULT_NETWORK) return defaultInternet;
  throw new Error(
    `Connection "${connection.name}" goes through network "${name}", which this host has not configured`,
  );
}

const defaultInternet = internet();
