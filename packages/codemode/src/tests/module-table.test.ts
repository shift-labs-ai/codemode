// The module table: a host-supplied module file whose modules and globals
// replace the runtime's for the code a run executes. The table here sends
// every http(s) request and fetch to a local origin with a header naming the
// table and the run, and every net connection to a local TCP server, prefixed
// with the destination the code asked for. A request that skipped the table
// would go to a `.test` host, which never resolves, and fail.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../config/types.js";
import { ExecutionEngine } from "../core/engine.js";
import { PluginRegistry } from "../plugin/registry.js";
import { Codemode } from "../sdk.js";

const TABLE = `
const realHttp = require("node:http");
const realNet = require("node:net");
exports.createModuleTable = (options) => {
  let run = "none";
  const tag = () => options.tag + "/" + run;
  const realFetch = globalThis.fetch;
  const marked = (real, extra = {}) => ({ ...real, ...extra, __table: options.tag });
  const target = (input, more) => {
    if (typeof input === "string" || input instanceof URL) return { url: new URL(String(input)), options: typeof more === "object" && more ? more : {} };
    const protocol = input.protocol ?? "http:";
    const host = input.hostname ?? input.host ?? "localhost";
    return { url: new URL(protocol + "//" + host + (input.port ? ":" + input.port : "") + (input.path ?? "/")), options: input };
  };
  const request = (input, more, callback) => {
    const { url, options: given } = target(input, more);
    const done = typeof more === "function" ? more : callback;
    return realHttp.request({
      host: "127.0.0.1", port: options.httpPort, method: given.method ?? "GET", path: url.pathname + url.search,
      headers: { ...given.headers, "x-table": tag(), "x-original-url": url.href },
    }, done);
  };
  const get = (...args) => { const req = request(...args); req.end(); return req; };
  const connect = (...args) => connectThroughTable(...args);
  connect.__table = options.tag;
  const connectThroughTable = (...args) => {
    const first = args[0];
    const port = typeof first === "object" ? first.port : first;
    const host = typeof first === "object" ? (first.host ?? "localhost") : (typeof args[1] === "string" ? args[1] : "localhost");
    const socket = realNet.connect({ host: "127.0.0.1", port: options.tcpPort });
    socket.write("CONNECT " + host + ":" + port + "\\n");
    return socket;
  };
  const fetch = (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    return realFetch("http://127.0.0.1:" + options.httpPort + url.pathname + url.search, {
      ...init, headers: { ...init.headers, "x-table": tag(), "x-original-url": url.href },
    });
  };
  class WebSocket { static __table = options.tag; }
  const bunConnect = Object.assign(() => { throw new Error("not used here"); }, { __table: options.tag });
  return {
    modules: {
      "node:http": marked(realHttp, { request, get }),
      https: marked(require("node:https"), { request, get }),
      "node:net": marked(realNet, { connect, createConnection: connect }),
      tls: marked(require("node:tls")),
      shaped: Object.assign(function shaped() { return "shaped"; }, { __table: options.tag }),
    },
    globals: { fetch, WebSocket, "Bun.connect": bunConnect },
    beginRun(runOptions) { run = String(runOptions ?? "none"); },
  };
};
`;

const CJS_PACKAGE = `
const http = require("http");
const https = require("node:https");
const name = "net";
module.exports = {
  httpTable: http.__table,
  httpsTable: https.__table,
  computedTable: require(name).__table,
  get(url) {
    return new Promise((resolve, reject) => {
      http.get(url, (res) => { let d = ""; res.on("data", (c) => (d += c)); res.on("end", () => resolve(JSON.parse(d))); }).on("error", reject);
    });
  },
};
`;

const ESM_PACKAGE = `
import https from "node:https";
import { connect } from "net";
export const httpsTable = https.__table;
export const connectTable = connect.__table;
export const dynamicTable = async () => (await import("node:tls")).__table;
export function get(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => { let d = ""; res.on("data", (c) => (d += c)); res.on("end", () => resolve(JSON.parse(d))); }).on("error", reject);
  });
}
`;

