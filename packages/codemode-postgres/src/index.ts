/**
 * PostgreSQL, through the network the connection names.
 *
 * Every call opens its own connection through the call's network
 * (`networkOf(ctx).dial`), so a host that sends this plugin's traffic
 * through a private network (a tailnet) reaches a database only there,
 * and one on the internet otherwise. The connection is closed when the
 * call ends, or when the run that made it stops.
 *
 * `query` runs one statement in a read-only transaction: the database
 * itself refuses a write, whatever the SQL says. `execute` is the one
 * that may change data, and says so. Every answer is read through a
 * cursor, so a call holds at most 1,001 rows however many the statement
 * returns.
 */

import { Duplex } from "node:stream";
import {
  type ActionContext,
  AuthError,
  type CodemodePluginAPI,
  configFlag,
  type Network,
  networkOf,
} from "@shiftlabs/codemode";
import pg from "pg";
import Cursor from "pg-cursor";
import * as t from "typebox";

/** A socket `pg` opens by calling `connect(port, host)`, dialed through a network. */
class DialedSocket extends Duplex {
  private inner: Duplex | undefined;
  /** Aborted when this socket is destroyed, so a dial still opening gives up. */
  private readonly dialing = new AbortController();

  constructor(
    private readonly network: Network,
    private readonly signal?: AbortSignal,
  ) {
    super();
  }

  connect(port: number, host: string): this {
    const signal = this.signal
      ? AbortSignal.any([this.signal, this.dialing.signal])
      : this.dialing.signal;
    this.network
      .dial(host, port, { signal })
      .then((inner) => {
        // Ended or destroyed while the dial was opening (the call stopped,
        // pg's connect timeout): the stream is closed, not adopted, and
        // the connect fails now rather than at its timeout.
        if (this.destroyed || this.writableEnded) {
          inner.destroy();
          this.destroy();
          return;
        }
        this.inner = inner;
        inner.on("data", (chunk) => {
          if (!this.push(chunk)) inner.pause();
        });
        inner.once("end", () => this.push(null));
        inner.once("error", (error) => this.destroy(error));
        inner.once("close", () => this.destroy());
        this.emit("connect");
      })
      .catch((error) => this.destroy(error));
    return this;
  }

  override _read(): void {
    this.inner?.resume();
  }

  override _write(
    chunk: Buffer,
    encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    if (!this.inner) callback(new Error("not connected"));
    else this.inner.write(chunk, encoding, callback);
  }

  override _final(callback: (error?: Error | null) => void): void {
    if (this.inner) this.inner.end(callback);
    else callback();
  }

  override _destroy(
    error: Error | null,
    callback: (error?: Error | null) => void,
  ): void {
    this.dialing.abort();
    this.inner?.destroy();
    callback(error);
  }

  setNoDelay(): this {
    return this;
  }
  setKeepAlive(): this {
    return this;
  }
  ref(): this {
    return this;
  }
  unref(): this {
    return this;
  }
}

/** Rows a call hands back at most; past it the answer says it was cut. */
const MAX_ROWS = 1000;

interface Config {
  host?: unknown;
  port?: unknown;
  database?: unknown;
  user?: unknown;
  password?: unknown;
  ssl?: unknown;
}

/**
 * The connection's port: 5432 when absent, else a whole number from 1 to
 * 65535, given as a number or the string a form or variable gives. Anything
 * else is refused before dialing, as a mistyped `ssl` flag is.
 */
