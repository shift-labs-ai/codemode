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
import { lintPackage as lintFromIndex } from "../index.js";
import { type LintReport, lintPackage } from "../lint/lint.js";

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
    const named = await lint({
      "index.ts":
        'const NAME = "orders";\nexport default { name: NAME, version: "1", actions: build() };\n',
    });
    assert.equal(named.plugins[0]?.name, "orders");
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