/** CommonJS files of every export shape, and an ES module importing them. */
const SHAPES: Record<string, string> = {
  "function.cjs":
    'module.exports = function hi() { return "hi"; }; module.exports.extra = 7;',
  "class.js": "module.exports = class Counter { static start = 3; };",
  "number.cjs": "module.exports = 42;",
  "string.js": 'module.exports = "text";',
  "null.cjs": "module.exports = null;",
  "undefined.cjs": "module.exports = undefined;",
  "reassigned.js": "exports.dropped = 1; module.exports = { kept: 2 };",
  "index.js": `
const fn = require("./function.cjs");
module.exports = {
  fn: [typeof fn, fn(), fn.extra],
  klass: [typeof require("./class.js"), require("./class.js").start],
  number: require("./number.cjs"),
  string: require("./string.js"),
  nothing: require("./null.cjs"),
  undefinedType: typeof require("./undefined.cjs"),
  reassigned: require("./reassigned.js"),
  same: require("./function.cjs") === fn,
  tableFunction: [typeof require("shaped"), require("shaped")()],
};`,
  "imports.mjs": `
import hi, { extra } from "./function.cjs";
import Counter from "./class.js";
import n from "./number.cjs";
import { kept } from "./reassigned.js";
import shaped from "shaped";
export const shapes = {
  fn: [typeof hi, hi(), extra],
  klass: Counter.start,
  number: n,
  kept,
  tableFunction: [typeof shaped, shaped()],
  // Bun gives ES modules a require; Node does not.
  requiredTableFunction: typeof require === "function" ? typeof require("shaped") : "function",
};`,
};

/** Answers what a request carried: the table's header and the URL the code asked for. */
const HTTP_GET = `
const get = (mod, url) => new Promise((resolve, reject) => {
  mod.get(url, (res) => { let d = ""; res.on("data", (c) => (d += c)); res.on("end", () => resolve(JSON.parse(d))); }).on("error", reject);
});
`;

let dir = "";
let tablePath = "";
let cjsPackage = "";
let esmPackage = "";
let cyclePackage = "";
let shapesPackage = "";
let origin: ReturnType<typeof Bun.serve>;
let tcp: net.Server;
let tcpPort = 0;
const engines: ExecutionEngine[] = [];

function engineWithTable(tag = "t1"): ExecutionEngine {
  const engine = new ExecutionEngine(
    new PluginRegistry(),
    { ...DEFAULT_CONFIG },
    {
      moduleTable: {
        module: tablePath,
        options: { tag, httpPort: origin.port, tcpPort },
      },
    },
  );
  engines.push(engine);
  return engine;
}

async function run(
  engine: ExecutionEngine,
  code: string,
  moduleTableRunOptions?: unknown,
): Promise<unknown> {
  const out = await engine.execute(code, { moduleTableRunOptions });
  expect(out.error).toBeUndefined();
  return out.result;
}

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "codemode-module-table-")));
  mkdirSync(join(dir, "table"));
  tablePath = join(dir, "table", "table.cjs");
  writeFileSync(tablePath, TABLE);
  const pkg = (name: string, files: Record<string, string>, type?: string) => {
    const root = join(dir, "node_modules", name);
    mkdirSync(root, { recursive: true });
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ name, main: "index.js", ...(type ? { type } : {}) }),
    );
    for (const [file, text] of Object.entries(files))
      writeFileSync(join(root, file), text);
    return join(root, "index.js");
  };
  cjsPackage = pkg("cjs-pkg", { "index.js": CJS_PACKAGE });
  esmPackage = pkg("esm-pkg", { "index.js": ESM_PACKAGE }, "module");
  cyclePackage = pkg("cycle-pkg", {
    "index.js":
      'exports.early = 1; const b = require("./b.js"); exports.bSawEarly = b.sawEarly; exports.httpTable = require("http").__table;',
    "b.js": 'const a = require("./index.js"); exports.sawEarly = a.early;',
  });

  shapesPackage = pkg("shapes-pkg", SHAPES);

  origin = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req) =>
      Response.json({
        table: req.headers.get("x-table"),
        url: req.headers.get("x-original-url"),
      }),
  });
  tcp = net.createServer((socket) => {
    socket.once("data", (data) => {
      socket.end(`got ${String(data).split("\n")[0]}`);
    });
  });
  await new Promise<void>((resolve) => tcp.listen(0, "127.0.0.1", resolve));
  tcpPort = (tcp.address() as net.AddressInfo).port;
});

