import { setTimeout as sleep } from "node:timers/promises";
import type {
  AuthProvider,
  CallToolResult,
  ListResourcesResult,
  ListResourceTemplatesResult,
  McpClient,
  McpRequestOptions,
  McpTransport,
  ReadResourceResult,
  Tool,
} from "@earendil-works/pi-mcp";
import {
  createMcpAuthProvider,
  type McpCredentials,
  signInRequired,
  usesOAuth,
} from "./auth.js";
import type { McpServer } from "./config.js";
import { isMcpServerError, McpServerError } from "./errors.js";
import type { McpResolvedServer } from "./values.js";

/**
 * `disconnected`: the connection dropped (a stdio server exited, say); the
 * next call reconnects. `needs_sign_in`: the server refused the credential.
 */
export type McpSessionState =
  | "idle"
  | "connecting"
  | "connected"
  | "disconnected"
  | "needs_sign_in"
  | "failed"
  | "closed";

/** What a transport is built from: one server's entry, filled for one identity. */
export type McpTransportRequest = McpResolvedServer & {
  /** The server's configuration key. */
  server: string;
  /** Supplies and renews the bearer of an HTTP server signed in to with OAuth. */
  authProvider?: AuthProvider;
  /** Receives a stdio server's stderr as it arrives. */
  onStderr?: (chunk: string) => void;
};

export type McpTransportFactory = (
  request: McpTransportRequest,
) => McpTransport | Promise<McpTransport>;

/** What a connected server reported, for the manager to cache and compare. */
export interface McpServerReport {
  tools: Tool[];
  resources: boolean;
  instructions?: string;
  version?: string;
}

export type McpModule = typeof import("@earendil-works/pi-mcp");

const DEFAULT_TIMEOUT_SECONDS = 60;
const STDERR_TAIL_CHARS = 2_000;
/** Delays between attempts to connect to an HTTP server that failed transiently. */
const CONNECT_RETRY_DELAYS_MS = [250, 1_000];
/** Waits before a dropped change stream is opened again: doubled from the first up to the last. */
const LISTEN_RETRY_MS = { first: 1_000, last: 60_000 };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Why a connect failed. When a server rejects the handshake, how it then
 * failed on the stateless revision, by asking for sign-in or being busy, is
 * inside the error of the handshake.
 */
export function connectCause(mcp: McpModule, error: unknown): unknown {
  return error instanceof mcp.McpInitializeRejectedError
    ? error.discoverError
    : error;
}

/**
 * One connection to one server for one identity. It connects on first use,
 * reconnects when a call finds the connection gone, and never repeats a
 * tool call that may have run.
 */
export class McpSession {
  readonly server: McpServer;
  state: McpSessionState = "idle";
  /** Why the last connect failed. */
  error: string | undefined;
  report: McpServerReport | undefined;
  /** When a call last used the session, for closing idle ones. */
  lastUsed = Date.now();
  /** Calls in flight; a session with any is not idle. */
  active = 0;
  private client: McpClient | undefined;
  /** Clients a call set aside after the server forgot their session, still to be closed. */
  private readonly detached = new Set<McpClient>();
  private opening: Promise<McpClient> | undefined;
  /** Aborted by `close()`; cancels a connect in progress, including its waits. */
  private readonly shutdown = new AbortController();
  private stderrTail = "";
  /** The entry's protocol, or the stateless revision once only that has worked. */
  private protocol: McpServer["config"]["protocol"];
  private credentials: McpCredentials;
  private readonly authProvider: AuthProvider | undefined;

  constructor(
    private readonly options: {
      mcp: McpModule;
      server: McpServer;
      resolved: McpResolvedServer;
      credentials: McpCredentials;
      createTransport: McpTransportFactory;
      client: { name: string; version: string };
      signInHint: string;
      connectTimeoutMs: number;
      fetch?: typeof globalThis.fetch;
      /** Awaited after every connect and tool-list change, with what the server reports. */
      onReport: (report: McpServerReport) => Promise<void>;
      onState: (session: McpSession) => void;
      /** A log message the server sent (`notifications/message`). */
      onLog: (params: unknown) => void;
      onStderr: (chunk: string) => void;
      /**
       * A fault no request answers for: a message the server sent that is
       * not JSON-RPC or is too large, a stream that could not be resumed.
       */
      onFault: (error: Error) => void;
    },
  ) {
    this.server = options.server;
    this.credentials = options.credentials;
    this.protocol = options.server.config.protocol;
    this.authProvider = usesOAuth(options.server)
      ? createMcpAuthProvider({
          server: options.server,
          credentials: () => this.credentials,
          signInHint: options.signInHint,
          fetch: options.fetch,
        })
      : undefined;
  }

