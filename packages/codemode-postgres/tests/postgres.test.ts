/**
 * The postgres plugin, through the real `pg` client, against a stand-in
 * server that speaks PostgreSQL's wire protocol and records what it is
 * sent, and against a real PostgreSQL (PG_TEST_PORT, a database `orders`
 * with a table `orders`; skipped without one).
 *
 * Pinned here:
 *   - every connection is opened by the network the connection names,
 *     with the host and port it names: never by the process itself;
 *   - a call the engine did not dispatch, which has no network, dials
 *     from this process, as networkFetch fetches from it;
 *   - query answers columns and rows, and runs one statement read-only:
 *     the database refuses a write in it, and a second statement that
 *     would end the read-only transaction first;
 *   - execute changes data, and says how many rows, one statement a
 *     call: it travels as one Parse too, outside any read-only transaction;
 *   - against a real server: five million rows answer their first 1,000
 *     at once, and an INSERT … RETURNING cut at 1,000 still inserts all;
 *   - a network that refuses the dial fails the call with its words;
 *   - query's statement travels as one Parse (the extended protocol),
 *     never as a simple Query that could carry several, between
 *     BEGIN READ ONLY and ROLLBACK;
 *   - an answer holds at most 1,000 rows and says when it was cut, and
 *     the server is asked for one row past that, never for all of them;
 *   - a host that is a Unix socket folder is refused before dialing;
 *   - a port is a whole number from 1 to 65535, as a number or text, and
 *     5432 when absent, null or empty; a mistyped `ssl` flag or port
 *     (0, 65536) is refused before dialing, never read as "no TLS" or
 *     handed to the driver;
 *   - the connection is closed when the call ends, and a stream the
 *     network opens only after the call stopped is closed, not adopted.
 */

import assert from "node:assert/strict";
import { createServer, type Server, type Socket } from "node:net";
import { type Duplex, PassThrough } from "node:stream";
import { after, before, describe, it } from "node:test";
import {
  type ActionContext,
  Codemode,
  createPluginAPI,
  internet,
  type Network,
} from "@shiftlabs/codemode";
import postgres from "../src/index.js";

const port = Number(process.env.PG_TEST_PORT ?? 0);
const live = port > 0;

/**
 * One message as the stand-in server received it: its type, its SQL if
 * it carries any, and the most rows an Execute asked for (0 is all).
 */
interface Received {
  type: string;
  sql?: string;
  maxRows?: number;
}

/** A backend message: its type byte, then its length and body. */
function message(type: string, body: Buffer = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(5);
  head.write(type, 0, "latin1");
  head.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
}

const cstring = (text: string) => Buffer.from(`${text}\0`);
const int16 = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeInt16BE(n);
  return b;
};
const int32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(n);
  return b;
};

/**
 * `SELECT <n>` answers n rows of one text column `n`; `FAIL` is refused
 * with an error; anything else answers none.
 */
function rowsFor(sql: string): Buffer[] {
  if (sql === "FAIL")
    return [
      message(
        "E",
        Buffer.concat([
          cstring("SERROR"),
          cstring("C42601"),
          cstring("Mrefused by the stand-in"),
          Buffer.from([0]),
        ]),
      ),
    ];
  const count = Number(/^SELECT (\d+)$/.exec(sql)?.[1] ?? -1);
  if (count < 0) return [message("C", cstring(sql.split(" ")[0]))];
  const description = message(
    "T",
    Buffer.concat([
      int16(1),
      cstring("n"),
      int32(0),
      int16(0),
      int32(25),
      int16(-1),
      int32(-1),
      int16(0),
    ]),
  );
  const row = message(
    "D",
    Buffer.concat([int16(1), int32(1), Buffer.from("x")]),
  );
  return [
    description,
    ...Array.from({ length: count }, () => row),
    message("C", cstring(`SELECT ${count}`)),
  ];
}

const ready = () => message("Z", Buffer.from("I"));

/**
 * A server that speaks enough of PostgreSQL's protocol for `pg` and its
 * cursors: it signs every client in, answers simple queries, answers each
 * extended-protocol message as it arrives (an Execute sends at most the
 * rows it asks for, then says the portal is suspended), and records each
 * message it is sent, in order. After an error it skips messages until a
 * Sync, as PostgreSQL does.
 */
