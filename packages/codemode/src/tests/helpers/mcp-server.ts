/**
 * MCP servers for tests. One set of handlers answers over three wires: an
 * in-memory transport pair, a fake `fetch` speaking Streamable HTTP, and
 * (in `mcp-stdio-server.mjs`) a real process on stdio.
 */

import type {
  CallToolResult,
  JsonRpcMessage,
  McpTransport,
  Tool,
} from "@earendil-works/pi-mcp";
import { createInMemoryTransportPair } from "@earendil-works/pi-mcp/testing";

/** `${name}` as an entry writes it, built so no linter reads it as a template slip. */
export const placeholder = (name: string) => ["$", "{", name, "}"].join("");

const VERSION = "io.modelcontextprotocol/protocolVersion";
const SUBSCRIPTION = "io.modelcontextprotocol/subscriptionId";

export interface FakeServerOptions {
  tools?: Tool[];
  instructions?: string;
  version?: string;
  /**
   * Speak only the stateless revision (2026-07-28). `exits` also ends the
   * connection on a rejected handshake, as some local servers do.
   */
  stateless?: true | "exits";
  /** Offer resources: what `resources/list` and `resources/read` answer from. */
  resources?: Array<{ uri: string; name: string; text: string }>;
  /** Answers `tools/call`. A promise that never settles holds the call open. */
  call?: (
    name: string,
    args: Record<string, unknown>,
  ) => CallToolResult | Promise<CallToolResult>;
}

/** One open `subscriptions/listen` request, over whichever wire it came. */
interface Listener {
  id: unknown;
  send(message: JsonRpcMessage): void | Promise<void>;
  /** End the stream the way the wire does when a server restarts. */
  drop(): void | Promise<void>;
}

export interface FakeServer {
  options: FakeServerOptions;
  /** Every request and notification received, in order. */
  received: Array<{ method: string; params?: unknown }>;
  /** Connections opened so far. */
  connections: number;
  /** A client transport to a new connection of this server. */
  transport(): McpTransport;
  /** Send a notification to every open connection, or on the stateless revision to every listener. */
  notify(method: string, params?: Record<string, unknown>): Promise<void>;
  /** Accept a `subscriptions/listen` request. Answers how to forget it. */
  listen(listener: Listener): () => void;
  /** End every open `subscriptions/listen` stream, as a restarting server does. */
  dropListeners(): Promise<void>;
  /** Answer one message; undefined for a notification, and for a `subscriptions/listen` it accepts. */
  handle(message: JsonRpcMessage): Promise<JsonRpcMessage | undefined>;
}

function isListen(
  message: JsonRpcMessage,
): message is JsonRpcMessage & { id: string | number } {
  return "method" in message && message.method === "subscriptions/listen";
}

