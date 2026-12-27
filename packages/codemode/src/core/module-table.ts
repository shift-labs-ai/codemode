import { createRequire } from "node:module";
import { isAbsolute } from "node:path";

/**
 * Modules and globals the host supplies for the code a run executes.
 *
 * The host names a module file by absolute path. The worker thread that runs
 * agent code loads it before any agent code, calls its `createModuleTable`
 * export with `options`, and from then on answers from the returned
 * {@link ModuleTable}:
 *
 * - the run's `require`, `import()` and `process.getBuiltinModule`;
 * - the `require`, `import` and `import()` of every file loaded in the worker
 *   after the table: packages the run loads, and the files they load;
 * - the globals it lists, restored after every run, and the run's `fetch`.
 *
 * Not reached: modules the worker loaded before the table. Files in the
 * table module's own folder load unchanged, so the table's modules can use
 * the real built-ins.
 *
 * Replacing modules needs Bun, or a Node with `module.registerHooks`
 * (22.15, 23.5 and later).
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
  /**
   * Called at the start of every run with that run's
   * `moduleTableRunOptions`. The run's code starts once it settles, and an
   * error fails the run.
   */
  beginRun?: (runOptions: unknown) => void | Promise<void>;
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

/** What the worker holds of its table. */
interface InstalledModuleTable {
  /** The table's `fetch`, which the run's code gets as its own. */
  fetch: unknown;
  beginRun(runOptions: unknown): void | Promise<void>;
  /** Sets the table's globals; throws when a run left one that cannot be set. */
  setGlobals(): void;
  /** A run's code with its `import()` calls answered from the table. */
  body(code: string): string;
}

/** The parts of `node:module` both runtimes have and its types leave out. */
interface ModuleInternals {
  new (
    path: string,
    parent?: NodeJS.Module,
  ): NodeJS.Module & {
    _compile(source: string, path: string): void;
  };
  prototype: NodeJS.Module;
  _cache: Record<string, NodeJS.Module | undefined>;
  _nodeModulePaths(folder: string): string[];
  _resolveFilename(name: string, parent: NodeJS.Module): string;
}

/** Bun's import scanner. Its asm.js build parses without being awaited first. */
const lexerPath = createRequire(import.meta.url).resolve("es-module-lexer/js");

/**
 * Worker source: an expression for the installed table, or `undefined`
 * without one. It is {@link installModuleTable}'s own source, so that
 * function uses nothing from this module's scope.
 */
export function moduleTableWorkerSource(
  option: ModuleTableOption | undefined,
): string {
  if (!option) return "undefined";
  return `(${installModuleTable.toString()})(require, ${JSON.stringify(option.module)}, ${JSON.stringify(option.options)}, ${JSON.stringify(lexerPath)})`;
}