function standIn(): { server: Server; received: Received[] } {
  const received: Received[] = [];
  const server = createServer((socket: Socket) => {
    let buffered = Buffer.alloc(0);
    let started = false;
    let answer: Buffer[] = [];
    let offset = 0;
    let failed = false;
    socket.on("data", (chunk: Buffer) => {
      buffered = Buffer.concat([buffered, chunk]);
      for (;;) {
        if (!started) {
          if (buffered.length < 4) return;
          const length = buffered.readInt32BE(0);
          if (buffered.length < length) return;
          buffered = buffered.subarray(length);
          started = true;
          received.push({ type: "startup" });
          socket.write(Buffer.concat([message("R", int32(0)), ready()]));
          continue;
        }
        if (buffered.length < 5) return;
        const type = buffered.toString("latin1", 0, 1);
        const length = buffered.readInt32BE(1);
        if (buffered.length < length + 1) return;
        const body = buffered.subarray(5, length + 1);
        buffered = buffered.subarray(length + 1);
        if (type === "Q") {
          const sql = body.toString("utf8", 0, body.indexOf(0));
          received.push({ type, sql });
          socket.write(Buffer.concat([...rowsFor(sql), ready()]));
        } else if (type === "P") {
          const start = body.indexOf(0) + 1;
          const sql = body.toString("utf8", start, body.indexOf(0, start));
          received.push({ type, sql });
          answer = rowsFor(sql);
          offset = 0;
          failed = answer[0][0] === 0x45;
          socket.write(failed ? answer[0] : message("1"));
        } else if (type === "S") {
          received.push({ type });
          failed = false;
          socket.write(ready());
        } else if (type === "X") {
          received.push({ type });
          socket.end();
        } else if (failed) {
          received.push({ type });
        } else if (type === "B") {
          received.push({ type });
          socket.write(message("2"));
        } else if (type === "D") {
          received.push({ type });
          socket.write(answer[0][0] === 0x54 ? answer[0] : message("n"));
        } else if (type === "E") {
          const maxRows = body.readInt32BE(body.indexOf(0) + 1);
          received.push({ type, maxRows });
          const rows = answer.filter((m) => m[0] === 0x44);
          const end =
            maxRows > 0 ? Math.min(offset + maxRows, rows.length) : rows.length;
          const sent = rows.slice(offset, end);
          offset = end;
          socket.write(
            Buffer.concat([
              ...sent,
              end < rows.length ? message("s") : (answer.at(-1) as Buffer),
            ]),
          );
        } else if (type === "C") {
          received.push({ type });
          socket.write(message("3"));
        } else received.push({ type });
      }
    });
    socket.on("error", () => {});
  });
  return { server, received };
}

function recording(base: Network) {
  const dials: string[] = [];
  const network: Network = {
    ...base,
    dial: (host, p, options) => {
      dials.push(`${host}:${p}`);
      return base.dial(host, p, options);
    },
  };
  return { network, dials };
}

function engine(network: Network, at = port) {
  return Codemode.create({
    plugins: [postgres],
    connections: [
      {
        name: "postgres",
        plugin: "postgres",
        network: "db",
        config: {
          host: "127.0.0.1",
          port: at,
          database: "orders",
          user: "postgres",
          password: "test",
        },
      },
    ],
    networks: { db: network },
  });
}