export function fakeServer(options: FakeServerOptions = {}): FakeServer {
  const open = new Set<McpTransport>();
  const listeners = new Set<Listener>();
  const tell = (listener: Listener, method: string, params?: object) =>
    listener.send({
      jsonrpc: "2.0",
      method,
      params: { ...params, _meta: { [SUBSCRIPTION]: listener.id } },
    });
  const server: FakeServer = {
    options,
    received: [],
    connections: 0,
    transport() {
      const pair = createInMemoryTransportPair();
      server.connections++;
      open.add(pair.server);
      pair.server.onClose(() => open.delete(pair.server));
      pair.server.onMessage((message) => {
        void server.handle(message).then(async (answer) => {
          if (answer) await pair.server.send(answer).catch(() => undefined);
          else if (isListen(message)) {
            const { id } = message;
            const forget = server.listen({
              id,
              send: (sent) => pair.server.send(sent),
              drop: () =>
                pair.server.send({
                  jsonrpc: "2.0",
                  id,
                  result: { resultType: "complete" },
                }),
            });
            pair.server.onClose(forget);
          }
          if (
            server.options.stateless === "exits" &&
            "method" in message &&
            message.method === "initialize"
          )
            await pair.server.close();
        });
      });
      void pair.server.start();
      return pair.client;
    },
    async notify(method, params) {
      if (server.options.stateless)
        for (const listener of listeners) await tell(listener, method, params);
      else
        for (const transport of open)
          await transport.send({ jsonrpc: "2.0", method, params });
    },
    listen(listener) {
      listeners.add(listener);
      void tell(listener, "notifications/subscriptions/acknowledged", {
        notifications: { toolsListChanged: true },
      });
      return () => listeners.delete(listener);
    },
    async dropListeners() {
      for (const listener of [...listeners]) {
        listeners.delete(listener);
        await listener.drop();
      }
    },
    async handle(message) {
      if (!("method" in message)) return undefined;
      const { method, params } = message as {
        method: string;
        params?: Record<string, unknown>;
      };
      server.received.push({ method, params });
      if (!("id" in message) || message.id === undefined) return undefined;
      const id = message.id;
      const result = (value: unknown): JsonRpcMessage =>
        ({
          jsonrpc: "2.0",
          id,
          result: server.options.stateless
            ? { resultType: "complete", ...(value as object) }
            : value,
        }) as JsonRpcMessage;
      const current = server.options;
      const capabilities = {
        ...(current.tools ? { tools: { listChanged: true } } : {}),
        ...(current.resources ? { resources: {} } : {}),
      };
      const meta = params?._meta as Record<string, unknown> | undefined;
      if (current.stateless && meta?.[VERSION] !== "2026-07-28")
        return {
          jsonrpc: "2.0",
          id,
          error: {
            code: -32022,
            message: "Unsupported protocol version",
            data: { supported: ["2026-07-28"] },
          },
        } as JsonRpcMessage;
      if (current.stateless && method === "server/discover")
        return result({
          supportedVersions: ["2026-07-28"],
          capabilities,
          ttlMs: 0,
          cacheScope: "private",
        });
      if (current.stateless && method === "subscriptions/listen")
        return undefined;
      switch (method) {
        case "initialize":
          return result({
            protocolVersion:
              (params?.protocolVersion as string) ?? "2025-06-18",
            capabilities,
            serverInfo: { name: "fake", version: current.version ?? "1.2.3" },
            ...(current.instructions
              ? { instructions: current.instructions }
              : {}),
          });
        case "ping":
          return result({});
        case "tools/list":
          return result({ tools: current.tools ?? [] });
        case "tools/call":
          return result(
            await (current.call?.(
              params?.name as string,
              (params?.arguments ?? {}) as Record<string, unknown>,
            ) ?? { content: [{ type: "text", text: "ok" }] }),
          );
        case "resources/list":
          return result({
            resources: (current.resources ?? []).map(({ uri, name }) => ({
              uri,
              name,
            })),
            _meta: { internal: true },
          });
        case "resources/read": {
          const found = (current.resources ?? []).find(
            (resource) => resource.uri === params?.uri,
          );
          if (!found)
            return {
              jsonrpc: "2.0",
              id,
              error: { code: -32002, message: "Resource not found" },
            } as JsonRpcMessage;
          return result({
            contents: [{ uri: found.uri, text: found.text }],
            ...(current.stateless ? { ttlMs: 0, cacheScope: "private" } : {}),
          });
        }
        default:
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Method not found: ${method}` },
          } as JsonRpcMessage;
      }
    },
  };
  return server;
}

/**
 * A `fetch` that is this server over Streamable HTTP at `url`, answering
 * each POST with one JSON response, and an accepted `subscriptions/listen`
 * with an event stream. `authorize` sees every request first: a Response it
 * returns (a 401, say) is the answer.
 */
export function fakeHttp(
  server: FakeServer,
  url: string,
  authorize?: (request: Request) => Response | undefined,
): (input: string | URL | Request, init?: RequestInit) => Promise<Response> {
  return async (input, init) => {
    const request = new Request(input as string | URL, init);
    if (new URL(request.url).href !== new URL(url).href)
      return new Response("not found", { status: 404 });
    const refused = authorize?.(request);
    if (refused) return refused;
    if (request.method === "GET") return new Response(null, { status: 405 });
    if (request.method === "DELETE") return new Response(null, { status: 200 });
    const message = JSON.parse(await request.text()) as JsonRpcMessage;
    const answer = await server.handle(message);
    if (!answer && isListen(message)) {
      let forget: (() => void) | undefined;
      const events = new ReadableStream<Uint8Array>({
        start(stream) {
          forget = server.listen({
            id: message.id,
            send: (sent) =>
              stream.enqueue(
                new TextEncoder().encode(`data: ${JSON.stringify(sent)}\n\n`),
              ),
            drop: () => stream.close(),
          });
        },
        cancel: () => forget?.(),
      });
      return new Response(events, {
        headers: { "content-type": "text/event-stream" },
      });
    }
    if (!answer) return new Response(null, { status: 202 });
    return new Response(JSON.stringify(answer), {
      headers: { "content-type": "application/json" },
    });
  };
}