  private get closed(): boolean {
    return this.shutdown.signal.aborted;
  }

  private get timeoutMs(): number {
    return (this.server.config.timeout ?? DEFAULT_TIMEOUT_SECONDS) * 1000;
  }

  /** The connection later requests read their token through: the latest caller's. */
  use(credentials: McpCredentials): void {
    this.credentials = credentials;
    this.lastUsed = Date.now();
  }

  private setState(state: McpSessionState, error?: string): void {
    this.state = state;
    this.error = error;
    this.options.onState(this);
  }

  private shutDown(): McpServerError {
    return new McpServerError(
      "closed",
      `MCP server "${this.server.name}" is shut down`,
      { server: this.server.name },
    );
  }

  /** The connected client, connecting first when there is none. */
  connect(): Promise<McpClient> {
    if (this.closed) return Promise.reject(this.shutDown());
    if (this.client?.connectionState === "connected")
      return Promise.resolve(this.client);
    this.opening ??= this.open().finally(() => {
      this.opening = undefined;
    });
    return this.opening;
  }

  callTool(
    name: string,
    args: Record<string, unknown>,
    options: McpRequestOptions,
  ): Promise<CallToolResult> {
    return this.request((client) => client.callTool(name, args, options));
  }

  readResource(
    uri: string,
    options: McpRequestOptions,
  ): Promise<ReadResourceResult> {
    return this.request((client) => client.readResource(uri, options), true);
  }

  resourcesPage(
    cursor: string | undefined,
    options: McpRequestOptions,
  ): Promise<ListResourcesResult> {
    return this.request(
      (client) => client.listResourcesPage(cursor, options),
      true,
    );
  }

  /** A server that does not implement `resources/templates/list` has no templates. */
  resourceTemplatesPage(
    cursor: string | undefined,
    options: McpRequestOptions,
  ): Promise<ListResourceTemplatesResult> {
    const { McpError, JSON_RPC_ERROR_CODES } = this.options.mcp;
    return this.request(async (client) => {
      try {
        return await client.listResourceTemplatesPage(cursor, options);
      } catch (error) {
        if (
          error instanceof McpError &&
          error.code === JSON_RPC_ERROR_CODES.methodNotFound
        )
          return { resourceTemplates: [] };
        throw error;
      }
    }, true);
  }

  /** Read the tool list again and report it. */
  async refresh(): Promise<McpServerReport> {
    const client = await this.connect();
    return this.describe(client);
  }

  /**
   * Run a request, reconnecting when needed. `readOnly` requests are tried
   * once more after a transient HTTP error; tool calls are not, since they
   * may have run.
   */
  private async request<T>(
    run: (client: McpClient) => Promise<T>,
    readOnly = false,
  ): Promise<T> {
    const { McpHttpError, McpSessionExpiredError } = this.options.mcp;
    this.active++;
    try {
      for (let attempt = 1; ; attempt++) {
        const client = await this.connect();
        try {
          return await run(client);
        } catch (error) {
          if (
            readOnly &&
            attempt === 1 &&
            error instanceof McpHttpError &&
            this.transient(error)
          ) {
            await sleep(CONNECT_RETRY_DELAYS_MS[0]);
            continue;
          }
          if (error instanceof McpSessionExpiredError && attempt === 1) {
            // The server no longer knows the session (a restart, a deploy), so
            // it did not run the request. Try once on a new session. The old
            // client is set aside, not closed: closing would fail its other
            // calls in flight, which get the same answer and retry this way.
            if (this.client === client) {
              this.client = undefined;
              this.detached.add(client);
            }
            continue;
          }
          const refused = this.refusal(error);
          if (!refused) throw this.unanswered(error) ?? error;
          await this.drop(client);
          this.setState("needs_sign_in");
          throw refused;
        }
      }
    } finally {
      this.active--;
      this.lastUsed = Date.now();
    }
  }

  /** Network failures and overloaded or restarting servers, worth another attempt. */
  private transient(error: unknown): boolean {
    const { McpHttpError } = this.options.mcp;
    if (error instanceof McpHttpError)
      return (
        error.status === 408 ||
        error.status === 429 ||
        (error.status >= 500 && error.status !== 501)
      );
    return error instanceof TypeError;
  }

