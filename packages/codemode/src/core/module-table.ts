import { dirname, isAbsolute } from "node:path";

/**
 * Modules and globals the host supplies for the code a run executes.
 *
 * The host names a module file by absolute path. The worker thread that runs
 * agent code loads it before any agent code, calls its `createModuleTable`
 * export with `options`, and from then on answers from the returned
 * {@link ModuleTable}:
 *
 * - the run's `require(name)`, `process.getBuiltinModule(name)`, and the
 *   literal `import(name)` calls in the run's code;
 * - the `require`, `import` and `import()` of every file loaded in the worker
 *   after the table (packages the run loads, and the files they load), on
 *   Bun through a loader plugin and on Node through `module.registerHooks`;
 * - the globals it lists, set again at the start of every run, and the
 *   run's `fetch`.
 *
 * Not reached: modules the worker loaded before the table, a computed
 * `import(name)` in an ES module, and `module.createRequire`. Files in the
 * table module's own folder load unchanged, so the table's modules can use
 * the real built-ins.
 */
export interface ModuleTableOption {
  /** Absolute path of the module (CommonJS or ES) that exports `createModuleTable`. */
  module: string;
  /** Handed to `createModuleTable` once per worker. Must survive JSON. */
  options?: unknown;
}

/** What `createModuleTable(options)` returns. */
export interface ModuleTable {
  /**
   * Replacement exports by module name. `"http"` and `"node:http"` name the
   * same entry; a package name (`"ws"`) works too.
   */
  modules?: Record<string, object>;
  /**
   * Replacement globals by name: `"fetch"`, `"WebSocket"`, or a dotted path
   * to a property of a global object, such as `"Bun.connect"`, set when
   * that object exists (so one table serves Bun and Node).
   */
  globals?: Record<string, unknown>;
  /** Called at the start of every run with that run's `moduleTableRunOptions`. */
  beginRun?: (runOptions: unknown) => void;
}

/** The signature a table module exports as `createModuleTable`. */
export type CreateModuleTable = (options: unknown) => ModuleTable;

/** Throws when the option cannot be used, so a host learns it at construction. */
export function checkModuleTableOption(option: ModuleTableOption): void {
  if (typeof option?.module !== "string" || !isAbsolute(option.module)) {
    throw new Error(
      `moduleTable.module must be an absolute path, got ${JSON.stringify(option?.module)}`,
    );
  }
  try {
    JSON.stringify(option.options);
  } catch (error) {
    throw new Error(
      `moduleTable.options must survive JSON: ${(error as Error).message}`,
    );
  }
}

/** Prefix of the names under which the loader plugin serves the table's modules on Bun. */
const VIRTUAL_PREFIX = "codemode-module-table:";

/**
 * Worker source that loads the table and installs it. Defines
 * `__tableModule(name)` (the replacement, or undefined), `__tableGlobal(name)`,
 * `__tableBeginRun(runOptions)` (sets the globals again and calls `beginRun`)
 * `__tableRewriteBody(body)` (points a body's literal `import()` calls at
 * the table) and `__tableRequire(require, name)` (a require that answers from
 * the table). Without a table they answer nothing and change nothing.
 */