function installModuleTable(
  load: NodeJS.Require,
  modulePath: string,
  options: unknown,
  lexer: string,
): InstalledModuleTable {
  const fs: typeof import("node:fs") = load("node:fs");
  const path: typeof import("node:path") = load("node:path");
  const nodeModule: typeof import("node:module") = load("node:module");

  const exported = load(modulePath);
  const create: CreateModuleTable | undefined =
    exported.createModuleTable ?? exported.default?.createModuleTable;
  if (typeof create !== "function")
    throw new Error(
      `module table ${modulePath} exports no createModuleTable function`,
    );
  const table = create(options) ?? {};
  if (typeof (table as { then?: unknown }).then === "function")
    throw new Error(
      `module table ${modulePath}: createModuleTable must not be async`,
    );

  const key = (name: string) => name.replace(/^node:/, "");
  const modules = new Map<string, object>();
  for (const [name, value] of Object.entries(table.modules ?? {})) {
    if (!value || (typeof value !== "object" && typeof value !== "function"))
      throw new Error(
        `module table ${modulePath}: module "${name}" must be an object or a function`,
      );
    modules.set(key(name), value);
  }
  const replacement = (name: unknown) =>
    typeof name === "string" ? modules.get(key(name)) : undefined;

  const ownFolder = path.join(
    fs.realpathSync(path.dirname(modulePath)),
    path.sep,
  );
  const isOwn = (file: string | null | undefined) =>
    file?.startsWith(ownFolder) === true;

  const setGlobals = () => {
    for (const [name, value] of Object.entries(table.globals ?? {})) {
      const parts = name.split(".");
      const last = parts.pop() as string;
      // biome-ignore lint/suspicious/noExplicitAny: a path through any globals
      let owner: any = globalThis;
      for (const part of parts) owner = owner?.[part];
      if (owner == null) continue;
      // Defined, not assigned: Node's navigator, for one, is only a getter.
      if (Object.getOwnPropertyDescriptor(owner, last)?.configurable === false)
        owner[last] = value;
      else
        Object.defineProperty(owner, last, {
          value,
          writable: true,
          enumerable: true,
          configurable: true,
        });
    }
  };
  setGlobals();

  const realGetBuiltinModule = process.getBuiltinModule?.bind(process);
  if (realGetBuiltinModule)
    process.getBuiltinModule = ((name: string) =>
      replacement(name) ??
      realGetBuiltinModule(name)) as typeof process.getBuiltinModule;

  // Modules made here for the loader read their values from this global.
  const VIRTUAL = "codemode-module-table:";
  const SHARED = 'globalThis[Symbol.for("codemode.moduleTable")]';
  const commonJs = new Map<string, unknown>();
  Object.defineProperty(globalThis, Symbol.for("codemode.moduleTable"), {
    value: {
      module: replacement,
      commonJs: (file: string) => commonJs.get(file),
      /** What an `import()` of `name` imports. */
      specifier: (name: unknown) =>
        replacement(name) ? VIRTUAL + key(name as string) : name,
    },
  });
  /** ES module source exporting a value as its default, and its keys by name. */
  const exporting = (expression: string, value: unknown, asDefault = "m") => {
    const names =
      value && (typeof value === "object" || typeof value === "function")
        ? Object.keys(value).filter((name) => name !== "default")
        : [];
    return [
      `const m = ${SHARED}.${expression};`,
      `const d = ${asDefault}; export { d as default };`,
      ...names.map(
        (name, i) =>
          `const v${i} = m[${JSON.stringify(name)}]; export { v${i} as ${JSON.stringify(name)} };`,
      ),
    ].join("\n");
  };

  let body = (code: string) => code;
  if (modules.size && process.versions.bun) body = installOnBun();
  else if (modules.size) installOnNode();

  return {
    fetch: table.globals?.fetch,
    beginRun: (runOptions) => table.beginRun?.(runOptions),
    setGlobals,
    body,
  };

  function installOnNode(): void {
    if (typeof nodeModule.registerHooks !== "function")
      throw new Error(
        `moduleTable replaces modules on Node 22.15, 23.5 and later; this is ${process.version}`,
      );
    const { fileURLToPath }: typeof import("node:url") = load("node:url");
    nodeModule.registerHooks({
      resolve(name, context, next) {
        const parent = context.parentURL;
        if (
          !replacement(name) ||
          (parent?.startsWith("file:") && isOwn(fileURLToPath(parent)))
        )
          return next(name, context);
        const form = context.conditions.includes("require")
          ? "require"
          : "import";
        return {
          url: `${VIRTUAL}${form}/${encodeURIComponent(key(name))}`,
          shortCircuit: true,
        };
      },
      load(url, context, next) {
        if (!url.startsWith(VIRTUAL)) return next(url, context);
        const [form, encoded] = url.slice(VIRTUAL.length).split("/");
        const name = decodeURIComponent(encoded);
        const expression = `module(${JSON.stringify(name)})`;
        return form === "require"
          ? {
              format: "commonjs",
              source: `module.exports = ${SHARED}.${expression};`,
              shortCircuit: true,
            }
          : {
              format: "module",
              source: exporting(expression, replacement(name)),
              shortCircuit: true,
            };
      },
    });
  }

  /**
   * Bun shows a plugin no import of a built-in, so the imports in each file
   * are pointed at modules of the plugin's own as the file loads. A plugin
   * must then answer for every file, and Bun drops the exports of CommonJS
   * source it answers with. So CommonJS files are loaded here, as Node's
   * loader does: a module in `require.cache`, compiled by the runtime.
   */
  function installOnBun(): (code: string) => string {
    const { parse }: typeof import("es-module-lexer/js") = load(lexer);
    const Module = nodeModule as unknown as ModuleInternals;
    const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

    for (const [name, value] of modules)
      Bun.plugin({
        name: VIRTUAL + name,
        setup: (build) => {
          build.module(VIRTUAL + name, () => ({
            contents: exporting(`module(${JSON.stringify(name)})`, value),
            loader: "js",
          }));
        },
      });

    /** Source with its imports pointed at the table, and whether it is an ES module's. */
    const scan = (text: string) => {
      const [imports, , , isModule] = parse(text);
      const edits: [start: number, end: number, text: string][] = [];
      for (const each of imports) {
        const { start, end } = each;
        if (each.type === "import-meta") continue;
        if (each.type !== "dynamic") {
          if (!each.typeOnly && replacement(each.specifier))
            edits.push([start, end, VIRTUAL + key(each.specifier)]);
        } else if (!each.probablyTypeOnly) {
          // The line break ends a comment the argument may end with.
          const close = text.slice(start, end).includes("//") ? "\n)" : ")";
          edits.push([start, start, `${SHARED}.specifier(`]);
          edits.push([end, end, close]);
        }
      }
      let pointed = "";
      let at = 0;
      for (const [start, end, by] of edits.sort((a, b) => a[0] - b[0])) {
        pointed += text.slice(at, start) + by;
        at = end;
      }
      return { text: pointed + text.slice(at), isModule };
    };

    const packageTypes = new Map<string, unknown>();
    /** The `type` of the package a folder is in. */
    const packageType = (folder: string): unknown => {
      if (packageTypes.has(folder)) return packageTypes.get(folder);
      let type: unknown;
      try {
        const manifest = path.join(folder, "package.json");
        type = JSON.parse(fs.readFileSync(manifest, "utf8")).type;
      } catch {
        const parent = path.dirname(folder);
        type = parent === folder ? undefined : packageType(parent);
      }
      packageTypes.set(folder, type);
      return type;
    };

    interface Source {
      text: string;
      loader: "js" | "ts" | "tsx";
      isModule: boolean;
    }
    const read = (file: string): Source => {
      const extension = path.extname(file);
      let loader: Source["loader"] =
        extension === ".tsx" ? "tsx" : /ts$/.test(extension) ? "ts" : "js";
      let text = fs.readFileSync(file, "utf8").replace(/^#!.*/, "");
      let scanned: ReturnType<typeof scan>;
      try {
        scanned = scan(text);
      } catch {
        // JSX, which the scanner does not read. What does not parse as that
        // either is the runtime's to report.
        try {
          const transpiled = (autoImportJSX: boolean) =>
            new Bun.Transpiler({
              loader: loader === "js" ? "jsx" : loader,
              autoImportJSX,
            }).transformSync(text);
          // The JSX runtime's import would make any file an ES module.
          const { isModule } = scan(transpiled(false));
          text = transpiled(isModule);
          loader = "js";
          scanned = scan(text);
        } catch {
          scanned = { text, isModule: false };
        }
      }
      return {
        text: isOwn(file) ? text : scanned.text,
        loader,
        isModule:
          scanned.isModule ||
          /^\.m/.test(extension) ||
          (!/^\.c/.test(extension) &&
            packageType(path.dirname(file)) === "module"),
      };
    };

    const loadCommonJs = (
      file: string,
      source: Source,
      parent?: NodeJS.Module,
    ): unknown => {
      const module = new Module(file, parent);
      module.filename = file;
      module.paths = Module._nodeModulePaths(path.dirname(file));
      Module._cache[file] = module;
      try {
        const text =
          source.loader === "js"
            ? source.text
            : new Bun.Transpiler({ loader: source.loader }).transformSync(
                source.text,
              );
        // The runtime compiles with another `this` than the exports.
        module._compile(`(function () {${text}\n}).call(exports);`, file);
        module.loaded = true;
      } catch (error) {
        delete Module._cache[file];
        throw error;
      }
      return module.exports;
    };

    // An ES module is read when it is required, to know it is one, and that
    // source is what the plugin then answers with.
    const required = new Map<string, Source | undefined>();
    const realRequire = Module.prototype.require;
    Module.prototype.require = function (this: NodeJS.Module, name: string) {
      const replaced = isOwn(this.filename) ? undefined : replacement(name);
      if (replaced) return replaced;
      let file = "";
      try {
        file = Module._resolveFilename(name, this);
      } catch {
        // The runtime's own require reports it.
      }
      if (!path.isAbsolute(file) || !SOURCE.test(file) || required.has(file))
        return realRequire.call(this, name);
      const cached = Module._cache[file];
      if (cached) return cached.exports;
      const source = read(file);
      if (!source.isModule) return loadCommonJs(file, source, this);
      required.set(file, source);
      return realRequire.call(this, name);
    } as NodeJS.Require;

    Bun.plugin({
      name: "codemode-module-table",
      setup(build) {
        // Synchronous: a require of a module an async onLoad answers fails.
        build.onLoad({ filter: SOURCE }, ({ path: file }) => {
          const source = required.get(file) ?? read(file);
          if (required.has(file)) required.set(file, undefined);
          if (source.isModule)
            return { contents: source.text, loader: source.loader };
          const cached = Module._cache[file];
          const value = cached ? cached.exports : loadCommonJs(file, source);
          commonJs.set(file, value);
          return {
            contents: exporting(
              `commonJs(${JSON.stringify(file)})`,
              value,
              "m?.__esModule && 'default' in m ? m.default : m",
            ),
            loader: "js",
          };
        });
      },
    });

    return (code) => {
      try {
        return scan(code).text;
      } catch {
        // Code that does not parse is the runtime's to report.
        return code;
      }
    };
  }
}