  /** The sign-in error a credential refusal becomes, or undefined for any other failure. */
  private refusal(error: unknown): McpServerError | undefined {
    const { mcp } = this.options;
    const cause = connectCause(mcp, error);
    if (isMcpServerError(cause) && cause.code === "reconnect_required")
      return cause;
    if (!(cause instanceof mcp.McpAuthRequiredError)) return undefined;
    return this.authProvider
      ? signInRequired(this.server.name, this.options.signInHint)
      : new McpServerError(
          "reconnect_required",
          `MCP server "${this.server.name}" refused the credentials its entry sends (HTTP 401).`,
          { server: this.server.name },
        );
  }

  /**
   * A request the server never answered, as an error that names the server
   * and, for one that dropped the connection, what it last printed.
   * Undefined for any other failure.
   */
  private unanswered(error: unknown): McpServerError | undefined {
    const { McpConnectionClosedError, McpTimeoutError } = this.options.mcp;
    const name = this.server.name;
    if (error instanceof McpTimeoutError)
      return new McpServerError(
        "timed_out",
        `MCP server "${name}" did not answer within ${error.timeoutMs / 1000} s`,
        { server: name, cause: error },
      );
    if (!(error instanceof McpConnectionClosedError)) return undefined;
    if (this.closed) return this.shutDown();
    const tail = this.stderrTail.trim();
    return new McpServerError(
      "closed",
      `MCP server "${name}" closed the connection before it answered${tail ? `:\n${tail}` : ""}`,
      { server: name, cause: error },
    );
  }

  private async drop(client: McpClient): Promise<void> {
    if (this.client === client) this.client = undefined;
    await client.close().catch(() => undefined);
  }

  private async open(): Promise<McpClient> {
    this.setState("connecting");
    const retries =
      this.options.resolved.kind === "http" ? CONNECT_RETRY_DELAYS_MS : [];
    for (let attempt = 0; ; attempt++) {
      this.stderrTail = "";
      try {
        return await this.connectEitherWay();
      } catch (error) {
        const delay = retries[attempt];
        if (
          this.closed ||
          delay === undefined ||
          !this.transient(connectCause(this.options.mcp, error))
        )
          throw this.connectFailed(error);
        await sleep(delay, undefined, { signal: this.shutdown.signal }).catch(
          () => undefined,
        );
        if (this.closed) throw this.connectFailed(error);
      }
    }
  }

  /**
   * Whether a failed connect is one to make again on a new process: a local
   * server rejected the handshake, and some that speak only the stateless
   * revision exit then, or answer nothing more on that process.
   */
  private startsAgain(error: unknown): boolean {
    const { mcp, resolved } = this.options;
    return (
      resolved.kind === "stdio" &&
      !this.closed &&
      error instanceof mcp.McpInitializeRejectedError
    );
  }

  /**
   * Connect, starting a local server a second time when it may need that. A
   * second failure is not reported: the server's own reason for rejecting
   * the handshake is.
   */
  private async connectEitherWay(): Promise<McpClient> {
    const { mcp } = this.options;
    try {
      return await this.connectOnce(this.protocol);
    } catch (error) {
      if (!this.startsAgain(error)) throw error;
      const tail = this.stderrTail;
      this.stderrTail = "";
      try {
        const client = await this.connectOnce(mcp.STATELESS_PROTOCOL_VERSION);
        this.protocol = mcp.STATELESS_PROTOCOL_VERSION;
        return client;
      } catch {
        this.stderrTail = tail;
        throw error;
      }
    }
  }