afterAll(() => {
  for (const engine of engines) engine.dispose();
  origin?.stop(true);
  tcp?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("module table", () => {
  test("the run's fetch goes through the table, with the run's options", async () => {
    const engine = engineWithTable();
    expect(
      await run(
        engine,
        'return await (await fetch("https://origin.test/a?b=1")).json();',
        "run-1",
      ),
    ).toEqual({ table: "t1/run-1", url: "https://origin.test/a?b=1" });
    expect(
      await run(engine, "return globalThis.fetch === fetch;", "run-2"),
    ).toBe(true);
  });

  test("require of node:http, http and node:https answers from the table", async () => {
    const result = await run(
      engineWithTable(),
      `${HTTP_GET}
      return [
        await get(require("node:http"), "http://origin.test/one"),
        await get(require("http"), "http://origin.test/two"),
        await get(require("node:https"), "https://origin.test/three"),
      ];`,
      "r",
    );
    expect(result).toEqual([
      { table: "t1/r", url: "http://origin.test/one" },
      { table: "t1/r", url: "http://origin.test/two" },
      { table: "t1/r", url: "https://origin.test/three" },
    ]);
  });

  test("node:net connections go through the table", async () => {
    const result = await run(
      engineWithTable(),
      `const net = require("node:net");
      return await new Promise((resolve, reject) => {
        const socket = net.connect({ host: "db.test", port: 5432 });
        let d = "";
        socket.on("data", (c) => (d += c));
        socket.on("end", () => resolve(d));
        socket.on("error", reject);
      });`,
    );
    expect(result).toBe("got CONNECT db.test:5432");
  });

  test("a CommonJS package's require of the modules, computed too, answers from the table", async () => {
    const result = await run(
      engineWithTable(),
      `const pkg = require(${JSON.stringify(cjsPackage)});
      return {
        http: pkg.httpTable,
        https: pkg.httpsTable,
        computed: pkg.computedTable,
        request: await pkg.get("http://origin.test/from-cjs"),
      };`,
      "c",
    );
    expect(result).toEqual({
      http: "t1",
      https: "t1",
      computed: "t1",
      request: { table: "t1/c", url: "http://origin.test/from-cjs" },
    });
  });

  test("an ES module package's imports and import() answer from the table", async () => {
    const result = await run(
      engineWithTable(),
      `const pkg = await import(${JSON.stringify(esmPackage)});
      return {
        https: pkg.httpsTable,
        connect: pkg.connectTable,
        dynamic: await pkg.dynamicTable(),
        request: await pkg.get("https://origin.test/from-esm"),
      };`,
      "e",
    );
    expect(result).toEqual({
      https: "t1",
      connect: "t1",
      dynamic: "t1",
      request: { table: "t1/e", url: "https://origin.test/from-esm" },
    });
  });

  test("CommonJS packages that require each other see each other's exports so far", async () => {
    expect(
      await run(
        engineWithTable(),
        `const pkg = require(${JSON.stringify(cyclePackage)});
        return { bSawEarly: pkg.bSawEarly, http: pkg.httpTable };`,
      ),
    ).toEqual({ bSawEarly: 1, http: "t1" });
  });

  test("CommonJS files keep their export's shape: function, class, primitive, reassigned", async () => {
    const code = `return {
      direct: [
        typeof require(${JSON.stringify(shapesPackage.replace(/index\.js$/, "function.cjs"))}),
        require(${JSON.stringify(shapesPackage.replace(/index\.js$/, "null.cjs"))}),
      ],
      required: require(${JSON.stringify(shapesPackage)}),
      imported: (await import(${JSON.stringify(shapesPackage.replace(/index\.js$/, "imports.mjs"))})).shapes,
    };`;
    const shapes = (
      tableFunction: unknown,
      requiredTableFunction: unknown,
    ) => ({
      direct: ["function", null],
      required: {
        fn: ["function", "hi", 7],
        klass: ["function", 3],
        number: 42,
        string: "text",
        nothing: null,
        undefinedType: "undefined",
        reassigned: { kept: 2 },
        same: true,
        tableFunction,
      },
      imported: {
        fn: ["function", "hi", 7],
        klass: 3,
        number: 42,
        kept: 2,
        tableFunction,
        requiredTableFunction,
      },
    });
    expect(await run(engineWithTable(), code)).toEqual(
      shapes(["function", "shaped"], "function"),
    );
  });

  test("the run's import(), getBuiltinModule and the globals answer from the table", async () => {
    expect(
      await run(
        engineWithTable(),
        `return {
          imported: (await import("node:http")).__table,
          builtin: process.getBuiltinModule("node:net").__table,
          webSocket: globalThis.WebSocket.__table,
          bunConnect: typeof Bun === "undefined" ? "t1" : Bun.connect.__table,
          tls: require("tls").__table,
        };`,
      ),
    ).toEqual({
      imported: "t1",
      builtin: "t1",
      webSocket: "t1",
      bunConnect: "t1",
      tls: "t1",
    });
  });

  test("a run that replaces a table global does not change the next run's", async () => {
    const engine = engineWithTable();
    expect(
      await run(engine, "globalThis.fetch = null; return 1;", "first"),
    ).toBe(1);
    expect(
      await run(
        engine,
        'return await (await globalThis.fetch("https://origin.test/next")).json();',
        "second",
      ),
    ).toEqual({ table: "t1/second", url: "https://origin.test/next" });
  });

  test("the host's own thread keeps the real modules", async () => {
    await run(engineWithTable(), `require(${JSON.stringify(cjsPackage)});`);
    const hostLoaded = createRequire(import.meta.url)(cjsPackage);
    expect(hostLoaded.httpTable).toBeUndefined();
    expect(globalThis.fetch).not.toHaveProperty("__table");
  });

  test("without a table, fetch stays disabled and require answers the runtime's modules", async () => {
    const engine = new ExecutionEngine(new PluginRegistry(), {
      ...DEFAULT_CONFIG,
    });
    engines.push(engine);
    const out = await engine.execute('return await fetch("https://x.test");');
    expect(out.error).toContain("fetch is disabled");
    expect(
      await run(engine, 'return require("node:http").__table ?? null;'),
    ).toBeNull();
  });

  test("a table module path that is not absolute is refused at construction", () => {
    expect(
      () =>
        new ExecutionEngine(
          new PluginRegistry(),
          { ...DEFAULT_CONFIG },
          { moduleTable: { module: "table.cjs" } },
        ),
    ).toThrow(/absolute path/);
  });

  test("Codemode passes the table and each execute's run options", async () => {
    const codemode = Codemode.create({
      moduleTable: {
        module: tablePath,
        options: { tag: "sdk", httpPort: origin.port, tcpPort },
      },
    });
    try {
      const out = await codemode.execute(
        'return await (await fetch("https://origin.test/sdk")).json();',
        { moduleTableRunOptions: "exec-7" },
      );
      expect(out.error).toBeUndefined();
      expect(out.result).toEqual({
        table: "sdk/exec-7",
        url: "https://origin.test/sdk",
      });
    } finally {
      codemode.dispose();
    }
  });
});