export function moduleTableWorkerSource(
  option: ModuleTableOption | undefined,
): string {
  if (!option) {
    return `const __tableModule = () => undefined;
const __tableGlobal = () => undefined;
const __tableBeginRun = () => {};
const __tableRewriteBody = (body) => body;
const __tableRequire = (require, name) => require(name);
`;
  }
  return `const { __tableModule, __tableGlobal, __tableBeginRun, __tableRewriteBody, __tableRequire } = (() => {
  const modulePath = ${JSON.stringify(option.module)};
  const ownFolder = ${JSON.stringify(`${dirname(option.module)}/`)};
  const exported = require(modulePath);
  const create = exported.createModuleTable ?? exported.default?.createModuleTable;
  if (typeof create !== "function") {
    throw new Error("module table " + modulePath + " exports no createModuleTable function");
  }
  const table = create(${JSON.stringify(option.options ?? null)}) ?? {};
  const key = (name) => (name.startsWith("node:") ? name.slice(5) : name);
  const modules = new Map();
  for (const [name, value] of Object.entries(table.modules ?? {})) modules.set(key(name), value);
  const globals = Object.entries(table.globals ?? {});
  const tableModule = (name) => (typeof name === "string" ? modules.get(key(name)) : undefined);
  const tableGlobal = (name) => {
    for (const [path, value] of globals) if (path === name) return value;
    return undefined;
  };
  const setGlobals = () => {
    for (const [path, value] of globals) {
      const parts = path.split(".");
      let owner = globalThis;
      for (const part of parts.slice(0, -1)) owner = owner?.[part];
      if (owner != null) owner[parts[parts.length - 1]] = value;
    }
  };
  setGlobals();

  const escaped = [...modules.keys()].map((name) => name.replace(/[.*+?^\${}()|[\\]\\\\/]/g, "\\\\$&"));
  // A literal specifier of a table module after from, import, import( or require(.
  const specifier = escaped.length
    ? new RegExp("(\\\\bfrom\\\\s*|\\\\bimport\\\\s*\\\\(\\\\s*|\\\\brequire\\\\s*\\\\(\\\\s*|\\\\bimport\\\\s+)([\\"'])(?:node:)?(" + escaped.join("|") + ")\\\\2", "g")
    : null;
  const VIRTUAL = ${JSON.stringify(VIRTUAL_PREFIX)};
  const realGetBuiltinModule = process.getBuiltinModule?.bind(process);
  if (realGetBuiltinModule) {
    process.getBuiltinModule = (name) => tableModule(name) ?? realGetBuiltinModule(name);
  }

  let rewriteBody = (body) => body;
  // A require's answer for a module the loader plugin produced from a
  // CommonJS file is the file's exports as they are: Bun answers an empty
  // namespace for a null or undefined "module.exports" export.
  let commonJsOf = (_require, _name, loaded) => loaded;
  if (typeof Bun !== "undefined" && typeof Bun.plugin === "function") {
    // Bun never shows a built-in specifier to a plugin, so the plugin rewrites
    // the source of every file it loads: ES module specifiers point at virtual
    // modules serving the table's exports, and CommonJS files run here with a
    // require that answers from the table (Bun drops the exports of CommonJS
    // source a plugin returns, so the plugin returns ES module source exporting
    // them). onLoad is synchronous: require() of a module an async onLoad
    // produced fails.
    const { readFileSync } = require("node:fs");
    const { createRequire } = require("node:module");
    const { dirname } = require("node:path");
    const toVirtual = (text) => specifier ? text.replace(specifier, (_m, before, quote, name) => before + quote + VIRTUAL + name + quote) : text;
    const isEsModule = (text, ext) => ext === "mjs" || ext === "mts" || ext === "ts" || ext === "tsx" || /^\\s*(?:import|export)[\\s{*]/m.test(text) || /\\bimport\\.meta\\b/.test(text);
    const evaluating = new Map();
    // CommonJS exports by file, for the module source the plugin returns.
    const commonJsExports = new Map();
    const SHARED = Symbol.for("codemode.moduleTable");
    globalThis[SHARED] = { table: tableModule, file: (path) => commonJsExports.get(path) };
    // ES module source exporting a value as it is: a require of it answers
    // the value itself (Bun answers the "module.exports" export), an import
    // its default, and named imports its identifier keys.
    const exportingSource = (getter, value) => {
      const names = value !== null && (typeof value === "object" || typeof value === "function")
        ? Object.keys(value).filter((n) => n !== "default" && /^[A-Za-z_$][\\w$]*$/.test(n))
        : [];
      return 'const m = globalThis[Symbol.for("codemode.moduleTable")].' + getter + ';\\n' +
        'export { m as "module.exports", m as default };\\n' +
        (names.length ? 'export const { ' + names.join(", ") + ' } = m;\\n' : "");
    };
    commonJsOf = (require, name, loaded) => {
      if (!commonJsExports.size) return loaded;
      let resolved;
      try { resolved = require.resolve(name); } catch { return loaded; }
      return commonJsExports.has(resolved) ? commonJsExports.get(resolved) : loaded;
    };
    const fileModule = (path, value) => {
      commonJsExports.set(path, value);
      return { contents: exportingSource("file(" + JSON.stringify(path) + ")", value), loader: "js" };
    };
    Bun.plugin({
      name: "codemode-module-table",
      setup(build) {
        for (const [name, value] of modules) {
          build.module(VIRTUAL + name, () => ({ contents: exportingSource("table(" + JSON.stringify(name) + ")", value), loader: "js" }));
        }
        build.onLoad({ filter: /\\.(?:[cm]?[jt]s|[jt]sx)$/ }, (args) => {
          const text = readFileSync(args.path, "utf8");
          const ext = args.path.slice(args.path.lastIndexOf(".") + 1);
          const loader = ext === "cjs" || ext === "mjs" ? "js" : ext === "cts" || ext === "mts" ? "ts" : ext;
          if (args.path.startsWith(ownFolder)) return { contents: text, loader };
          if (ext !== "cjs" && ext !== "cts" && isEsModule(text, ext)) return { contents: toVirtual(text), loader };
          const running = evaluating.get(args.path);
          if (running) return fileModule(args.path, running.exports);
          const real = createRequire(args.path);
          // A file that requires one still running gets that file's exports so
          // far, as Node does: the runtime would answer its own empty record.
          const tableRequire = (name) => {
            const replaced = tableModule(name);
            if (replaced !== undefined) return replaced;
            if (evaluating.size) {
              let resolved;
              try { resolved = real.resolve(name); } catch {}
              const running = resolved && evaluating.get(resolved);
              if (running) return running.exports;
            }
            return commonJsOf(real, name, real(name));
          };
          Object.assign(tableRequire, real);
          const module = { exports: {}, id: args.path, filename: args.path, loaded: false, require: tableRequire, children: [], paths: real.resolve.paths?.("x") ?? [] };
          evaluating.set(args.path, module);
          try {
            const source = loader === "ts" ? new Bun.Transpiler({ loader: "ts" }).transformSync(text) : text;
            new Function("exports", "require", "module", "__filename", "__dirname", source)(module.exports, tableRequire, module, args.path, dirname(args.path));
          } finally {
            evaluating.delete(args.path);
          }
          module.loaded = true;
          return fileModule(args.path, module.exports);
        });
      },
    });
    rewriteBody = (body) => specifier ? body.replace(specifier, (match, before, quote, name) => /^import\\s*\\(/.test(before) ? before + quote + VIRTUAL + name + quote : match) : body;
  } else {
    const nodeModule = require("node:module");
    if (typeof nodeModule.registerHooks === "function" && modules.size) {
      const { fileURLToPath } = require("node:url");
      const SHARED = Symbol.for("codemode.moduleTable");
      globalThis[SHARED] = tableModule;
      const fromOwnFolder = (parentURL) => {
        if (!parentURL?.startsWith("file:")) return false;
        try { return fileURLToPath(parentURL).startsWith(ownFolder); } catch { return false; }
      };
      nodeModule.registerHooks({
        resolve(name, context, next) {
          if (modules.has(key(name)) && !fromOwnFolder(context.parentURL)) {
            const form = context.conditions?.includes("require") ? "require" : "import";
            return { url: VIRTUAL + form + "/" + encodeURIComponent(key(name)), shortCircuit: true };
          }
          return next(name, context);
        },
        load(url, context, next) {
          if (!url.startsWith(VIRTUAL)) return next(url, context);
          const [form, encoded] = url.slice(VIRTUAL.length).split("/");
          const name = decodeURIComponent(encoded);
          const get = "globalThis[Symbol.for(\\"codemode.moduleTable\\")](" + JSON.stringify(name) + ")";
          if (form === "require") return { format: "commonjs", source: "module.exports = " + get + ";", shortCircuit: true };
          const names = Object.keys(modules.get(name)).filter((n) => n !== "default" && /^[A-Za-z_$][\\w$]*$/.test(n));
          return {
            format: "module",
            source: "const m = " + get + "; export default m;" + (names.length ? " export const { " + names.join(", ") + " } = m;" : ""),
            shortCircuit: true,
          };
        },
      });
    }
  }

  const beginRun = (runOptions) => {
    setGlobals();
    if (typeof table.beginRun === "function") table.beginRun(runOptions);
  };
  const tableRequire = (require, name) => {
    const replaced = tableModule(name);
    return replaced !== undefined ? replaced : commonJsOf(require, name, require(name));
  };
  return { __tableModule: tableModule, __tableGlobal: tableGlobal, __tableBeginRun: beginRun, __tableRewriteBody: rewriteBody, __tableRequire: tableRequire };
})();
`;
}
