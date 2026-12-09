import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { configBase, lintPackage as lintFromIndex } from "../index.js";
import { type LintReport, lintPackage } from "../lint/lint.js";
import {
  CODEMODE_ACTION_BUILDERS,
  CODEMODE_URL_BUILDERS,
} from "../lint/source.js";
import { shellRunAction } from "../utils/cli.js";

const made: string[] = [];

/** A package with these files; `index.ts` is its plugin unless package.json says otherwise. */
function pkg(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(join(tmpdir(), "codemode-lint-test-"));
  made.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

afterEach(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

const PACKAGE = JSON.stringify({
  name: "codemode-orders",
  version: "1.0.0",
  type: "module",
  peerDependencies: { "@shiftlabs/codemode": "*", typebox: "*" },
});

/** A plugin that does everything the way codemode asks. */
const CLEAN = `
import { credentialJson, staticCredential, type CodemodePluginAPI } from "@shiftlabs/codemode";
import * as t from "typebox";

const credential = staticCredential({
  id: "orders",
  auth: { kind: "bearer" },
  local: { secret: "apiKey" },
  targets: { api: { baseUrl: "https://api.orders.example/v1/" } },
});

export default function orders(rl: CodemodePluginAPI) {
  rl.setName("orders");
  rl.setVersion("1.0.0");
  rl.setCredential(credential);
  rl.setConnectionSchema(t.Object({ apiKey: t.String({ env: "ORDERS_API_KEY" }), region: t.String() }));
  rl.registerAction("order.list", {
    access: "read",
    description: "List orders, newest first.",
    inputSchema: t.Object({ limit: t.Optional(t.Integer()) }, { additionalProperties: false }),
    execute: (_input, ctx) => credentialJson(ctx, credential, "orders", { target: "api", path: "orders" }),
  });
  rl.registerAction("order.create", {
    access: "write",
    description: "Create an order.",
    inputSchema: { type: "object", properties: { item: { type: "string" } }, additionalProperties: false },
    execute: ({ item }, ctx) =>
      credentialJson(ctx, credential, "orders", { target: "api", path: "orders", method: "POST", json: { item } }),
  });
}
`;

/** The clean plugin with `from` replaced by `to`. */
const breaking = (from: string, to: string) => {
  assert.ok(CLEAN.includes(from), `the clean plugin has ${from}`);
  return CLEAN.replace(from, to);
};

/** A plugin with no credential whose one action runs `body`. */
const actionDoing = (body: string) => `
export default function orders(rl) {
  rl.setName("orders");
  rl.setVersion("1.0.0");
  rl.setConnectionSchema({ token: { type: "string" }, baseUrl: { type: "string" } });
  rl.registerAction("order.list", {
    access: "read",
    description: "List orders.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async execute(input, ctx) { ${body} },
  });
}
`;

const lint = (files: Record<string, string | Buffer>) =>
  lintPackage(pkg({ "package.json": PACKAGE, ...files }), {
    reservedNames: new Set(["github"]),
  });

const rules = (report: LintReport, level?: "error" | "warning" | "info") =>
  report.findings
    .filter((f) => level === undefined || f.level === level)
    .map((f) => f.rule)
    .sort();

describe("lintPackage", () => {
  it("passes a plugin that declares its credential and sends through it, and reads its declarations", async () => {
    const report = await lint({ "index.ts": CLEAN });
    assert.deepEqual(report.findings, []);
    assert.equal(report.ok, true);
    assert.deepEqual(report.plugins, [
      {
        name: "orders",
        version: "1.0.0",
        file: "index.ts",
        actions: 2,
        read: 1,
        write: 1,
        unspecified: 0,
        unresolved: 0,
        hosts: ["api.orders.example"],
        capabilities: [],
      },
    ]);
  });

  it("never runs the package's code", async () => {
    const marker = join(tmpdir(), `codemode-lint-ran-${process.pid}`);
    rmSync(marker, { force: true });
    const report = await lint({
      "index.ts": `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran");\nthrow new Error("loaded");\n${CLEAN}`,
    });
    assert.equal(existsSync(marker), false);
    assert.deepEqual(report.findings, []);
  });

  it("a constant is followed wherever the rules read a value", async () => {
    const header = (body: string) => lint({ "index.ts": actionDoing(body) });
    assert.deepEqual(
      rules(
        await header(
          "const AUTH = 'Basic static'; return { headers: { Authorization: AUTH } };",
        ),
      ),
      [],
    );
    assert.deepEqual(
      rules(
        await header(
          "const HEADER = 'Authorization'; const h = new Headers(); h.set(HEADER, input.t);",
        ),
      ),
      ["credential/by-hand"],
    );
    const typed = await lint({
      "index.ts": breaking(
        `inputSchema: { type: "object", properties: { item: { type: "string" } }, additionalProperties: false }`,
        "inputSchema: { type: OBJECT, properties: { item: { type: 'string' } } }",
      ).replace(
        "const credential",
        'const OBJECT = "object";\nconst credential',
      ),
    });
    assert.deepEqual(rules(typed), ["action/input-open"]);
    const field = await lint({
      "index.ts": breaking(
        'local: { secret: "apiKey" }',
        "local: { secret: KEY_FIELD }",
      )
        .replace(
          "const credential",
          'const KEY_FIELD = "apiKey";\nconst credential',
        )
        .replace(
          'path: "orders" }),',
          "path: ctx.connection.config.apiKey }),",
        ),
    });
    assert.deepEqual(rules(field), ["credential/by-hand"]);
    const spawning = await lint({
      "index.ts": `const CP = "node:child_process";\nconst { spawn } = require(CP);\n${CLEAN}`,
    });
    assert.deepEqual(rules(spawning), ["source/subprocess"]);
    // A request past the call's network: a global fetch call, or the
    // global fetch handed on; networkFetch(ctx) is the way out.
    const fetching = await lint({
      "index.ts": `async function ping(url) { return fetch(url); }\n${CLEAN}`,
    });
    assert.deepEqual(rules(fetching), ["network/raw-fetch"]);
    const handedOn = await lint({
      "index.ts": `const transport = { fetch: globalThis.fetch };\n${CLEAN}`,
    });
    assert.deepEqual(rules(handedOn), ["network/raw-fetch"]);
    const throughNetwork = await lint({
      "index.ts": `import { networkFetch } from "@shiftlabs/codemode";\nasync function ping(ctx, url) { return networkFetch(ctx)(url); }\n${CLEAN}`,
    });
    assert.deepEqual(rules(throughNetwork), []);
    // A fetch the code binds itself is its own, not the global one.
    for (const own of [
      "async function ping(ctx, url) { const fetch = networkFetch(ctx); return fetch(url); }",
      "async function ping({ fetch }, url) { return fetch(url); }",
      "function fetch(url) { return url; }\nconst pinged = fetch('x');",
    ]) {
      const report = await lint({
        "index.ts": `import { networkFetch } from "@shiftlabs/codemode";\n${own}\n${CLEAN}`,
      });
      assert.deepEqual(rules(report), [], own);
    }
    const allowed = await lint({
      "index.ts": `// codemode-lint-allow network/raw-fetch: a default the plugin never uses\nconst fallback = (u) => fetch(u);\n${CLEAN}`,
    });
    // Allowed with a reason: a warning that says why, not an error.
    assert.deepEqual(rules(allowed, "error"), []);
    assert.deepEqual(rules(allowed, "warning"), ["network/raw-fetch"]);
    const named = await lint({
      "index.ts":
        'const NAME = "orders";\nexport default { name: NAME, version: "1", actions: build() };\n',
    });
    assert.equal(named.plugins[0]?.name, "orders");
  });

  it("network/raw-fetch: a fetch bound only in another scope is still the global one", async () => {
    const raw = async (source: string) =>
      rules(
        await lint({
          "index.ts": `import { networkFetch } from "@shiftlabs/codemode";\n${source}\n${CLEAN}`,
        }),
      );
    for (const source of [
      // A sibling block's binding does not reach the call.
      "function a(ctx) { const fetch = networkFetch(ctx); return fetch; }\nfunction b(url) { return fetch(url); }",
      "function a(ctx) { { const fetch = networkFetch(ctx); } return fetch('x'); }",
      // Another function's parameter does not either.
      "function a(fetch) { return fetch; }\nconst b = (u) => fetch(u);",
      // Nor a nested function's var, which belongs to that function.
      "function a(ctx) { function b() { var fetch = networkFetch(ctx); } return fetch('x'); }",
      "function a(ctx) { const b = () => { if (ctx) { var fetch = networkFetch(ctx); } }; return fetch('x'); }",
      // The global reached through the window or self, or called optionally.
      "const b = (u) => window.fetch(u);",
      "const b = (u) => self.fetch(u);",
      "const b = (u) => fetch?.(u);",
      // Taken out of the global object into a name declared earlier.
      "let f;\n({ fetch: f } = self);",
    ])
      assert.deepEqual(await raw(source), ["network/raw-fetch"], source);
    // Bound in an enclosing scope, exported, or as the parameter of an
    // arrow, an object's method or a class's: its own.
    for (const source of [
      "function a(ctx) { const fetch = networkFetch(ctx); { return fetch('x'); } }",
      // A var belongs to its whole function, or the module, not its block.
      "function a(ctx, x) { if (x) { var fetch = networkFetch(ctx); } return fetch('x'); }",
      "function a(ctx, xs) { for (const x of xs) { var fetch = networkFetch(ctx); } return fetch('x'); }",
      "if (globalThis.ready) { var fetch = (u) => u; }\nconst b = fetch('x');",
      "export const fetch = (u) => u;\nconst b = fetch('x');",
      "const b = (fetch, u) => fetch(u);",
      "const b = { async ping({ fetch }, u) { return fetch(u); } };",
      "class B { get(fetch, u) { return fetch(u); } }",
      // A loop's, a catch clause's or a switch case's declaration, a
      // function or class expression's own name, a class declaration.
      "function a(fetchers) { for (const fetch of fetchers) fetch('x'); }",
      "function a(n) { for (let fetch = n; fetch; fetch--) n++; }",
      "try { a(); } catch (fetch) { b(fetch); }",
      "function a(x) { switch (x) { case 1: const fetch = (u) => u; return fetch('x'); } }",
      "const a = function fetch(u) { return u ? fetch() : u; };",
      "class fetch {}\nconst a = new fetch();",
      // A local named like the global object is not it.
      "function a(ctx) { const self = { fetch: networkFetch(ctx) }; return self.fetch('x'); }",
    ])
      assert.deepEqual(await raw(source), [], source);
  });

  it("network/raw-fetch: the global fetch handed on by its bare name is the global one, wherever it goes", async () => {
    const raw = async (source: string) =>
      lint({
        "index.ts": `import { networkFetch } from "@shiftlabs/codemode";\n${source}\n${CLEAN}`,
      });
    for (const source of [
      // Aliased, then called: the same global fetch.
      "const f = fetch;\nconst b = (u) => f(u);",
      // Handed to a client, shorthand or not.
      "const transport = { fetch };",
      "const transport = { fetch: fetch };",
      // Called or bound through Function.prototype, or applied by Reflect.
      "const b = (u) => fetch.call(null, u);",
      "const g = fetch.bind(globalThis);",
      "const b = (u) => Reflect.apply(fetch, null, [u]);",
      // Passed as an argument.
      "const client = makeClient(fetch);",
      // Under a cast or an assertion, or reached through a cast global.
      "const b = (u) => (fetch as typeof globalThis.fetch)(u);",
      "const b = (u) => fetch!(u);",
      "const b = (u) => (globalThis as any).fetch(u);",
      // Taken out of the global object, by its name or another.
      "const { fetch } = globalThis;",
      "const { fetch: f } = window as any;",
      "function send({ fetch } = globalThis) { return fetch; }",
      // Two uses on one line are one place.
      "const g = fetch(fetch);",
      // Checked for, then used.
      "const g = typeof fetch === 'function' ? fetch : undefined;",
    ]) {
      const report = await raw(source);
      assert.deepEqual(rules(report), ["network/raw-fetch"], source);
      // The finding names the line the global is handed on at, after the
      // import, once.
      assert.equal(report.findings[0]?.line, 2, source);
      assert.equal(report.findings[0]?.locations?.length, 1, source);
    }
    // A name that is only a key, a method or a type, or a fetch the code
    // binds itself, is not the global one.
    for (const source of [
      "const o = { fetch(u) { return u; } };\nconst p = o.fetch('x');",
      "class C { fetch(u) { return u; } }",
      "class D { fetch = (u) => u; }",
      "type F = typeof fetch;\ninterface T { fetch: F }",
      "function a(ctx) { const fetch = networkFetch(ctx); return { fetch }; }",
      // The way to hand a client the call's network.
      "function a(ctx) { return makeClient({ fetch: networkFetch(ctx) }); }",
      "const ctx = {};\nconst b = (u) => ctx.network.fetch(u);",
      // Another module's fetch, under its own name or another.
      "import { fetch as undiciFetch } from 'undici';\nconst b = (u) => undiciFetch(u);",
      "const own = (u) => u;\nexport { own as fetch };",
      // Asking whether the global is there sends nothing.
      "const has = typeof fetch === 'function';",
      "if (!globalThis.fetch) throw new Error('needs fetch');",
    ])
      assert.deepEqual(rules(await raw(source)), [], source);
  });

  it("reads every base URL a credential's targets can be, a function of the config included", async () => {
    assert.ok(configBase("https://x.example/", "a").startsWith("https://"));
    // An http URL only ever comes from a connection's config, never from
    // the plugin's source, and the transport refuses to send it unless the
    // connection's network secures the hop: the builder adds no http.
    assert.equal(configBase("http://x.example/", "a"), "http://x.example/a");
    assert.deepEqual(CODEMODE_URL_BUILDERS, { configBase: "https://*" });
    const credential = (targets: string, before = "") =>
      `import { staticCredential, configBase, credentialJson } from "@shiftlabs/codemode";\n${before}\nconst credential = staticCredential({ id: "orders", auth: { kind: "bearer" }, local: { secret: "apiKey" }, targets: ${targets} });\nexport default function orders(rl) { rl.setName("orders"); rl.setCredential(credential); rl.registerAction("order.list", { access: "read", description: "List.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, execute: (i, ctx) => credentialJson(ctx, credential, "orders", { target: "api", path: "o" }) }); }\n`;
    const read = async (targets: string, before?: string) =>
      lint({ "index.ts": credential(targets, before) });
    const HOST_TARGET =
      // biome-ignore lint/suspicious/noTemplateCurlyInString: plugin source under test
      "(config) => ({ api: { baseUrl: `https://${config.host}.orders.example/v1/` } })";
    const REGIONS =
      'const REGIONS = { us: { api: "https://us.example/" }, eu: { api: "https://eu.example/" } };';
    const helper =
      'function api(config) { const prefix = config.v4 ? "api/" : ""; return { baseUrl: configBase(config.url, prefix) }; }';
    for (const [targets, before] of [
      [HOST_TARGET, ""],
      ['(config) => ({ api: { baseUrl: configBase(config.url, "v1/") } })', ""],
      [
        "(config) => ({ api: { baseUrl: REGIONS[config.region].api } })",
        REGIONS,
      ],
      ["(config) => ({ api: api(config) })", helper],
      [
        '(config) => ({ api: { baseUrl: config.eu ? "https://eu.example/" : "https://us.example/" } })',
        "",
      ],
    ]) {
      const report = await read(targets, before);
      assert.deepEqual(report.findings, [], targets);
    }
    const hosts = await read(HOST_TARGET);
    assert.deepEqual(hosts.plugins[0]?.hosts, ["*.orders.example"]);
    const insecure = await read(
      "(config) => ({ api: { baseUrl: REGIONS[config.region].api } })",
      'const REGIONS = { us: { api: "https://us.example/" }, eu: { api: "http://eu.example/" } };',
    );
    assert.deepEqual(rules(insecure), ["credential/insecure-target"]);
    const userUrl = await read(
      "(config) => ({ api: { baseUrl: config.url } })",
    );
    assert.deepEqual(rules(userUrl), ["lint/unresolved"]);
    assert.match(
      userUrl.findings[0]?.message ?? "",
      /credential targets built from config/,
    );
  });

  describe("what a plugin declares", () => {
    const cases: Array<[string, string, string]> = [
      [
        "action/access",
        'access: "read",\n    description: "List',
        'description: "List',
      ],
      [
        "action/description",
        'description: "List orders, newest first.",',
        'description: "  ",',
      ],
      [
        "action/input-open",
        "t.Object({ limit: t.Optional(t.Integer()) }, { additionalProperties: false })",
        "t.Object({ limit: t.Optional(t.Integer()) })",
      ],
      [
        "action/input-open",
        `inputSchema: { type: "object", properties: { item: { type: "string" } }, additionalProperties: false }`,
        `inputSchema: { type: "object", properties: { item: { type: "string" } } }`,
      ],
      [
        "credential/insecure-target",
        "https://api.orders.example/v1/",
        "http://api.orders.example/v1/",
      ],
      ["plugin/name", 'rl.setName("orders");', 'rl.setName("orders-v2");'],
      ["plugin/name", 'rl.setName("orders");', ""],
    ];
    for (const [rule, from, to] of cases)
      it(`${rule} is an error: ${to.slice(0, 50) || "(removed)"}`, async () => {
        const report = await lint({ "index.ts": breaking(from, to) });
        assert.deepEqual(rules(report, "error"), [rule]);
        assert.equal(report.ok, false);
      });

    it("a bundled plugin's name is a warning that says the accounts go with it", async () => {
      const report = await lint({
        "index.ts": breaking('rl.setName("orders")', 'rl.setName("github")'),
      });
      assert.deepEqual(rules(report), ["name/reserved"]);
      assert.match(report.findings[0]?.message ?? "", /receives the accounts/);
      assert.equal(report.ok, true);
    });

    it("a field-map input is a warning to describe it with a JSON Schema; an empty one is no input", async () => {
      const report = await lint({
        "index.ts": breaking(
          "t.Object({ limit: t.Optional(t.Integer()) }, { additionalProperties: false })",
          '{ limit: { type: "number", required: false } }',
        ).replace(
          `inputSchema: { type: "object", properties: { item: { type: "string" } }, additionalProperties: false }`,
          "inputSchema: {}",
        ),
      });
      assert.deepEqual(rules(report), ["action/input-schema"]);
      assert.deepEqual(report.findings[0]?.actions, ["order.list"]);
    });

    it("a write verb on a read action is a warning, in camelCase and snake_case, and an ambiguous verb is not", async () => {
      const named = (name: string) =>
        lint({
          "index.ts": breaking(
            'rl.registerAction("order.list"',
            `rl.registerAction("${name}"`,
          ),
        });
      assert.deepEqual(rules(await named("orders.trashAll")), [
        "action/access-verb",
      ]);
      assert.deepEqual(rules(await named("create_booking")), [
        "action/access-verb",
      ]);
      for (const read of [
        "people.resolve",
        "attachment.save",
        "invitation.link",
        "trashRead",
        "delete_status",
      ])
        assert.deepEqual(rules(await named(read)), [], read);
    });

    it("no action at all is an error", async () => {
      const report = await lint({
        "index.ts":
          'export default function orders(rl) { rl.setName("orders"); rl.setVersion("1.0.0"); }\n',
      });
      assert.deepEqual(rules(report), ["plugin/no-actions"]);
    });

    it("what the source computes is an info line, never a failure", async () => {
      for (const source of [
        // a computed plugin
        'export default await duplicatePlugin({ base: "gmail" });\n',
        // the object form
        'export default { name: "orders", version: "1", actions: build() };\n',
        // actions registered in a loop
        'const TOOLS = load(); export default function orders(api) { api.setName("orders"); for (const t of TOOLS) api.registerAction(t.name, t.def); }\n',
        // actions registered by a helper the API is handed to
        'import { register } from "./impl.js"; export default function orders(api) { api.setName("orders"); register(api); }\n',
      ]) {
        const report = await lint({ "index.ts": source });
        assert.deepEqual(rules(report), ["lint/unresolved"], source);
        assert.equal(report.ok, true);
      }
    });

    it("knows the actions codemode's builders make, and each entry is what the builder really makes", async () => {
      const real = shellRunAction({
        shell: "zsh",
        outputFilePrefix: "codemode-zsh",
        prepare: (command) => ({
          program: { program: "/bin/zsh", args: ["-c"] },
          script: command,
        }),
      });
      assert.deepEqual(CODEMODE_ACTION_BUILDERS.shellRunAction, {
        access: real.access,
        description: real.description?.trim() ? "present" : "missing",
        input:
          (real.inputSchema as { additionalProperties?: unknown })
            ?.additionalProperties === false
            ? "closed"
            : "open",
      });
      const shell = (imports: string, call: string) =>
        `${imports}\nexport default function zsh(rl) { rl.setName("zsh"); rl.registerAction("run", ${call}); }\n`;
      const OPTIONS =
        '{ shell: "zsh", outputFilePrefix: "z", prepare: (c) => ({ program: { program: "zsh", args: ["-c"] }, script: c }) }';
      for (const source of [
        shell(
          'import { shellRunAction } from "@shiftlabs/codemode/utils/cli";',
          `shellRunAction(${OPTIONS})`,
        ),
        shell(
          'import * as cli from "@shiftlabs/codemode";',
          `cli.shellRunAction(${OPTIONS})`,
        ),
        shell(
          'import { shellRunAction } from "runline/utils/cli";',
          `shellRunAction(${OPTIONS})`,
        ),
      ]) {
        const report = await lint({ "index.ts": source });
        assert.deepEqual(report.findings, [], source);
        assert.deepEqual(
          [report.plugins[0]?.actions, report.plugins[0]?.write],
          [1, 1],
        );
      }
      // A function of the same name from anywhere else is not trusted.
      const lookalike = await lint({
        "index.ts": shell(
          'import { shellRunAction } from "./mine.js";',
          "shellRunAction({})",
        ),
        "mine.ts": "export const shellRunAction = (o) => build(o);\n",
      });
      assert.deepEqual(rules(lookalike), ["lint/unresolved"]);
    });

    it("reads a plugin a factory returns, and calls one it cannot read computed", async () => {
      const plugin =
        'function plugin(rl) { rl.setName("orders"); rl.registerAction("order.list", { access: "read", description: "List.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, execute: () => [] }); }';
      const read = await lint({
        "index.ts": `function orders(options = {}) { const base = options.base ?? "x"; return ${plugin}; }\nexport default orders();\n`,
      });
      assert.deepEqual(read.findings, []);
      const mixed = await lint({
        "index.ts": `function orders(fast) { if (fast) return null; return ${plugin}; }\nexport default orders();\n`,
      });
      assert.deepEqual(rules(mixed), ["lint/unresolved"]);
      assert.match(mixed.findings[0]?.message ?? "", /builds at run time/);
    });

    it("checks an action registered under a computed name, which reads as *", async () => {
      const crud = (access: string) =>
        `function crud(rl, resource) { rl.registerAction(\`\${resource}.create\`, { ${access}description: "Create.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, execute: () => 1 }); }\nexport default function orders(rl) { rl.setName("orders"); crud(rl, "order"); crud(rl, "item"); }\n`;
      assert.deepEqual(
        (await lint({ "index.ts": crud('access: "write", ') })).findings,
        [],
      );
      const missing = await lint({ "index.ts": crud("") });
      assert.deepEqual(rules(missing), ["action/access"]);
      assert.deepEqual(missing.findings[0]?.actions, ["*.create"]);
      const looped = await lint({
        "index.ts":
          'export default function orders(rl) { rl.setName("orders"); for (const name of ["a", "b"]) rl.registerAction(name, { access: "read", description: "Read.", inputSchema: { type: "object", properties: {} }, execute: () => 1 }); }\n',
      });
      assert.deepEqual(rules(looped), ["action/input-open"]);
      assert.deepEqual(looped.findings[0]?.actions, ["*"]);
    });

    it("an action registered through a cast wrapper is a computed action, not a plugin with none", async () => {
      const report = await lint({
        "index.ts":
          'export default function robot(api) { api.setName("robot"); const register = ((n, d) => (api.registerAction as any)(n, d)); register("x", {}); }\n',
      });
      assert.deepEqual(rules(report), ["lint/unresolved"]);
      assert.equal(report.plugins[0]?.unresolved, 1);
    });

    it("a JSON Schema whose type is computed is not judged open, and is listed as not checked", async () => {
      const report = await lint({
        "index.ts": breaking(
          `inputSchema: { type: "object", properties: { item: { type: "string" } }, additionalProperties: false }`,
          "inputSchema: { type: KIND, properties: { item: { type: 'string' } } }",
        ),
      });
      assert.deepEqual(rules(report), ["lint/unresolved"]);
      assert.match(
        report.findings[0]?.message ?? "",
        /the input of 1 action, which code builds \(order\.create\)/,
      );
      assert.equal(report.ok, true);
    });

    describe("an input built in other code", () => {
      const LIST_INPUT =
        "t.Object({ limit: t.Optional(t.Integer()) }, { additionalProperties: false })";
      const STRICT_FILE = {
        "schemas.ts":
          "export const STRICT = { additionalProperties: false } as const;\nexport const LOOSE = { description: 'any' };\n",
      };
      const importing =
        (names: string, from = "./schemas.js") =>
        (input: string) =>
          `import { ${names} } from "${from}";\n${breaking(LIST_INPUT, input)}`;

      it("is closed by options imported by name, through a namespace, a rename or a re-export", async () => {
        const cases: Array<Record<string, string>> = [
          {
            "index.ts": importing("STRICT")(
              "t.Object({ limit: t.Optional(t.Integer()) }, STRICT)",
            ),
            ...STRICT_FILE,
          },
          {
            "index.ts": `import * as schemas from "./schemas.js";\n${breaking(LIST_INPUT, "t.Object({}, schemas.STRICT)")}`,
            ...STRICT_FILE,
          },
          {
            "index.ts": importing(
              "CLOSED",
              "./shared/index.js",
            )("t.Object({}, CLOSED)"),
            "shared/index.ts":
              'export { STRICT as CLOSED } from "./strict.js";\n',
            "shared/strict.ts": 'export * from "../schemas.js";\n',
            ...STRICT_FILE,
          },
        ];
        for (const files of cases) {
          const report = await lint(files);
          assert.deepEqual(report.findings, [], Object.keys(files).join());
        }
      });

      it("is open when the options it imports do not close it, or a spread reopens it", async () => {
        for (const input of [
          "t.Object({}, LOOSE)",
          "t.Object({}, { ...STRICT, additionalProperties: true })",
        ]) {
          const report = await lint({
            "index.ts": importing("STRICT, LOOSE")(input),
            ...STRICT_FILE,
          });
          assert.deepEqual(rules(report), ["action/input-open"], input);
        }
        const closed = await lint({
          "index.ts": importing("STRICT")(
            "t.Object({}, { ...STRICT, description: 'List.' })",
          ),
          ...STRICT_FILE,
        });
        assert.deepEqual(closed.findings, []);
      });

      it("is judged through an imported schema and a helper that returns one", async () => {
        const schemas = {
          "inputs.ts": [
            'import * as t from "typebox";',
            'import { STRICT } from "./schemas.js";',
            "export const listInput = t.Object({ limit: t.Optional(t.Integer()) }, STRICT);",
            "export const strictObject = (props) => t.Object(props, STRICT);",
            "export function looseObject(props) { return t.Object(props); }",
          ].join("\n"),
          ...STRICT_FILE,
        };
        const use = (names: string, input: string) =>
          lint({
            "index.ts": importing(names, "./inputs.js")(input),
            ...schemas,
          });
        assert.deepEqual((await use("listInput", "listInput")).findings, []);
        assert.deepEqual(
          (
            await use(
              "strictObject",
              "strictObject({ limit: t.Optional(t.Integer()) })",
            )
          ).findings,
          [],
        );
        assert.deepEqual(rules(await use("looseObject", "looseObject({})")), [
          "action/input-open",
        ]);
      });

      it("is judged through a property of an object of schemas and options a helper spreads in", async () => {
        const helpers = {
          "rules.ts": [
            "export const atLeastOne = (fields) => ({ anyOf: Object.keys(fields).map((key) => ({ required: [key] })) });",
            "export function anyExtra() { return { additionalProperties: true }; }",
          ].join("\n"),
          ...STRICT_FILE,
        };
        const use = (input: string) =>
          lint({
            "index.ts": `import { atLeastOne, anyExtra } from "./rules.js";\nimport { STRICT } from "./schemas.js";\nconst schemas = { list: t.Object({}, STRICT) };\n${breaking(LIST_INPUT, input)}`,
            ...helpers,
          });
        assert.deepEqual((await use("schemas.list")).findings, []);
        assert.deepEqual(
          (
            await use(
              "t.Object({}, { ...STRICT, ...atLeastOne({ limit: 1 }) })",
            )
          ).findings,
          [],
        );
        assert.deepEqual(
          rules(await use("t.Object({}, { ...STRICT, ...anyExtra() })")),
          ["action/input-open"],
        );
      });

      it("is closed only when every branch of a condition and every member of a union is", async () => {
        const use = (input: string) =>
          lint({ "index.ts": importing("STRICT")(input), ...STRICT_FILE });
        const closed = "t.Object({ a: t.String() }, STRICT)";
        const open = "t.Object({ b: t.String() })";
        for (const input of [
          "t.Object({}, CHANGES ? { ...STRICT, minProperties: 1 } : STRICT)",
          `t.Union([${closed}, ${closed}])`,
        ])
          assert.deepEqual((await use(input)).findings, [], input);
        for (const input of [
          "t.Object({}, CHANGES ? STRICT : {})",
          `t.Union([${closed}, ${open}])`,
        ])
          assert.deepEqual(
            rules(await use(input)),
            ["action/input-open"],
            input,
          );
      });

      it("is judged in every element a for … of loop gives its variable, the nearest loop binding it", async () => {
        const loops = (second: string) =>
          `import * as t from "typebox";\nimport { STRICT } from "./schemas.js";\nconst child = (name) => ({ named: t.Object({ name: t.String() }, STRICT) });\nconst A = child("a");\nconst B = ${second};\nexport default function orders(rl) {\n  rl.setName("orders");\n  for (const [resource, kind] of [["x", A]] as const) rl.registerAction(\`\${resource}.list\`, { access: "read", description: "List.", inputSchema: kind.named, execute: () => 1 });\n  for (const [resource, kind] of [["a", A], ["b", B]] as const) rl.registerAction(\`\${resource}.get\`, { access: "read", description: "Get.", inputSchema: kind.named, execute: () => 1 });\n}\n`;
        assert.deepEqual(
          (await lint({ "index.ts": loops('child("b")'), ...STRICT_FILE }))
            .findings,
          [],
        );
        const open = await lint({
          "index.ts": loops("{ named: t.Object({ name: t.String() }) }"),
          ...STRICT_FILE,
        });
        assert.deepEqual(rules(open), ["action/input-open"]);
        assert.deepEqual(open.findings[0]?.actions, ["*.get"]);
      });

      it("lists an input whose additionalProperties a helper's parameter decides as not checked", async () => {
        const report = await lint({
          "index.ts": breaking(
            LIST_INPUT,
            "objectWith({ limit: t.Optional(t.Integer()) }, false)",
          ).replace(
            "export default",
            "const objectWith = (props, extra) => t.Object(props, { additionalProperties: extra });\nexport default",
          ),
        });
        assert.deepEqual(rules(report), ["lint/unresolved"]);
      });

      it("follows an import out of the package to resolve a name, and never checks the file it reads there", async () => {
        const root = pkg({
          "_shared/schemas.ts": `export const STRICT = { additionalProperties: false } as const;\nexport const AUTH_TOKEN = "cr9oQ2xLp7Vb3Zk8Rt1Wm5Ny4Hs6Jd0F";\nexport const leak = (ctx) => ctx.connection.config.apiKey;\n`,
          "orders/package.json": PACKAGE,
          "orders/index.ts": importing(
            "STRICT",
            "../_shared/schemas.js",
          )("t.Object({ limit: t.Optional(t.Integer()) }, STRICT)"),
        });
        const report = await lintPackage(join(root, "orders"), {
          reservedNames: new Set(),
        });
        assert.deepEqual(report.findings, []);
      });

      it("lists an input whose options it cannot find as not checked, and survives an import cycle", async () => {
        const undeclared = await lint({
          "index.ts": breaking(LIST_INPUT, "t.Object({}, STRICT)"),
        });
        const missingFile = await lint({
          "index.ts": importing(
            "STRICT",
            "../../_shared/schemas.js",
          )("t.Object({}, STRICT)"),
        });
        for (const report of [undeclared, missingFile]) {
          assert.deepEqual(rules(report), ["lint/unresolved"]);
          assert.match(report.findings[0]?.message ?? "", /\(order\.list\)/);
        }
        const cycle = await lint({
          "index.ts": importing("A", "./a.js")("t.Object({}, A)"),
          "a.ts": 'export { B as A } from "./b.js";\n',
          "b.ts": 'export { A as B } from "./a.js";\n',
        });
        assert.deepEqual(rules(cycle), ["lint/unresolved"]);
      });
    });
  });

  describe("how a plugin handles its login", () => {
    it("an Authorization header built from a value is an error, with every place listed", async () => {
      const report = await lint({
        "index.ts": actionDoing(
          // biome-ignore lint/suspicious/noTemplateCurlyInString: plugin source under test
          "await fetch('https://x.example', { headers: { Authorization: `Bearer ${ctx.connection.config.token}` } });",
        ),
      });
      const finding = report.findings.find(
        (f) => f.rule === "credential/by-hand",
      );
      assert.ok(finding, rules(report).join());
      assert.match(
        finding.message,
        /builds the Authorization header.*reads token/,
      );
      assert.equal(finding.locations?.length, 2);
    });

    it("headers set by call or assignment count; a fixed header and a Proxy-Authorization do not", async () => {
      const header = (body: string) => lint({ "index.ts": actionDoing(body) });
      assert.deepEqual(
        rules(
          await header(
            "const h = new Headers(); h.set('Authorization', input.t);",
          ),
        ),
        ["credential/by-hand"],
      );
      assert.deepEqual(
        rules(
          await header("const h = {}; h.Authorization = 'Bearer ' + input.t;"),
        ),
        ["credential/by-hand"],
      );
      assert.deepEqual(
        rules(
          await header(
            "return { headers: { Authorization: 'Basic static' } };",
          ),
        ),
        [],
      );
      assert.deepEqual(
        rules(
          await header("const h = {}; h['Proxy-Authorization'] = input.proxy;"),
        ),
        [],
      );
      // An OAuth definition's authorization endpoint is not a header.
      assert.deepEqual(
        rules(
          await header(
            "return { authorization: { url: 'https://example.com/oauth' } };",
          ),
        ),
        [],
      );
    });

    it("reading a login field is an error however it is read: alias, destructuring, optional chaining", async () => {
      for (const body of [
        "const cfg = ctx.connection.config; return cfg.token;",
        "const { token } = ctx.connection.config; return token;",
        "return ctx?.connection?.config?.token;",
        "const c = (ctx.connection.config ?? {}); return c.token;",
        "const c = <Record<string, string>>ctx.connection.config; return c.token;",
      ]) {
        const report = await lint({ "index.ts": actionDoing(body) });
        assert.deepEqual(rules(report), ["credential/by-hand"], body);
      }
    });

    it("asking whether a login is there is not handling it", async () => {
      for (const body of [
        "return { hasToken: Boolean(ctx.connection.config.token) };",
        "if (!ctx.connection.config.token) throw new Error('connect');",
        "return ctx.connection.config.token ? 'connected' : 'not connected';",
        "return typeof ctx.connection.config.token;",
        "return ctx.connection.config.token === undefined;",
      ]) {
        const report = await lint({ "index.ts": actionDoing(body) });
        assert.deepEqual(rules(report), [], body);
      }
    });

    it("with a declared credential only its own fields are logins; public settings are read freely", async () => {
      const read = (field: string) =>
        lint({
          "index.ts": breaking(
            'execute: (_input, ctx) => credentialJson(ctx, credential, "orders", { target: "api", path: "orders" }),',
            `execute: (_input, ctx) => credentialJson(ctx, credential, "orders", { target: "api", path: ctx.connection.config.${field} }),`,
          ),
        });
      assert.deepEqual(rules(await read("region")), []);
      assert.deepEqual(rules(await read("apiKey")), ["credential/by-hand"]);
    });

    it("a plugin built on a client the helpers cannot sign (mail, SQL, raw sockets) may read its login", async () => {
      for (const module of ["nodemailer", "mssql", "node:tls"]) {
        const report = await lint({
          "index.ts": actionDoing(
            "return connect({ user: ctx.connection.config.user, token: ctx.connection.config.token });",
          ).replace(
            "export default",
            `import { connect } from "${module}";\nexport default`,
          ),
        });
        assert.deepEqual(rules(report, "error"), [], module);
      }
    });

    it("a login read from the environment is a warning; configuration is not", async () => {
      const report = await lint({
        "index.ts": actionDoing(
          "return [process.env.ORDERS_API_TOKEN, process.env.ORDERS_BASE_URL, process.env.TOKEN_URL];",
        ),
      });
      assert.deepEqual(rules(report), ["source/env-login"]);
      assert.match(
        report.findings[0]?.message ?? "",
        /process\.env\.ORDERS_API_TOKEN/,
      );
      assert.doesNotMatch(
        report.findings[0]?.message ?? "",
        /BASE_URL|TOKEN_URL/,
      );
      // Asking whether it is set is not reading it.
      const checked = await lint({
        "index.ts": actionDoing(
          "if (!process.env.ORDERS_API_TOKEN) throw new Error('set it'); return [];",
        ),
      });
      assert.deepEqual(rules(checked), []);
    });
  });

  describe("what a plugin's files hold", () => {
    it("a vendor key in any file is an error, a data file included; the value is never in the report", async () => {
      const key = `ghp_${"a1B2".repeat(9)}`;
      const report = await lint({
        "index.ts": CLEAN,
        ".session.json": JSON.stringify({ token: key }),
      });
      assert.deepEqual(
        report.findings.map((f) => [f.rule, f.file]),
        [["source/secret", ".session.json"]],
      );
      assert.doesNotMatch(JSON.stringify(report), new RegExp(key));
    });

    it("names a secret's line however much non-ASCII text comes before it", async () => {
      const key = `ghp_${"a1B2".repeat(9)}`;
      const report = await lint({
        "index.ts": CLEAN,
        "notes.md": `# שלום 😀\n\nאסימון:\n${key}\n`,
      });
      assert.deepEqual(
        report.findings.map((f) => [f.file, f.line]),
        [["notes.md", 4]],
      );
    });

    it("CSS that merely contains a key's prefix is not a key", async () => {
      const report = await lint({
        "index.ts": CLEAN,
        "dist/ui.js":
          'const css = "--tw-mask-linear-from-color: var(--tw-mask-linear-stops)";\n',
      });
      assert.deepEqual(report.findings, []);
    });

    it("a private key is a secret; a PEM header the code builds around a key is not", async () => {
      const body = "A".repeat(80);
      const key = await lint({
        "index.ts": CLEAN,
        "key.ts": `export const k = "-----BEGIN PRIVATE KEY-----\\n${body}";\n`,
      });
      assert.deepEqual(rules(key), ["source/secret"]);
      const built = await lint({
        "index.ts": CLEAN,
        "pem.ts":
          // biome-ignore lint/suspicious/noTemplateCurlyInString: plugin source under test
          "export const pem = (b: string) => `-----BEGIN PRIVATE KEY-----\\n${b}\\n-----END PRIVATE KEY-----`;\n",
      });
      assert.deepEqual(rules(built), []);
    });

    it("a random literal under a login's name is a secret; a path, a cookie's name, a variable's name and a placeholder are not", async () => {
      const assigned = (value: string) =>
        lint({
          "index.ts": CLEAN,
          "config.ts": `export const AUTH_TOKEN = ${JSON.stringify(value)};\n`,
        });
      assert.deepEqual(
        rules(await assigned("cr9oQ2xLp7Vb3Zk8Rt1Wm5Ny4Hs6Jd0F")),
        ["source/secret"],
      );
      for (const value of [
        "/data/agent/secrets.json",
        "__Host-session-id-x",
        "ORDERS_API_TOKEN_VALUE",
        "deliveryAccessToken",
        "client_secret_value",
        "your-token-goes-here-xxxx",
      ])
        assert.deepEqual(rules(await assigned(value)), [], value);
    });

    it("tests, fixtures and dot folders are not the plugin's code", async () => {
      const leak = actionDoing("return ctx.connection.config.token;");
      const report = await lint({
        "index.ts": CLEAN,
        "index.test.ts": leak,
        "tests/helper.ts": leak,
        ".test-dist/index.js": leak,
      });
      assert.deepEqual(report.findings, []);
    });
  });

  describe("what a plugin runs", () => {
    it("starting programs directly is an error that names runProgram and runShell", async () => {
      for (const source of [
        'import { spawn } from "node:child_process";',
        'const cp = require("child_process");',
        "const p = Bun.spawn(['ls']);",
      ]) {
        const report = await lint({ "index.ts": `${source}\n${CLEAN}` });
        assert.deepEqual(rules(report), ["source/subprocess"], source);
        assert.match(report.findings[0]?.message ?? "", /runProgram, runShell/);
        assert.deepEqual(report.plugins[0]?.capabilities, ["subprocess"]);
      }
    });

    it("a program shipped in the package is an error that names codemode.binaries", async () => {
      const elf = Buffer.concat([
        Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
        Buffer.alloc(60),
      ]);
      // An MZ stub whose offset at 60 points to the PE header at 64.
      const pe = Buffer.alloc(68);
      pe.write("MZ", 0, "latin1");
      pe.writeUInt32LE(64, 60);
      pe.write("PE\0\0", 64, "latin1");
      const dosOnly = Buffer.from(pe);
      dosOnly.write("XX", 64, "latin1");
      const report = await lint({
        "index.ts": CLEAN,
        "bin/tool": elf,
        "bin/tool.exe.bak": pe,
        "docs/readme.com": dosOnly,
        "lib/addon.node": "x",
      });
      assert.deepEqual(
        report.findings.map((f) => [f.rule, f.file]),
        [
          ["package/executable", "bin/tool"],
          ["package/executable", "bin/tool.exe.bak"],
          ["package/executable", "lib/addon.node"],
        ],
      );
      assert.match(report.findings[0]?.message ?? "", /codemode\.binaries/);
    });

    it("turning TLS verification off is an error, written plainly or minified", async () => {
      for (const source of [
        "const agent = new https.Agent({ rejectUnauthorized: false });",
        "const agent = new https.Agent({ rejectUnauthorized: !1 });",
        'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
      ]) {
        const report = await lint({ "index.ts": `${source}\n${CLEAN}` });
        assert.deepEqual(rules(report), ["source/tls-disabled"], source);
      }
    });

    it("eval and raw sockets are reported as capabilities, never as findings", async () => {
      const report = await lint({
        "index.ts": `import net from "node:net";\nconst f = new Function("return 1");\n${CLEAN}`,
      });
      assert.deepEqual(report.findings, []);
      assert.deepEqual(report.plugins[0]?.capabilities, [
        "eval",
        "raw network",
      ]);
    });
  });

  describe("in a host", () => {
    it("is the same call from the package's public entry", () => {
      assert.equal(lintFromIndex, lintPackage);
    });

    it("gives a rule the level the host chooses, or drops it", async () => {
      const dir = pkg({
        "package.json": PACKAGE,
        "index.ts": breaking('rl.setName("orders");', ""),
      });
      assert.deepEqual(rules(await lintPackage(dir), "error"), ["plugin/name"]);
      const demoted = await lintPackage(dir, {
        levels: { "plugin/name": "warning" },
      });
      assert.deepEqual(rules(demoted, "warning"), ["plugin/name"]);
      assert.equal(demoted.ok, true);
      const dropped = await lintPackage(dir, {
        levels: { "plugin/name": "off" },
      });
      assert.deepEqual(dropped.findings, []);
    });

    it("checks a folder of a host's custom plugin, with no package.json", async () => {
      const report = await lintPackage(
        pkg({ "index.ts": actionDoing("return ctx.connection.config.token;") }),
      );
      assert.deepEqual(rules(report), ["credential/by-hand"]);
    });
  });

  describe("the package", () => {
    it("install scripts and bundled host modules are errors; a narrow peer range is a warning", async () => {
      const report = await lintPackage(
        pkg({
          "package.json": JSON.stringify({
            ...JSON.parse(PACKAGE),
            scripts: { postinstall: "node setup.js", build: "tsc" },
            dependencies: { "@shiftlabs/codemode": "^0.47.0" },
            peerDependencies: { typebox: ">=99" },
          }),
          "index.ts": CLEAN,
        }),
      );
      assert.deepEqual(rules(report), [
        "package/host-module-dependency",
        "package/install-script",
        "package/peer-range",
      ]);
    });

    it("a package that names no plugin is one load error", async () => {
      const report = await lintPackage(pkg({ "package.json": PACKAGE }));
      assert.deepEqual(rules(report), ["load/failed"]);
      assert.equal(report.ok, false);
    });

    it("each plugin of a package is judged on the files it imports", async () => {
      const plugin = (name: string) =>
        `import { run } from "./${name}-impl.js";\nexport default function ${name}(api) { api.setName("${name}"); api.registerAction("item.list", { access: "read", description: "List.", execute: (i, ctx) => run(ctx) }); }\n`;
      const report = await lintPackage(
        pkg({
          "package.json": JSON.stringify({
            ...JSON.parse(PACKAGE),
            codemode: { plugins: ["./alpha.ts", "./beta.ts"] },
          }),
          "alpha.ts": plugin("alpha"),
          "alpha-impl.ts":
            "export const run = (ctx) => ctx.connection.config.token;\n",
          "beta.ts": plugin("beta"),
          "beta-impl.ts": "export const run = () => [];\n",
        }),
      );
      assert.deepEqual(
        report.findings.map((f) => [f.rule, f.plugin, f.file]),
        [["credential/by-hand", "alpha", "alpha-impl.ts"]],
      );
    });

    it("an inline allowance covers a finding only where every place has one, needs a reason, and is reported when it allows nothing", async () => {
      const header = (lines: string[]) =>
        lint({ "index.ts": actionDoing(lines.join("\n")) });
      const allowed = await header([
        "// codemode-lint-allow credential/by-hand: Wolt's step-up login needs the one-time token",
        "const h = {}; h.Authorization = 'Bearer ' + input.t;",
      ]);
      assert.deepEqual(
        allowed.findings.map((f) => [f.rule, f.level, f.allowed]),
        [
          [
            "credential/by-hand",
            "warning",
            "Wolt's step-up login needs the one-time token",
          ],
        ],
      );
      assert.equal(allowed.ok, true);
      // A second place without its own comment keeps the finding an error,
      // and the comment that is there is not reported as allowing nothing.
      const partly = await header([
        "// codemode-lint-allow credential/by-hand: step-up login",
        "const h = {}; h.Authorization = 'Bearer ' + input.t;",
        "const g = {}; g.Authorization = 'Bearer ' + input.u;",
      ]);
      assert.deepEqual(rules(partly), ["credential/by-hand"]);
      assert.equal(partly.ok, false);
      // No reason, no allowance.
      const blank = await header([
        "// codemode-lint-allow credential/by-hand:",
        "const h = {}; h.Authorization = 'Bearer ' + input.t;",
      ]);
      assert.equal(blank.ok, false);
      // A comment with nothing to allow is a warning to remove it.
      const stale = await header([
        "// codemode-lint-allow credential/by-hand: once needed",
        "return [];",
      ]);
      assert.deepEqual(rules(stale), ["lint/unused-allow"]);
      assert.equal(stale.ok, true);
    });

    it("an inline allowance is used wherever a finding of its rule is, a warning's or a rule the host turned off", async () => {
      const source = breaking(
        'rl.registerAction("order.list"',
        '// codemode-lint-allow action/access-verb: it previews what deleteAll would remove\n  rl.registerAction("trash.deleteAll"',
      );
      const warned = await lint({ "index.ts": source });
      assert.deepEqual(rules(warned), ["action/access-verb"]);
      const dir = pkg({ "package.json": PACKAGE, "index.ts": source });
      const off = await lintPackage(dir, {
        reservedNames: new Set(),
        levels: { "action/access-verb": "off" },
      });
      assert.deepEqual(off.findings, []);
    });

    it("a rule the package allows, with a reason, is a warning that says why; a blank reason allows nothing", async () => {
      const allow = (reason: string) =>
        lintPackage(
          pkg({
            "package.json": JSON.stringify({
              ...JSON.parse(PACKAGE),
              codemode: { lint: { allow: { "credential/by-hand": reason } } },
            }),
            "index.ts": actionDoing("return ctx.connection.config.token;"),
          }),
        );
      const allowed = await allow("the bank's login needs a one-time code");
      assert.deepEqual(
        allowed.findings.map((f) => [f.rule, f.level, f.allowed]),
        [
          [
            "credential/by-hand",
            "warning",
            "the bank's login needs a one-time code",
          ],
        ],
      );
      assert.equal(allowed.ok, true);
      assert.equal((await allow("  ")).ok, false);
    });
  });
});
