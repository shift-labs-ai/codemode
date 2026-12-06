/**
 * The postgres plugin, against a real PostgreSQL (PG_TEST_PORT, a
 * database `orders` with a table `orders`; skipped without one).
 *
 * Pinned here:
 *   - every connection is opened by the network the connection names,
 *     with the host and port it names: never by the process itself;
 *   - query answers columns and rows, and runs one statement read-only:
 *     the database refuses a write in it, and a second statement that
 *     would end the read-only transaction first;
 *   - execute changes data, and says how many rows;
 *   - a network that refuses the dial fails the call with its words.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Codemode, internet, type Network } from "@shiftlabs/codemode";
import postgres from "../src/index.js";

const port = Number(process.env.PG_TEST_PORT ?? 0);
const live = port > 0;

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

function engine(network: Network) {
  return Codemode.create({
    plugins: [postgres],
    connections: [
      {
        name: "postgres",
        plugin: "postgres",
        network: "db",
        config: {
          host: "127.0.0.1",
          port,
          database: "orders",
          user: "postgres",
          password: "test",
        },
      },
    ],
    networks: { db: network },
  });
}

describe("postgres", { skip: !live && "no PG_TEST_PORT" }, () => {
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

  it("execute changes data and counts the rows", async () => {
    const rl = engine(internet());
    try {
      const out = await rl.execute(
        'return await postgres.execute({ sql: "UPDATE orders SET total = total WHERE customer = $1", params: ["Acme"] })',
      );
      assert.equal(out.error, undefined);
      assert.equal((out.result as { rowCount: number }).rowCount, 1);
    } finally {
      rl.dispose();
    }
  });

  it("fails with the network's words when it refuses the dial", async () => {
    const refusing: Network = {
      ...internet(),
      dial: async () => {
        throw new Error(
          "Tailscale (tag:vex-ops): orders-db:5432 is not reachable",
        );
      },
    };
    const rl = engine(refusing);
    try {
      const out = await rl.execute("return await postgres.tables()");
      assert.match(out.error ?? "", /orders-db:5432 is not reachable/);
    } finally {
      rl.dispose();
    }
  });
});
