/**
 * `fetch` over streams a network dials, for a network that is not this
 * process's own: each request opens its own stream through `dial`, speaks
 * HTTP/1.1 on it (TLS first for https, checked against the URL's name),
 * and closes it with the response. `node:http` does the HTTP, through an
 * agent whose only connection is that stream, so it runs the same under
 * Node and Bun.
 *
 * Redirects are never followed: a 3xx is answered as it is with
 * `redirect: "manual"`, and fails the request otherwise, so a request
 * reaches the host it named and no other.
 */

import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { Duplex } from "node:stream";
import { connect as tlsConnect } from "node:tls";
import type { Network } from "@shiftlabs/codemode";

/** An agent that hands `node:http` one stream already open. */
function agentOver(stream: Duplex, secure: boolean): HttpAgent {
  const Base = secure ? HttpsAgent : HttpAgent;
  const agent = new Base({ keepAlive: false });
  (agent as unknown as { createConnection: unknown }).createConnection = (
    _options: unknown,
    callback?: (error: Error | null, socket: Duplex) => void,
  ) => {
    queueMicrotask(() => callback?.(null, stream));
    return stream;
  };
  return agent;
}

/**
 * A request body's bytes, read as fetch itself reads one: text as UTF-8,
 * a form encoded, a view from its own offset, a stream or a file whole;
 * with the Content-Type the body carries, as fetch sends it (a form's
 * boundary, a typed file's type). Requests through a dialed network are
 * made by actions, which send bounded bodies.
 */
async function requestBody(
  init: RequestInit | undefined,
): Promise<{ bytes: Buffer; type: string | null } | undefined> {
  const body = init?.body;
  if (body === undefined || body === null) return undefined;
  const read = new Response(body);
  // Bun drops the type once the body is read, so it is taken first.
  const type = read.headers.get("content-type");
  return { bytes: Buffer.from(await read.arrayBuffer()), type };
}

/** A URL's host as it is dialed: an IPv6 address without its brackets. */
export function bareHost(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "");
}

/**
 * The headers a request is sent with, as fetch takes them: the call's
 * own when it names any, which replace a Request's whole, else the
 * Request's.
 */
function headersOf(init: RequestInit | undefined, request?: Request): Headers {
  return new Headers(init?.headers ?? request?.headers);
}

/**
 * A `fetch` whose every request goes through `dial`, which decides what
 * the URL's host reaches; the URL's own name stays the TLS server name
 * and the `Host` header.
 */
export function fetchOver(dial: Network["dial"]): typeof globalThis.fetch {
  const fetch = async (
    ...[input, init]: Parameters<typeof globalThis.fetch>
  ): Promise<Response> => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request ? request.url : input.toString());
    if (url.protocol !== "http:" && url.protocol !== "https:")
      throw new TypeError(
        `fetch over a dialed network takes http and https, not ${url.protocol}`,
      );
    const secure = url.protocol === "https:";
    const port = Number(url.port || (secure ? 443 : 80));
    const signal = init?.signal ?? request?.signal ?? undefined;
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const redirect = init?.redirect ?? request?.redirect ?? "follow";
    // A Request already holds its body's Content-Type among its headers.
    const own = await requestBody(init);
    const body =
      own?.bytes ??
      (request?.body ? Buffer.from(await request.arrayBuffer()) : undefined);
    const headers = headersOf(init, request);
    if (own?.type && !headers.has("content-type"))
      headers.set("content-type", own.type);
    if (body && !headers.has("content-length"))
      headers.set("content-length", String(body.length));

    const name = bareHost(url);
    let stream = await dial(name, port, { signal });
    if (secure) {
      const raw = stream;
      stream = await new Promise<Duplex>((done, fail) => {
        // SNI carries names only; a certificate for an address is still
        // checked against it.
        const tls = tlsConnect({
          socket: raw,
          ...(isIP(name) ? { host: name } : { servername: name }),
          ALPNProtocols: ["http/1.1"],
        });
        // A call cancelled during the handshake ends it and the stream.
        const abort = () => {
          tls.destroy();
          raw.destroy();
          fail(signal?.reason ?? new Error("aborted"));
        };
        if (signal?.aborted) return abort();
        signal?.addEventListener("abort", abort, { once: true });
        tls.once("secureConnect", () => {
          signal?.removeEventListener("abort", abort);
          done(tls);
        });
        tls.once("error", (error) => {
          signal?.removeEventListener("abort", abort);
          raw.destroy();
          fail(error);
        });
      });
    }

    return new Promise<Response>((done, fail) => {
      const send = secure ? httpsRequest : httpRequest;
      const req = send(
        {
          method,
          host: url.hostname,
          port,
          path: `${url.pathname}${url.search}`,
          headers: Object.fromEntries(headers),
          agent: agentOver(stream, secure),
          ...(signal ? { signal } : {}),
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const responseHeaders = new Headers();
          for (const [name, value] of Object.entries(res.headers)) {
            if (value === undefined) continue;
            for (const one of Array.isArray(value) ? value : [value])
              responseHeaders.append(name, one);
          }
          if (status >= 300 && status < 400 && redirect !== "manual") {
            res.resume();
            stream.destroy();
            fail(
              new TypeError(
                `${url.origin} answered a redirect, which is not followed`,
              ),
            );
            return;
          }
          const nullBody =
            method === "HEAD" || [101, 204, 205, 304].includes(status);
          // The body is read as the caller reads it: past the one chunk
          // the stream holds, the response pauses until the next read.
          const readable = nullBody
            ? null
            : new ReadableStream<Uint8Array>({
                start(controller) {
                  res.on("data", (chunk: Buffer) => {
                    controller.enqueue(new Uint8Array(chunk));
                    if ((controller.desiredSize ?? 0) <= 0) res.pause();
                  });
                  res.once("end", () => {
                    controller.close();
                    stream.destroy();
                  });
                  res.once("error", (error) => {
                    controller.error(error);
                    stream.destroy();
                  });
                },
                pull() {
                  res.resume();
                },
                cancel() {
                  res.destroy();
                  stream.destroy();
                },
              });
          if (nullBody) {
            res.resume();
            stream.destroy();
          }
          done(
            new Response(readable, {
              status,
              statusText: res.statusMessage ?? "",
              headers: responseHeaders,
            }),
          );
        },
      );
      req.once("error", (error) => {
        stream.destroy();
        fail(error);
      });
      req.end(body);
    });
  };
  return Object.assign(fetch, { preconnect: () => {} });
}