  private async connectOnce(
    protocol: McpServer["config"]["protocol"],
  ): Promise<McpClient> {
    const { options } = this;
    const client = new options.mcp.McpClient({
      name: options.client.name,
      version: options.client.version,
      requestTimeoutMs: this.timeoutMs,
      protocol,
    });
    client.onNotification("notifications/message", (params) =>
      options.onLog(params),
    );
    // The client drops an error nobody listens for. Those of a connect are
    // held until it settles: a server that is started again on a new process
    // leaves faults of the old one, such as a write to it after it exited.
    let held: Error[] | undefined = [];
    client.onError((error) => {
      if (held) held.push(error);
      else options.onFault(error);
    });
    const releaseFaults = () => {
      const faults = held ?? [];
      held = undefined;
      for (const fault of faults) options.onFault(fault);
    };
    // Closing the client fails its pending requests and closes the transport.
    // Kept once: a second `close()` returns before the first has finished.
    let closing: Promise<void> | undefined;
    const closeClient = () => {
      closing ??= client.close().catch(() => undefined);
      return closing;
    };
    this.shutdown.signal.addEventListener("abort", closeClient, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void closeClient();
    }, options.connectTimeoutMs);
    try {
      const transport = await options.createTransport({
        ...options.resolved,
        server: this.server.name,
        ...(this.authProvider ? { authProvider: this.authProvider } : {}),
        onStderr: (chunk) => {
          this.stderrTail = (this.stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
          options.onStderr(chunk);
        },
      });
      await client.connect(transport);
      client.onNotification("notifications/tools/list_changed", () => {
        void this.describe(client).catch(() => undefined);
      });
      client.onClose(() => {
        if (this.client !== client) return;
        this.client = undefined;
        if (!this.closed) this.setState("disconnected");
      });
      // Asked for before the list is read, so a change in between is heard.
      void this.listenForChanges(client);
      await this.describe(client);
      if (this.closed) throw new Error("shut down while connecting");
      if (client.connectionState !== "connected")
        throw new Error("connection closed during setup");
      this.client = client;
      this.setState("connected");
      releaseFaults();
      return client;
    } catch (error) {
      const failure = timedOut
        ? new Error(
            `no answer within ${Math.round(options.connectTimeoutMs / 1000)} s`,
          )
        : error;
      if (!this.startsAgain(failure)) releaseFaults();
      await closeClient();
      throw failure;
    } finally {
      clearTimeout(timer);
      this.shutdown.signal.removeEventListener("abort", closeClient);
    }
  }

  /**
   * Keep a stream open for tool-list changes on the stateless revision,
   * where a server announces them only to a client that asked. A stream that
   * drops is opened again and the list read once more, for what was missed.
   * A server that refuses it costs nothing but news: the list is read on
   * every connect. Never rejects.
   */
  private async listenForChanges(client: McpClient): Promise<void> {
    const { mcp } = this.options;
    if (
      client.protocolVersion !== mcp.STATELESS_PROTOCOL_VERSION ||
      !client.serverCapabilities?.tools?.listChanged
    )
      return;
    let opened = false;
    let wait = LISTEN_RETRY_MS.first;
    while (!this.closed && client.connectionState === "connected") {
      const since = Date.now();
      try {
        const stream = await client.listen({ toolsListChanged: true });
        if (!stream.notifications.toolsListChanged) {
          stream.close();
          await stream.closed;
          return;
        }
        if (opened) void this.describe(client).catch(() => undefined);
        opened = true;
        // However an open stream ends, it is opened again.
        await stream.closed.catch(() => undefined);
      } catch (error) {
        // Over HTTP, a stream that breaks before it is accepted is reported
        // as an internal error of the server.
        const broken =
          error instanceof mcp.McpError &&
          error.code === mcp.JSON_RPC_ERROR_CODES.internalError;
        if (!broken && !this.transient(error)) return;
      }
      if (Date.now() - since > LISTEN_RETRY_MS.last)
        wait = LISTEN_RETRY_MS.first;
      await sleep(wait, undefined, {
        ref: false,
        signal: this.shutdown.signal,
      }).catch(() => undefined);
      wait = Math.min(wait * 2, LISTEN_RETRY_MS.last);
    }
  }

  /** What the server offers now. A server without the tools capability does not answer `tools/list`. */
  private async describe(client: McpClient): Promise<McpServerReport> {
    const tools = client.serverCapabilities?.tools
      ? await client.listTools()
      : [];
    const instructions = client.instructions?.trim();
    const report: McpServerReport = {
      tools,
      resources: client.serverCapabilities?.resources !== undefined,
      ...(instructions ? { instructions } : {}),
      ...(client.serverInfo?.version
        ? { version: client.serverInfo.version }
        : {}),
    };
    this.report = report;
    await this.options.onReport(report);
    return report;
  }

  private connectFailed(error: unknown): Error {
    const name = this.server.name;
    if (this.closed) {
      this.setState("closed");
      return this.shutDown();
    }
    const refused = this.refusal(error);
    if (refused) {
      this.setState("needs_sign_in");
      return refused;
    }
    const tail = this.stderrTail.trim();
    const reason = tail
      ? `${errorMessage(error)}\n${tail}`
      : errorMessage(error);
    this.setState("failed", reason);
    return new McpServerError(
      "connect_failed",
      `MCP server "${name}" failed to connect: ${reason}`,
      { server: name, cause: error },
    );
  }

  /** End the connection, and with it a stdio server's process. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.shutdown.abort();
    await this.opening?.catch(() => undefined);
    const clients = [...this.detached, ...(this.client ? [this.client] : [])];
    this.client = undefined;
    this.detached.clear();
    await Promise.all(
      clients.map((client) => client.close().catch(() => undefined)),
    );
    this.setState("closed");
  }
}