function portOf(value: unknown): number {
  if (value === undefined || value === null || value === "") return 5432;
  const port = typeof value === "string" ? Number(value.trim()) : value;
  if (
    typeof port !== "number" ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new AuthError("invalid_credentials");
  return port;
}

async function withClient<T>(
  ctx: ActionContext,
  use: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const config = ctx.connection.config as Config;
  if (typeof config.host !== "string" || !config.host)
    throw new Error("postgres: the connection names no host");
  // `pg` reads a host that starts with "/" as a Unix socket's folder,
  // which is on this machine and reached by no network.
  if (config.host.startsWith("/"))
    throw new Error(
      "postgres: the host is a Unix socket folder, which no network reaches; name the server by its name or address",
    );
  const client = new pg.Client({
    host: config.host,
    port: portOf(config.port),
    database: typeof config.database === "string" ? config.database : undefined,
    user: typeof config.user === "string" ? config.user : undefined,
    password: typeof config.password === "string" ? config.password : undefined,
    // A mistyped flag is refused, never read as "no TLS".
    ssl: configFlag(config.ssl) ? { rejectUnauthorized: true } : false,
    stream: () =>
      new DialedSocket(
        networkOf(ctx),
        ctx.signal,
      ) as unknown as import("node:net").Socket,
    // Past a private network's start (a tailnet node's first sign-in),
    // so its own reason for refusing reaches the caller, not this timeout.
    connectionTimeoutMillis: 90_000,
    statement_timeout: 60_000,
  });
  const stop = () => void client.end().catch(() => {});
  ctx.signal?.addEventListener("abort", stop, { once: true });
  try {
    await client.connect();
    return await use(client);
  } finally {
    ctx.signal?.removeEventListener("abort", stop);
    await client.end().catch(() => {});
  }
}

/**
 * Runs one statement and answers its columns and at most `MAX_ROWS` rows.
 *
 * The statement runs through a cursor that asks the server for one row
 * past the limit, so this process never holds more than that, however
 * many rows the statement returns; the rest stay unread on the server
 * and are dropped when the cursor closes. Past the limit the row count
 * is unknown, so the answer gives none and says it was cut.
 *
 * A cursor always travels by the extended protocol, which carries exactly
 * one statement: the server refuses `COMMIT; DELETE …` outright, so
 * `query` runs nothing past its read-only transaction and `execute` runs
 * the one statement its input promises.
 */
async function readRows(
  client: pg.Client,
  text: string,
  values: unknown[] = [],
) {
  const cursor = client.query(new Cursor(text, values));
  // A failed read has already ended the cursor's exchange (it sent its
  // own Sync), so only a read that succeeded closes the cursor.
  const { rows, result } = await new Promise<{
    rows: Record<string, unknown>[];
    result: pg.QueryResult;
  }>((resolve, reject) =>
    cursor.read(MAX_ROWS + 1, (error, rows, result) =>
      error ? reject(error) : resolve({ rows, result }),
    ),
  );
  await cursor.close();
  const cut = rows.length > MAX_ROWS;
  return {
    columns: (result.fields ?? []).map((field) => field.name),
    rows: rows.slice(0, MAX_ROWS),
    rowCount: cut ? null : (result.rowCount ?? rows.length),
    ...(cut
      ? { truncated: `first ${MAX_ROWS} rows; the rest were not read` }
      : {}),
  };
}

const Statement = t.Object(
  {
    sql: t.String({
      description: "One SQL statement. Use $1, $2… for values.",
    }),
    params: t.Optional(
      t.Array(t.Unknown(), { description: "The values for $1, $2…" }),
    ),
  },
  { additionalProperties: false },
);

export default function postgres(rl: CodemodePluginAPI) {
  rl.setName("postgres");
  rl.setVersion("0.1.0");
  rl.setConnectionSchema({
    host: {
      type: "string",
      required: true,
      env: "POSTGRES_HOST",
      description: "The database server's name or address",
    },
    port: {
      type: "number",
      required: false,
      env: "POSTGRES_PORT",
      description: "Default: 5432",
    },
    database: {
      type: "string",
      required: true,
      env: "POSTGRES_DATABASE",
      description: "The database to connect to",
    },
    user: {
      type: "string",
      required: true,
      env: "POSTGRES_USER",
      description: "The user to connect as",
    },
    password: {
      type: "string",
      required: true,
      env: "POSTGRES_PASSWORD",
      description: "The user's password",
    },
    ssl: {
      type: "boolean",
      required: false,
      env: "POSTGRES_SSL",
      description: "Require TLS. A tailnet already encrypts the connection.",
    },
  });

  rl.registerAction("tables", {
    access: "read",
    description:
      "List the tables and views the user can see, with their schema.",
    inputSchema: t.Object({}, { additionalProperties: false }),
    execute: (_input, ctx) =>
      withClient(ctx, (client) =>
        readRows(
          client,
          `SELECT table_schema AS schema, table_name AS name, table_type AS type
             FROM information_schema.tables
            WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
            ORDER BY 1, 2`,
        ),
      ),
  });

  rl.registerAction("query", {
    access: "read",
    description:
      "Run one read-only statement and answer its rows, at most 1,000; past that the answer says it was cut and gives no row count. It runs in a read-only transaction, so the database refuses any write.",
    inputSchema: Statement,
    execute: (input, ctx) =>
      withClient(ctx, async (client) => {
        await client.query("BEGIN READ ONLY");
        try {
          return await readRows(client, input.sql, input.params);
        } finally {
          await client.query("ROLLBACK").catch(() => {});
        }
      }),
  });

  rl.registerAction("execute", {
    access: "write",
    hints: { destructive: true },
    description:
      "Run one statement that may change data, and answer its rows and row count. Past 1,000 rows the change still happens in full, but the answer holds the first 1,000, says it was cut and gives no row count. Several statements in one call are refused.",
    inputSchema: Statement,
    execute: (input, ctx) =>
      withClient(ctx, (client) => readRows(client, input.sql, input.params)),
  });
}