describe("postgres, on the wire", () => {
  let server: Server;
  let received: Received[];
  let at: number;

  before(async () => {
    ({ server, received } = standIn());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    at = (server.address() as { port: number }).port;
  });
  after(() => server.close());

  /** What one call sent, from its sign-in to its close. */
  async function sent(code: string, network: Network = internet()) {
    received.length = 0;
    const rl = engine(network, at);
    try {
      const out = await rl.execute(code);
      return { out, received: [...received] };
    } finally {
      rl.dispose();
    }
  }

  it("opens the connection through the connection's network, at its host and port", async () => {
    const { network, dials } = recording(internet());
    const { out } = await sent("return await postgres.tables()", network);
    assert.equal(out.error, undefined);
    assert.deepEqual(dials, [`127.0.0.1:${at}`]);
  });

  it("sends query's statement as one Parse, never a simple Query, inside a read-only transaction", async () => {
    for (const sql of ["SELECT 1", "COMMIT; DELETE FROM orders"]) {
      const { received: messages } = await sent(
        `return await postgres.query({ sql: ${JSON.stringify(sql)} })`,
      );
      const statements = messages.filter((m) => m.sql !== undefined);
      assert.deepEqual(
        statements,
        [
          { type: "Q", sql: "BEGIN READ ONLY" },
          { type: "P", sql },
          { type: "Q", sql: "ROLLBACK" },
        ],
        sql,
      );
    }
  });

  it("sends execute's statement as one Parse, never a simple Query, with no transaction around it", async () => {
    for (const sql of ["DELETE FROM orders", "COMMIT; DELETE FROM orders"]) {
      const { received: messages } = await sent(
        `return await postgres.execute({ sql: ${JSON.stringify(sql)} })`,
      );
      assert.deepEqual(
        messages.filter((m) => m.sql !== undefined),
        [{ type: "P", sql }],
        sql,
      );
    }
  });

  it("answers at most 1,000 rows, says when it cut the rest, and asks the server for no more than one past that", async () => {
    // Measured inside the run, which works with the whole answer.
    const rows = async (action: string, n: number) => {
      const { out, received: messages } = await sent(
        `const r = await postgres.${action}({ sql: "SELECT ${n}" }); return { rows: r.rows.length, rowCount: r.rowCount, truncated: r.truncated ?? null };`,
      );
      assert.equal(out.error, undefined, `${action} ${n}`);
      assert.deepEqual(
        messages.filter((m) => m.type === "E").map((m) => m.maxRows),
        [1001],
        `${action} ${n}`,
      );
      return out.result;
    };
    for (const action of ["query", "execute"]) {
      assert.deepEqual(await rows(action, 1000), {
        rows: 1000,
        rowCount: 1000,
        truncated: null,
      });
      for (const n of [1001, 1_000_000])
        assert.deepEqual(await rows(action, n), {
          rows: 1000,
          rowCount: null,
          truncated: "first 1000 rows; the rest were not read",
        });
      assert.deepEqual(await rows(action, 0), {
        rows: 0,
        rowCount: 0,
        truncated: null,
      });
    }
  });

  it("closes the connection when the call ends, whether it succeeded or failed", async () => {
    for (const [code, error] of [
      ['return await postgres.query({ sql: "SELECT 1" })', undefined],
      [
        'return await postgres.query({ sql: "FAIL" })',
        /refused by the stand-in/,
      ],
      [
        'return await postgres.execute({ sql: "FAIL" })',
        /refused by the stand-in/,
      ],
    ] as const) {
      const { out, received: messages } = await sent(code);
      if (error) assert.match(out.error ?? "", error, code);
      else assert.equal(out.error, undefined, code);
      assert.equal(messages.at(-1)?.type, "X", code);
    }
    // A query that failed still ends its read-only transaction.
    const { received: failed } = await sent(
      'return await postgres.query({ sql: "FAIL" })',
    );
    assert.deepEqual(failed.filter((m) => m.sql).at(-1), {
      type: "Q",
      sql: "ROLLBACK",
    });
  });

  it("fails with the network's words when it refuses the dial, and opens nothing", async () => {
    const refusing: Network = {
      ...internet(),
      dial: async () => {
        throw new Error(
          "Tailscale (tag:vex-ops): orders-db:5432 is not reachable",
        );
      },
    };
    const { out, received: messages } = await sent(
      "return await postgres.tables()",
      refusing,
    );
    assert.match(out.error ?? "", /orders-db:5432 is not reachable/);
    assert.deepEqual(messages, []);
  });

  it("closes a stream the network opens only after the call was stopped, adopting nothing", async () => {
    let opened!: (stream: Duplex) => void;
    const dialed = new Promise<Duplex>((resolve) => (opened = resolve));
    let asked!: () => void;
    const dialing = new Promise<void>((resolve) => (asked = resolve));
    // A dial that finishes whatever its signal says, as a slow one can.
    const late: Network = {
      ...internet(),
      dial: () => {
        asked();
        return dialed;
      },
    };
    const stop = new AbortController();
    const rl = engine(late, at);
    try {
      const run = rl.execute("return await postgres.tables()", {
        signal: stop.signal,
      });
      await dialing;
      stop.abort();
      assert.equal((await run).error, "Execution aborted");
      // The stopped call tears its socket down; the dial lands after.
      await new Promise((resolve) => setTimeout(resolve, 50));
      const stream = new PassThrough();
      opened(stream);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(stream.destroyed, true);
      // Closed, not adopted: nothing reads from it.
      assert.equal(stream.listenerCount("data"), 0);
    } finally {
      rl.dispose();
    }
  });

  it("dials from this process when called outside the engine, with no network", async () => {
    received.length = 0;
    const { api, resolve } = createPluginAPI("postgres");
    postgres(api);
    const tables = resolve().actions.find((a) => a.name === "tables");
    assert.ok(tables);
    const ctx: ActionContext = {
      connection: {
        name: "postgres",
        plugin: "postgres",
        config: {
          host: "127.0.0.1",
          port: at,
          database: "orders",
          user: "postgres",
          password: "test",
        },
      },
      log: { info() {}, warn() {}, error() {} },
      async updateConnection() {},
    };
    const out = await tables.execute({}, ctx);
    assert.deepEqual((out as { rows: unknown[] }).rows, []);
    assert.equal(received[0]?.type, "startup");
    assert.equal(received.at(-1)?.type, "X");
  });

  it("refuses a connection that names no host, before dialing", async () => {
    const { network, dials } = recording(internet());
    const rl = Codemode.create({
      plugins: [postgres],
      connections: [
        {
          name: "postgres",
          plugin: "postgres",
          network: "db",
          config: { database: "orders", user: "u", password: "p" },
        },
      ],
      networks: { db: network },
    });
    try {
      const out = await rl.execute("return await postgres.tables()");
      assert.match(out.error ?? "", /names no host/);
      assert.deepEqual(dials, []);
    } finally {
      rl.dispose();
    }
  });

  it("refuses a host that is a Unix socket folder, which no network reaches, before dialing", async () => {
    const { network, dials } = recording(internet());
    const rl = Codemode.create({
      plugins: [postgres],
      connections: [
        {
          name: "postgres",
          plugin: "postgres",
          network: "db",
          config: { host: "/var/run/postgresql", database: "orders" },
        },
      ],
      networks: { db: network },
    });
    try {
      const out = await rl.execute("return await postgres.tables()");
      assert.match(
        out.error ?? "",
        /Unix socket folder, which no network reaches/,
      );
      assert.deepEqual(dials, []);
    } finally {
      rl.dispose();
    }
  });

  it("refuses an ssl flag that is neither true nor false, before dialing", async () => {
    const { network, dials } = recording(internet());
    const rl = Codemode.create({
      plugins: [postgres],
      connections: [
        {
          name: "postgres",
          plugin: "postgres",
          network: "db",
          config: { host: "127.0.0.1", port: at, ssl: "yes" },
        },
      ],
      networks: { db: network },
    });
    try {
      const out = await rl.execute("return await postgres.tables()");
      assert.match(out.error ?? "", /invalid authentication credentials/);
      assert.deepEqual(dials, []);
    } finally {
      rl.dispose();
    }
  });

  it("takes every port from 1 to 65535, as a number or the text a variable gives, and 5432 when it names none", async () => {
    const dials: number[] = [];
    // Dials what the connection names, and reaches the stand-in whatever it is.
    const network: Network = {
      ...internet(),
      dial: (host, p, options) => {
        dials.push(p);
        return internet().dial(host, at, options);
      },
    };
    for (const given of [1, 65535, "65535", "1", undefined, null, ""]) {
      const rl = Codemode.create({
        plugins: [postgres],
        connections: [
          {
            name: "postgres",
            plugin: "postgres",
            network: "db",
            config: { host: "127.0.0.1", port: given },
          },
        ],
        networks: { db: network },
      });
      try {
        const out = await rl.execute("return await postgres.tables()");
        assert.equal(out.error, undefined, JSON.stringify(given));
      } finally {
        rl.dispose();
      }
    }
    assert.deepEqual(dials, [1, 65535, 65535, 1, 5432, 5432, 5432]);
  });

  for (const bad of ["abc", "0", 0, -1, 65536, "65536", "70000", "54.32", true])
    it(`refuses the port ${JSON.stringify(bad)} before dialing`, async () => {
      const { network, dials } = recording(internet());
      const rl = Codemode.create({
        plugins: [postgres],
        connections: [
          {
            name: "postgres",
            plugin: "postgres",
            network: "db",
            config: { host: "127.0.0.1", port: bad },
          },
        ],
        networks: { db: network },
      });
      try {
        const out = await rl.execute("return await postgres.tables()");
        assert.match(out.error ?? "", /invalid authentication credentials/);
        assert.deepEqual(dials, []);
      } finally {
        rl.dispose();
      }
    });
});

describe("postgres, against a real server", {
  skip: !live && "no PG_TEST_PORT",
}, () => {
  it("opens every connection through the connection's network", async () => {
    const { network, dials } = recording(internet());
    const rl = engine(network);
    try {
      const out = await rl.execute("return await postgres.tables()");
      assert.equal(out.error, undefined);
      assert.ok(
        (out.result as { rows: Array<{ name: string }> }).rows.some(
          (r) => r.name === "orders",
        ),
      );
      assert.deepEqual(dials, [`127.0.0.1:${port}`]);
    } finally {
      rl.dispose();
    }
  });

  it("answers columns and rows, read-only", async () => {
    const rl = engine(internet());
    try {
      const out = await rl.execute(
        'return await postgres.query({ sql: "SELECT customer, total FROM orders WHERE total > $1 ORDER BY id", params: [50] })',
      );
      assert.equal(out.error, undefined);
      const result = out.result as { columns: string[]; rows: unknown[] };
      assert.deepEqual(result.columns, ["customer", "total"]);
      assert.deepEqual(result.rows, [
        { customer: "Acme", total: "120.5" },
        { customer: "Globex", total: "99" },
      ]);
      const write = await rl.execute(
        'return await postgres.query({ sql: "DELETE FROM orders" })',
      );
      assert.match(write.error ?? "", /read-only transaction/);
      const count = async () =>
        (
          await rl.execute(
            'return await postgres.query({ sql: "SELECT count(*)::int AS n FROM orders" })',
          )
        ).result;
      const before = await count();
      const escaped = await rl.execute(
        'return await postgres.query({ sql: "COMMIT; DELETE FROM orders" })',
      );
      assert.match(escaped.error ?? "", /multiple commands/);
      assert.deepEqual(await count(), before);
    } finally {
      rl.dispose();
    }
  });

  it("answers the first 1,000 of five million rows without reading the rest", async () => {
    const rl = engine(internet());
    try {
      const started = Date.now();
      const out = await rl.execute(
        'const r = await postgres.query({ sql: "SELECT g FROM generate_series(1, 5000000) g" }); return { rows: r.rows.length, first: r.rows[0], last: r.rows.at(-1), rowCount: r.rowCount, truncated: r.truncated };',
      );
      assert.equal(out.error, undefined);
      assert.deepEqual(out.result, {
        rows: 1000,
        first: { g: 1 },
        last: { g: 1000 },
        rowCount: null,
        truncated: "first 1000 rows; the rest were not read",
      });
      // Reading all five million rows takes seconds; a cursor stops early.
      assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`);
    } finally {
      rl.dispose();
    }
  });

  it("execute's change happens in full when its returned rows are cut", async () => {
    const rl = engine(internet());
    try {
      // Measured inside the run, which works with the whole answer.
      const run = async (sql: string) => {
        const out = await rl.execute(
          `const r = await postgres.execute({ sql: ${JSON.stringify(sql)} }); return { rows: r.rows.length, first: r.rows[0] ?? null, truncated: r.truncated ?? null };`,
        );
        assert.equal(out.error, undefined, sql);
        return out.result;
      };
      await run("CREATE TABLE big_rows (g int)");
      try {
        assert.deepEqual(
          await run(
            "INSERT INTO big_rows SELECT g FROM generate_series(1, 3000) g RETURNING g",
          ),
          {
            rows: 1000,
            first: { g: 1 },
            truncated: "first 1000 rows; the rest were not read",
          },
        );
        assert.deepEqual(await run("SELECT count(*)::int AS n FROM big_rows"), {
          rows: 1,
          first: { n: 3000 },
          truncated: null,
        });
      } finally {
        await run("DROP TABLE big_rows");
      }
    } finally {
      rl.dispose();
    }
  });

  it("execute changes data and counts the rows, one statement a call", async () => {
    const rl = engine(internet());
    try {
      const out = await rl.execute(
        'return await postgres.execute({ sql: "UPDATE orders SET total = total WHERE customer = $1", params: ["Acme"] })',
      );
      assert.equal(out.error, undefined);
      assert.equal((out.result as { rowCount: number }).rowCount, 1);
      const two = await rl.execute(
        'return await postgres.execute({ sql: "UPDATE orders SET total = total; UPDATE orders SET total = total" })',
      );
      assert.match(two.error ?? "", /multiple commands/);
    } finally {
      rl.dispose();
    }
  });
});
