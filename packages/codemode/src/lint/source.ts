import type { ParserPlugin } from "@babel/parser";
import type * as B from "@babel/types";
import { isLoginName } from "./names.js";

/**
 * What one source file says, read from its syntax tree without running
 * it: what it declares (plugin names, actions, credentials, connection
 * fields) and the evidence the rules judge (headers it builds, the
 * connection fields and environment variables it reads, the programs it
 * starts). Minified bundles are read the same way: property names and
 * string literals survive minifying.
 */
export interface SourceFacts {
  /** The file, relative to the package. */
  file: string;
  /** Why the file could not be read; nothing else is set then. */
  parseError?: string;
  /** Relative modules it imports, as written (`./client.js`). */
  imports: string[];
  /** Packages it imports (`nodemailer`, `node:https`). */
  modules: string[];
  /** `setName(...)`: the literal name, or `undefined` when it is computed. */
  names: Array<{ name?: string; line: number }>;
  version?: string;
  actions: ActionFact[];
  /** `registerAction` calls whose definition is computed; a computed name alone reads as `*`. */
  unresolvedActions: number;
  /**
   * What the module exports as its plugin: a function, a plain object (the
   * object form), or a value computed at run time (`await makePlugin()`).
   */
  exportForm?: "function" | "object" | "computed";
  /** The name an object export gives itself (`{ name: "orders", actions }`). */
  objectName?: string;
  /** The plugin function hands its API to another function, which may register the actions. */
  delegates: boolean;
  /** Whether the file calls `setCredential`. */
  setsCredential: boolean;
  /** The connection fields a `staticCredential`'s `local` names. */
  credentialFields: string[];
  /** Credential target base URLs the source fixes, through constants and imports. */
  credentialTargets: Array<{ url: string; line: number }>;
  /** A credential whose targets are computed from config. */
  computedTargets: boolean;
  /** Field names `setConnectionSchema` declares. */
  connectionFields: string[];
  /** Reads of `<ctx>.connection.config.<field>`, aliases and destructuring included. */
  configReads: Array<{ field: string; line: number }>;
  /** An `Authorization` header built from something other than a fixed string. */
  authHeaders: number[];
  /** `process.env.<NAME>` reads of names that hold a login. */
  envLogins: Array<{ name: string; line: number }>;
  /** Imports of a module that starts programs, and `Bun.spawn` calls. */
  subprocess: Array<{ module: string; line: number }>;
  /**
   * The global `fetch` called or handed on, by its name, through the
   * global object, or taken out of it (`const { fetch } = globalThis`):
   * requests past the call's network. A read that only asks whether it
   * is there (`presenceOnly`) is none.
   */
  rawFetch: number[];
  /** TLS certificate verification turned off. */
  tlsDisabled: number[];
  /** A login-named variable or field given a literal that reads as a secret. */
  secretLiterals: Array<{ name: string; line: number }>;
  /** What the code can do beyond calling APIs: `eval`, raw sockets. */
  capabilities: Set<string>;
  /** `// codemode-lint-allow <rule>: <reason>`: a rule allowed on this line and the next. */
  allows: LintAllow[];
}

export interface LintAllow {
  rule: string;
  reason: string;
  line: number;
}

/** `codemode-lint-allow credential/by-hand: Wolt's step-up login`. */
const ALLOW_COMMENT = /^\s*codemode-lint-allow\s+([\w/-]+)\s*:\s*(.*?)\s*$/;

/** Whether an allowance covers a finding of `rule` on `line`: its own line or the next. */
export function allowsAt(
  allow: LintAllow,
  rule: string,
  line: number,
): boolean {
  return (
    allow.rule === rule && (line === allow.line || line === allow.line + 1)
  );
}

export interface ActionFact {
  name: string;
  line: number;
  /** `read`/`write`, `undefined` when absent, `"computed"` when not a literal. */
  access?: string;
  description: "present" | "missing" | "unknown";
  input: "none" | "fieldMap" | "closed" | "open" | "unknown";
}

/**
 * Codemode's own action builders, by name, with what every action they
 * build declares. A plugin imports them from codemode, which the lint does
 * not read, so it knows them instead; a test holds each entry to the
 * builder's real output.
 */
export const CODEMODE_ACTION_BUILDERS: Readonly<
  Record<string, Pick<ActionFact, "access" | "description" | "input">>
> = {
  shellRunAction: { access: "write", description: "present", input: "closed" },
};
/**
 * Codemode's own base-URL builders, by name, with the URL every call
 * makes, `*` standing for what the call is given. A test holds each entry
 * to the builder's behavior. `configBase` passes an http URL from config
 * through as it is: that is the transport's to refuse
 * (`insecure_transport`), not the source's.
 */
export const CODEMODE_URL_BUILDERS: Readonly<Record<string, string>> = {
  configBase: "https://*",
};
/** The modules codemode's building blocks are imported from, `runline` being its earlier name. */
const CODEMODE_MODULES = new Set([
  "@shiftlabs/codemode",
  "@shiftlabs/codemode/utils/cli",
  "runline",
  "runline/utils/cli",
]);

const SUBPROCESS_MODULES = new Set([
  "child_process",
  "node:child_process",
  "execa",
  "cross-spawn",
  "shelljs",
]);
const RAW_NETWORK_MODULES = new Set(
  ["http", "https", "net", "tls", "dgram", "http2"].flatMap((m) => [
    m,
    `node:${m}`,
  ]),
);
/** The header a login goes in; a proxy's own login (`Proxy-Authorization`) has no building block. */
const AUTHORIZATION = /^authorization$/i;
/** Text that is a placeholder or an example, never a secret. */
const PLACEHOLDER =
  /x{4,}|\*{3,}|example|your[_-]?|placeholder|changeme|dummy|redacted|sample|<|>|\$\{|\{\{/i;

/**
 * A parsed source file and the names it binds, imports and exports, so
 * that a read in one file can follow an import into another file.
 */
export interface SourceModule {
  /** Relative to the package; absolute for a file outside it, read only to resolve names. */
  file: string;
  /** Why the file could not be parsed; nothing else is set then. */
  parseError?: string;
  comments: B.Comment[];
  nodes: B.Node[];
  /** `const NAME = <init>` and function declarations anywhere in the file, by name. */
  constants: Map<string, B.Node>;
  /** Each imported name: the module it comes from and its name there (`default`, or `*` for a namespace). */
  imports: Map<string, Binding>;
  /** Each exported name: the local name it exports, or a name another module exports. */
  exports: Map<string, string | Binding>;
  /** Modules re-exported whole: `export * from "./schemas.js"`. */
  exportsAll: string[];
  /** The module a relative specifier names, in the package or outside it; set once every file is parsed. */
  link?: (specifier: string) => SourceModule | undefined;
}

interface Binding {
  from: string;
  name: string;
}

/** The name a default export of an expression is kept under among the constants. */
const DEFAULT_EXPORT = "*default*";

/** The module each node was parsed from, so a name is always looked up where it is written. */
const moduleOf = new WeakMap<B.Node, SourceModule>();

export async function parseSource(
  file: string,
  text: string,
): Promise<SourceModule> {
  const module: SourceModule = {
    file,
    comments: [],
    nodes: [],
    constants: new Map(),
    imports: new Map(),
    exports: new Map(),
    exportsAll: [],
  };
  const { parse } = await import("@babel/parser");
  let program: B.Program;
  try {
    let comments: B.Comment[] | null | undefined;
    ({ program, comments } = parse(text, {
      sourceType: "unambiguous",
      plugins: pluginsFor(file),
      errorRecovery: true,
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
      allowImportExportEverywhere: true,
      allowUndeclaredExports: true,
    }));
    module.comments = comments ?? [];
  } catch (error) {
    module.parseError = (error as Error).message.split("\n")[0];
    return module;
  }
  module.nodes = collect(program);
  for (const node of module.nodes) moduleOf.set(node, module);
  module.constants = constantsOf(module.nodes);
  bindingsOf(module);
  return module;
}

/** What a parsed file says; its imports are followed through `module.link`. */
export function readSource(module: SourceModule): SourceFacts {
  const facts: SourceFacts = {
    file: module.file,
    imports: [],
    modules: [],
    names: [],
    actions: [],
    unresolvedActions: 0,
    delegates: false,
    setsCredential: false,
    credentialFields: [],
    credentialTargets: [],
    computedTargets: false,
    connectionFields: [],
    configReads: [],
    authHeaders: [],
    envLogins: [],
    subprocess: [],
    rawFetch: [],
    tlsDisabled: [],
    secretLiterals: [],
    capabilities: new Set(),
    allows: [],
  };
  if (module.parseError) {
    facts.parseError = module.parseError;
    return facts;
  }
  for (const comment of module.comments) {
    const allow = ALLOW_COMMENT.exec(comment.value);
    // A reason is what makes an exemption reviewable; without one nothing is allowed.
    if (allow?.[2])
      facts.allows.push({
        rule: allow[1],
        reason: allow[2],
        line: comment.loc?.start.line ?? 0,
      });
  }

  const nodes = module.nodes;
  const configAliases = aliasesOf(nodes);
  // The export first: the calls inside the plugin function are judged against its API parameter.
  for (const node of nodes) {
    if (node.type === "ExportDefaultDeclaration")
      exportOf(facts, node.declaration as B.Node);
    if (node.type === "ExportNamedDeclaration")
      for (const specifier of node.specifiers)
        if (
          specifier.type === "ExportSpecifier" &&
          exportedName(specifier.exported) === "default"
        )
          exportOf(facts, specifier.local);
    // module.exports = plugin; exports.default = plugin
    if (
      node.type === "AssignmentExpression" &&
      isMember(node.left) &&
      ((propertyName(node.left) === "exports" &&
        node.left.object.type === "Identifier" &&
        node.left.object.name === "module") ||
        (propertyName(node.left) === "default" &&
          node.left.object.type === "Identifier" &&
          node.left.object.name === "exports"))
    )
      exportOf(facts, node.right);
  }

  for (const node of nodes) {
    switch (node.type) {
      case "ImportDeclaration":
        importOf(facts, node.source.value, line(node));
        break;
      case "ImportExpression":
      case "CallExpression":
      case "OptionalCallExpression":
        callOf(facts, node);
        break;
      case "Identifier":
        // The global fetch, called or handed on by its name: `fetch(u)`,
        // `const f = fetch`, `{ fetch }`, `fetch.bind(…)`. Asking whether
        // it is there (`typeof fetch`) sends nothing.
        if (
          node.name === "fetch" &&
          refersToValue(node) &&
          !boundAt(node) &&
          !presenceOnly(node)
        )
          facts.rawFetch.push(line(node));
        break;
      case "MemberExpression":
      case "OptionalMemberExpression":
        // globalThis.fetch, (globalThis as any).fetch
        if (
          propertyName(node) === "fetch" &&
          isGlobalObject(node.object) &&
          !presenceOnly(node)
        )
          facts.rawFetch.push(line(node));
        memberOf(facts, node, configAliases);
        break;
      case "VariableDeclarator":
        if (fetchTakenFromGlobal(node.id, node.init))
          facts.rawFetch.push(line(node));
        declaratorOf(facts, node, configAliases);
        break;
      case "AssignmentPattern":
        // function send({ fetch } = globalThis)
        if (fetchTakenFromGlobal(node.left, node.right))
          facts.rawFetch.push(line(node));
        break;
      case "ObjectProperty":
        propertyOf(facts, node);
        break;
      case "AssignmentExpression":
        if (fetchTakenFromGlobal(node.left, node.right))
          facts.rawFetch.push(line(node));
        assignmentOf(facts, node);
        break;
      case "NewExpression":
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "Function"
        )
          facts.capabilities.add("eval");
        break;
    }
  }
  // A place is a line: `fetch(fetch)` or `({ fetch } = globalThis)` is one.
  facts.rawFetch = [...new Set(facts.rawFetch)];
  return facts;
}

function pluginsFor(file: string): ParserPlugin[] {
  if (/\.tsx$/.test(file)) return ["typescript", "jsx"];
  if (/\.[mc]?ts$/.test(file)) return ["typescript"];
  return ["jsx"];
}

/** Every node of the tree, parents before children, without recursion. */
function collect(program: B.Program): B.Node[] {
  const out: B.Node[] = [];
  const stack: B.Node[] = [program];
  while (stack.length) {
    const node = stack.pop() as B.Node;
    out.push(node);
    const children = childrenOf(node);
    for (let i = children.length - 1; i >= 0; i--) {
      parents.set(children[i], node);
      stack.push(children[i]);
    }
  }
  return out;
}

/** A node's child nodes, in source order. */
function childrenOf(node: B.Node): B.Node[] {
  const out: B.Node[] = [];
  for (const key of Object.keys(node)) {
    if (
      key === "loc" ||
      key === "extra" ||
      key === "leadingComments" ||
      key === "trailingComments" ||
      key === "innerComments"
    )
      continue;
    const value = (node as unknown as Record<string, unknown>)[key];
    if (Array.isArray(value)) {
      for (const item of value) if (isNode(item)) out.push(item as B.Node);
    } else if (isNode(value)) out.push(value as B.Node);
  }
  return out;
}

/** Each node's parent, for the reads whose use decides what they are. */
const parents = new WeakMap<B.Node, B.Node>();

/**
 * A read that only asks whether a value is there: `!x`, `Boolean(x)`,
 * `typeof x`, `x ? a : b`, `if (x)`, `x == null`. It does not handle the
 * value, so a health check that reports `hasApiKey` handles no login,
 * and `typeof fetch === "function"` sends no request.
 */
function presenceOnly(node: B.Node): boolean {
  const parent = parents.get(node);
  if (!parent) return false;
  switch (parent.type) {
    case "UnaryExpression":
      return parent.operator === "!" || parent.operator === "typeof";
    case "CallExpression":
      return (
        parent.callee.type === "Identifier" && parent.callee.name === "Boolean"
      );
    case "ConditionalExpression":
    case "IfStatement":
      return parent.test === node;
    case "BinaryExpression":
      return (
        ["==", "===", "!=", "!=="].includes(parent.operator) &&
        [parent.left, parent.right].some(
          (side) =>
            side.type === "NullLiteral" ||
            (side.type === "Identifier" && side.name === "undefined") ||
            (side.type === "StringLiteral" && side.value === ""),
        )
      );
    default:
      return false;
  }
}

function isNode(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { type?: unknown }).type === "string"
  );
}

function line(node: B.Node): number {
  return node.loc?.start.line ?? 0;
}

/**
 * `const NAME = <init>` anywhere in the file, by name. A name bound twice,
 * or bound by a pattern or a loop as well, is dropped: it stands for no
 * single value.
 */
function constantsOf(nodes: B.Node[]): Map<string, B.Node> {
  const seen = new Map<string, B.Node | null>();
  const bind = (name: string, value: B.Node | null) =>
    seen.set(name, seen.has(name) ? null : value);
  for (const node of nodes) {
    if (node.type === "VariableDeclarator") {
      if (node.id.type === "Identifier" && node.init)
        bind(node.id.name, node.init);
      else for (const name of namesIn(node.id)) bind(name, null);
    }
    if (node.type === "FunctionDeclaration" && node.id)
      bind(node.id.name, node);
  }
  const out = new Map<string, B.Node>();
  for (const [name, init] of seen) if (init) out.set(name, init);
  return out;
}

/** The names a declaration's pattern binds. */
function namesIn(pattern: B.Node | null | undefined): string[] {
  if (!pattern) return [];
  switch (pattern.type) {
    case "Identifier":
      return [pattern.name];
    case "ArrayPattern":
      return pattern.elements.flatMap((element) => namesIn(element));
    case "ObjectPattern":
      return pattern.properties.flatMap((property) =>
        namesIn(
          property.type === "RestElement"
            ? property.argument
            : (property.value as B.Node),
        ),
      );
    case "RestElement":
      return namesIn(pattern.argument);
    case "AssignmentPattern":
      return namesIn(pattern.left);
    default:
      return [];
  }
}

/**
 * The `for … of` loop that binds a name where it is used, the nearest one
 * around it: the array it walks, and the name's slot in each element
 * (`for (const [resource, kind] of …)` gives `kind` slot 1).
 */
function loopOf(
  name: B.Identifier,
): { array: B.Node; slot?: number } | undefined {
  for (let node = parents.get(name); node; node = parents.get(node)) {
    if (
      node.type !== "ForOfStatement" ||
      node.left.type !== "VariableDeclaration"
    )
      continue;
    const id = node.left.declarations[0]?.id;
    if (id?.type === "Identifier" && id.name === name.name)
      return { array: node.right };
    if (id?.type === "ArrayPattern") {
      const slot = id.elements.findIndex(
        (element) =>
          element?.type === "Identifier" && element.name === name.name,
      );
      if (slot >= 0) return { array: node.right, slot };
    }
  }
  return undefined;
}

/** The names the global object goes by. */
const GLOBAL_OBJECTS = new Set(["globalThis", "window", "self", "global"]);

/**
 * Whether a value is the global object, through casts: one of its names,
 * not bound by the code itself (`const self = this` is no global).
 */
function isGlobalObject(node: B.Node): boolean {
  const value = unwrap(node);
  return (
    value.type === "Identifier" &&
    GLOBAL_OBJECTS.has(value.name) &&
    !boundAt(value)
  );
}

/**
 * Whether a destructuring takes `fetch` out of the global object:
 * `const { fetch } = globalThis`, `({ fetch: f } = window)`. The name it
 * binds is the code's own from then on, so the global is caught here.
 */
function fetchTakenFromGlobal(
  pattern: B.Node,
  value: B.Node | null | undefined,
): boolean {
  return (
    pattern.type === "ObjectPattern" &&
    !!value &&
    isGlobalObject(value) &&
    pattern.properties.some(
      (property) =>
        property.type === "ObjectProperty" && keyName(property) === "fetch",
    )
  );
}

/**
 * Whether a name is bound where it is used: imported, or bound by a scope
 * around it (`scopeBinds`). A `fetch` bound so is the code's own, such as
 * `const fetch = networkFetch(ctx)`, not the global one.
 */
function boundAt(id: B.Identifier): boolean {
  if (moduleOf.get(id)?.imports.has(id.name)) return true;
  for (let node = parents.get(id); node; node = parents.get(node))
    if (scopeBinds(node, id.name)) return true;
  return false;
}

/**
 * Whether a node binds `name` for the code inside it: a function's
 * parameters or a `var` anywhere in its body, a function or class
 * expression's own name, a catch clause's parameter, a loop's
 * declaration, or a declaration among a block's statements or a
 * switch's cases.
 */
function scopeBinds(node: B.Node, name: string): boolean {
  if (
    "params" in node &&
    node.params.some((param) => namesIn(param).includes(name))
  )
    return true;
  if (("params" in node || node.type === "Program") && varsOf(node).has(name))
    return true;
  switch (node.type) {
    case "FunctionExpression":
    case "ClassExpression":
      return node.id?.name === name;
    case "CatchClause":
      return namesIn(node.param).includes(name);
    case "ForStatement":
      return !!node.init && declares(node.init, name);
    case "ForInStatement":
    case "ForOfStatement":
      return declares(node.left, name);
    case "SwitchStatement":
      return node.cases.some((branch) =>
        branch.consequent.some((statement) => declares(statement, name)),
      );
    case "BlockStatement":
    case "Program":
      return node.body.some((statement) => declares(statement, name));
    default:
      return false;
  }
}

/** The names each function or module binds with `var`, read once per scope. */
const hoisted = new WeakMap<B.Node, Set<string>>();

/**
 * The names a function or the module binds with `var` anywhere in its
 * body outside a nested function: a `var` belongs to the whole function
 * it is written in, not to its block.
 */
function varsOf(scope: B.Node): Set<string> {
  const known = hoisted.get(scope);
  if (known) return known;
  const names = new Set<string>();
  const stack = childrenOf(scope);
  while (stack.length) {
    const node = stack.pop() as B.Node;
    if ("params" in node) continue;
    if (node.type === "VariableDeclaration" && node.kind === "var")
      for (const declarator of node.declarations)
        for (const bound of namesIn(declarator.id)) names.add(bound);
    stack.push(...childrenOf(node));
  }
  hoisted.set(scope, names);
  return names;
}

/**
 * Whether an identifier reads the value a name is bound to, as opposed to
 * naming a property, a member, a method, a label, or a type: `o.fetch`,
 * `{ fetch() {} }` and `typeof fetch` in a type read no global. A value
 * under a cast or an assertion (`fetch as F`, `fetch!`) is still read.
 */
function refersToValue(id: B.Identifier): boolean {
  const parent = parents.get(id);
  if (!parent) return true;
  if (parent.type.startsWith("TS"))
    return "expression" in parent && parent.expression === id;
  switch (parent.type) {
    case "MemberExpression":
    case "OptionalMemberExpression":
      return parent.object === id || parent.computed;
    case "ObjectProperty":
      return parent.value === id || parent.computed;
    case "ObjectMethod":
    case "ClassMethod":
    case "ClassPrivateMethod":
    case "ClassProperty":
    case "ClassAccessorProperty":
      // A private method's key is never computed.
      return parent.key !== id || parent.computed === true;
    case "ExportSpecifier":
      return parent.local === id;
    case "ImportSpecifier":
    case "ImportDefaultSpecifier":
    case "ImportNamespaceSpecifier":
    case "LabeledStatement":
    case "BreakStatement":
    case "ContinueStatement":
      return false;
    default:
      return true;
  }
}

/** Whether a statement declares `name`: a variable, a function, or a class. */
function declares(statement: B.Node, name: string): boolean {
  const declaration =
    statement.type === "ExportNamedDeclaration"
      ? statement.declaration
      : statement;
  if (declaration?.type === "VariableDeclaration")
    return declaration.declarations.some((declarator) =>
      namesIn(declarator.id).includes(name),
    );
  return (
    (declaration?.type === "FunctionDeclaration" ||
      declaration?.type === "ClassDeclaration") &&
    declaration.id?.name === name
  );
}

/** The names a module imports and exports. */
function bindingsOf(module: SourceModule): void {
  for (const node of module.nodes) {
    if (node.type === "ImportDeclaration")
      for (const specifier of node.specifiers)
        module.imports.set(specifier.local.name, {
          from: node.source.value,
          name:
            specifier.type === "ImportSpecifier"
              ? exportedName(specifier.imported)
              : specifier.type === "ImportDefaultSpecifier"
                ? "default"
                : "*",
        });
    if (node.type === "ExportAllDeclaration")
      module.exportsAll.push(node.source.value);
    if (node.type === "ExportDefaultDeclaration") {
      const declaration = node.declaration as B.Node;
      if (declaration.type === "Identifier")
        module.exports.set("default", declaration.name);
      else {
        module.constants.set(DEFAULT_EXPORT, declaration);
        module.exports.set("default", DEFAULT_EXPORT);
      }
    }
    if (node.type !== "ExportNamedDeclaration") continue;
    const declaration = node.declaration;
    if (declaration?.type === "VariableDeclaration")
      for (const declarator of declaration.declarations)
        if (declarator.id.type === "Identifier")
          module.exports.set(declarator.id.name, declarator.id.name);
    if (declaration?.type === "FunctionDeclaration" && declaration.id)
      module.exports.set(declaration.id.name, declaration.id.name);
    for (const specifier of node.specifiers)
      if (specifier.type === "ExportSpecifier")
        module.exports.set(
          exportedName(specifier.exported),
          node.source
            ? { from: node.source.value, name: specifier.local.name }
            : specifier.local.name,
        );
  }
}

/** How many constants and imports a read follows before it gives up, which also ends a cycle. */
const MAX_STEPS = 8;

/**
 * The node a value stands for: through casts and parentheses, the
 * constants of the file it is written in, imports of other files, named
 * or through a namespace, and the properties of objects, a helper's
 * returned object included.
 */
function resolve(
  node: B.Node | null | undefined,
  steps = 0,
): B.Node | undefined {
  if (!node) return undefined;
  const value = unwrap(node);
  const module = moduleOf.get(value);
  if (value.type === "Identifier") {
    if (!module || steps >= MAX_STEPS) return undefined;
    const local = module.constants.get(value.name);
    if (local) return resolve(local, steps + 1);
    const imported = module.imports.get(value.name);
    // A namespace stands for no single value; its members resolve below.
    return imported && imported.name !== "*"
      ? resolve(exported(module, imported, steps), steps + 1)
      : undefined;
  }
  // schemas.STRICT, through `import * as schemas from "./schemas.js"`
  if (isMember(value) && value.object.type === "Identifier" && module) {
    const namespace = module.imports.get(value.object.name);
    const name = propertyName(value);
    const found =
      namespace?.name === "*" && name && steps < MAX_STEPS
        ? exported(module, { from: namespace.from, name }, steps)
        : undefined;
    if (found) return resolve(found, steps + 1);
  }
  // calendarSchemas.list, apiBase(config).target: a property of an object
  if (isMember(value) && steps < MAX_STEPS) {
    const name = propertyName(value);
    const object = name ? objectOf(value.object, steps + 1) : undefined;
    const property = object?.properties.find(
      (p) => p.type === "ObjectProperty" && keyName(p) === name,
    );
    if (property?.type === "ObjectProperty")
      return resolve(property.value as B.Node, steps + 1);
  }
  return value;
}

/** The node another module exports under a name, following re-exports. */
function exported(
  importer: SourceModule,
  binding: Binding,
  steps: number,
): B.Node | undefined {
  const module = importer.link?.(binding.from);
  if (!module || steps >= MAX_STEPS) return undefined;
  const entry = module.exports.get(binding.name);
  if (typeof entry === "string") {
    const local = module.constants.get(entry);
    if (local) return local;
    const imported = module.imports.get(entry);
    return imported ? exported(module, imported, steps + 1) : undefined;
  }
  if (entry) return exported(module, entry, steps + 1);
  for (const from of module.exportsAll) {
    const found = exported(module, { from, name: binding.name }, steps + 1);
    if (found) return found;
  }
  return undefined;
}

function keyName(node: B.ObjectProperty | B.ObjectMethod): string | undefined {
  if (node.computed) {
    return node.key.type === "StringLiteral" ? node.key.value : undefined;
  }
  if (node.key.type === "Identifier") return node.key.name;
  if (node.key.type === "StringLiteral") return node.key.value;
  return undefined;
}

type Member = B.MemberExpression | B.OptionalMemberExpression;

function isMember(node: B.Node | undefined): node is Member {
  return (
    node?.type === "MemberExpression" ||
    node?.type === "OptionalMemberExpression"
  );
}

function exportedName(node: B.Identifier | B.StringLiteral): string {
  return node.type === "Identifier" ? node.name : node.value;
}

/**
 * The plugin a module exports, by its form: a function (whose first
 * parameter is the API it registers on), a plain object, or a value
 * computed at run time.
 */
function exportOf(facts: SourceFacts, declaration: B.Node): void {
  const exported = resolve(declaration) ?? declaration;
  const value = factoryPlugin(exported) ?? exported;
  switch (value.type) {
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression": {
      facts.exportForm = "function";
      const api = value.params[0];
      if (api?.type === "Identifier") apiParams.set(facts, api.name);
      return;
    }
    case "ObjectExpression": {
      facts.exportForm = "object";
      const name = value.properties.find(
        (p) => p.type === "ObjectProperty" && keyName(p) === "name",
      ) as B.ObjectProperty | undefined;
      facts.objectName = name
        ? fixedString(resolve(name.value as B.Node))
        : undefined;
      return;
    }
    default:
      facts.exportForm = "computed";
  }
}

/**
 * The plugin function a factory call returns: `export default decision()`,
 * whose body ends in `return function plugin(rl) { … }`. Every `return`
 * of its body must give a function.
 */
function factoryPlugin(call: B.Node): B.Node | undefined {
  if (call.type !== "CallExpression") return undefined;
  const factory = resolve(call.callee as B.Node);
  if (!isFunction(factory)) return undefined;
  const plugins = returnsOf(factory).map((value) => resolve(value));
  return plugins.length > 0 && plugins.every(isFunction)
    ? plugins.at(-1)
    : undefined;
}

/** What a function can return: an arrow's expression, or every `return` in its body outside nested functions. */
function returnsOf(fn: FunctionNode): Array<B.Node | null | undefined> {
  if (fn.body.type !== "BlockStatement") return [fn.body];
  const out: Array<B.Node | null | undefined> = [];
  const stack: B.Node[] = [fn.body];
  while (stack.length) {
    const node = stack.pop() as B.Node;
    if (node.type === "ReturnStatement") out.push(node.argument);
    if (isFunction(node) || node.type === "ClassBody") continue;
    for (const key of Object.keys(node)) {
      if (key === "loc" || key.endsWith("Comments")) continue;
      const value = (node as unknown as Record<string, unknown>)[key];
      for (const child of Array.isArray(value) ? value : [value])
        if (isNode(child)) stack.push(child as B.Node);
    }
  }
  return out;
}

type FunctionNode =
  | B.ArrowFunctionExpression
  | B.FunctionExpression
  | B.FunctionDeclaration;

function isFunction(node: B.Node | null | undefined): node is FunctionNode {
  return (
    node?.type === "ArrowFunctionExpression" ||
    node?.type === "FunctionExpression" ||
    node?.type === "FunctionDeclaration"
  );
}

/** The API parameter of each file's exported plugin function, while it is read. */
const apiParams = new WeakMap<SourceFacts, string>();

/** A node without the casts and parentheses around it. */
function unwrap(node: B.Node): B.Node {
  while (
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "TSTypeAssertion" ||
    node.type === "ParenthesizedExpression"
  )
    node = node.expression;
  return node;
}

function propertyName(node: Member): string | undefined {
  if (!node.computed && node.property.type === "Identifier")
    return node.property.name;
  if (node.computed && node.property.type === "StringLiteral")
    return node.property.value;
  return undefined;
}

/** A string the code fixes: a literal, or a template with no `${}`. */
function fixedString(node: B.Node | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === "StringLiteral") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0)
    return node.quasis.map((q) => q.value.cooked ?? q.value.raw).join("");
  return undefined;
}

/** `<anything>.connection.config`. */
function isConnectionConfig(node: B.Node | undefined): boolean {
  if (!isMember(node) || propertyName(node) !== "config") return false;
  const object = node.object;
  return isMember(object) && propertyName(object) === "connection";
}

/** A value that is the connection config, through `?? {}`, `|| {}`, casts. */
function isConfigValue(
  node: B.Node | null | undefined,
  aliases: Set<string>,
): boolean {
  if (!node) return false;
  const value = unwrap(node);
  switch (value.type) {
    case "LogicalExpression":
      return isConfigValue(value.left, aliases);
    case "Identifier":
      return aliases.has(value.name);
    default:
      return isConnectionConfig(value);
  }
}

/** Names bound to the connection config (`const cfg = ctx.connection.config`). */
function aliasesOf(nodes: B.Node[]): Set<string> {
  const aliases = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const node of nodes)
      if (
        node.type === "VariableDeclarator" &&
        node.id.type === "Identifier" &&
        !aliases.has(node.id.name) &&
        isConfigValue(node.init, aliases)
      ) {
        aliases.add(node.id.name);
        grew = true;
      }
  }
  return aliases;
}

function importOf(facts: SourceFacts, module: string, at: number): void {
  if (module.startsWith(".")) facts.imports.push(module);
  else facts.modules.push(module);
  if (SUBPROCESS_MODULES.has(module))
    facts.subprocess.push({ module, line: at });
  if (RAW_NETWORK_MODULES.has(module)) facts.capabilities.add("raw network");
}

function callOf(
  facts: SourceFacts,
  node: B.CallExpression | B.OptionalCallExpression | B.ImportExpression,
): void {
  if (node.type === "ImportExpression") {
    const module = fixedString(resolve(node.source));
    if (module) importOf(facts, module, line(node));
    return;
  }
  // (api.registerAction as Register)(name, def): the call, through casts and parentheses.
  const callee = unwrap(node.callee as B.Node);
  // require("x"), import("x")
  if (
    (callee.type === "Identifier" && callee.name === "require") ||
    callee.type === "Import"
  ) {
    const module = fixedString(resolve(node.arguments[0] as B.Node));
    if (module) importOf(facts, module, line(node));
    return;
  }
  if (callee.type === "Identifier" && callee.name === "eval") {
    facts.capabilities.add("eval");
    return;
  }
  if (callee.type === "Identifier" && callee.name === "staticCredential") {
    credentialOf(facts, node.arguments[0] as B.Node);
    return;
  }
  // The plugin function handing its API to a helper: plugin.register(api).
  const api = apiParams.get(facts);
  if (
    api &&
    node.arguments.some((a) => a.type === "Identifier" && a.name === api)
  )
    facts.delegates = true;
  if (!isMember(callee)) return;
  const method = propertyName(callee);
  if (
    method &&
    (method === "spawn" || method === "spawnSync") &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Bun"
  ) {
    facts.subprocess.push({ module: `Bun.${method}`, line: line(node) });
    return;
  }
  const args = node.arguments as B.Node[];
  switch (method) {
    case "setName": {
      facts.names.push({
        name: fixedString(resolve(args[0])),
        line: line(node),
      });
      return;
    }
    case "setVersion":
      facts.version ??= fixedString(resolve(args[0]));
      return;
    case "setCredential":
      facts.setsCredential = true;
      return;
    case "setConnectionSchema":
      facts.connectionFields.push(...fieldsOf(resolve(args[0])));
      return;
    case "registerAction":
      actionOf(facts, node, args);
      return;
    case "set":
    case "append":
    case "setRequestHeader":
    case "setHeader":
    case "header": {
      // headers.set("Authorization", token)
      const name = fixedString(resolve(args[0]));
      if (name && AUTHORIZATION.test(name) && args[1] && builtHeader(args[1]))
        facts.authHeaders.push(line(node));
      return;
    }
  }
}

/** A `staticCredential({ local, targets })`: the fields it signs with and where it may go. */
function credentialOf(facts: SourceFacts, arg: B.Node | undefined): void {
  const spec = resolve(arg);
  if (spec?.type !== "ObjectExpression") return;
  for (const property of spec.properties) {
    if (property.type !== "ObjectProperty") continue;
    const key = keyName(property);
    const value = resolve(property.value as B.Node);
    if (key === "local" && value?.type === "ObjectExpression")
      for (const part of value.properties)
        if (part.type === "ObjectProperty")
          facts.credentialFields.push(...fieldNamesOf(part.value as B.Node));
    if (key === "targets") {
      // An object of targets, or a function of the config that returns one.
      const objects = isFunction(value)
        ? returnsOf(value).map((returned) => objectOf(returned))
        : [objectOf(value)];
      for (const targets of objects)
        if (targets) targetsOf(facts, targets);
        else facts.computedTargets = true;
    }
  }
}

/** The config fields a `local` part reads: `"apiKey"`, `{ field }`, `{ concat: [...] }`. */
function fieldNamesOf(part: B.Node): string[] {
  const node = resolve(part) ?? part;
  const fixed = fixedString(node);
  if (fixed !== undefined) return [fixed];
  if (node.type !== "ObjectExpression") return [];
  const out: string[] = [];
  for (const property of node.properties) {
    if (property.type !== "ObjectProperty") continue;
    const key = keyName(property);
    if (key === "field") {
      const field = fixedString(resolve(property.value as B.Node));
      if (field) out.push(field);
    }
    if (key === "concat" && property.value.type === "ArrayExpression")
      for (const element of property.value.elements)
        if (element) out.push(...fieldNamesOf(element as B.Node));
  }
  return out;
}

function targetsOf(facts: SourceFacts, targets: B.ObjectExpression): void {
  for (const target of targets.properties) {
    if (target.type !== "ObjectProperty") continue;
    const value = objectOf(target.value as B.Node);
    if (!value) {
      facts.computedTargets = true;
      continue;
    }
    for (const field of value.properties) {
      if (field.type !== "ObjectProperty" || keyName(field) !== "baseUrl")
        continue;
      const urls = urlsOf(field.value as B.Node);
      if (!urls) facts.computedTargets = true;
      else
        for (const url of urls)
          facts.credentialTargets.push({ url, line: line(field) });
    }
  }
}

/**
 * Every value a value can be: one, through `resolve`, or several, through
 * both branches of a condition, every value of an object looked up by a
 * key the code computes (`ORIGINS[region]`), a property of each object a
 * value can be (`REGIONS[region].track`), and each element a `for … of`
 * loop over an array gives its variable. `undefined` when one of them
 * cannot be read.
 */
function choicesOf(
  node: B.Node | null | undefined,
  steps = 0,
): B.Node[] | undefined {
  if (!node || steps >= MAX_STEPS) return undefined;
  const all = (lists: Array<B.Node[] | undefined>) =>
    lists.every((list) => list !== undefined)
      ? (lists as B.Node[][]).flat()
      : undefined;
  const raw = unwrap(node);
  const value = resolve(raw);
  if (!value) {
    // for (const [resource, kind] of [ … ]): every element's slot
    const loop = raw.type === "Identifier" ? loopOf(raw) : undefined;
    const array = loop && resolve(loop.array);
    if (!loop || array?.type !== "ArrayExpression") return undefined;
    return all(
      array.elements.map((element) => {
        if (!element || element.type === "SpreadElement") return undefined;
        if (loop.slot === undefined) return choicesOf(element, steps + 1);
        const tuple = resolve(element);
        const slot =
          tuple?.type === "ArrayExpression"
            ? tuple.elements[loop.slot]
            : undefined;
        return slot && slot.type !== "SpreadElement"
          ? choicesOf(slot, steps + 1)
          : undefined;
      }),
    );
  }
  if (value.type === "ConditionalExpression")
    return all([
      choicesOf(value.consequent, steps + 1),
      choicesOf(value.alternate, steps + 1),
    ]);
  if (isMember(value)) {
    // resolve reads a property of one object; here the object can be several
    const objects = choicesOf(value.object, steps + 1)?.map((owner) =>
      objectOf(owner, steps + 1),
    );
    if (!objects || objects.some((object) => !object)) return undefined;
    const name = propertyName(value);
    const properties = (objects as B.ObjectExpression[]).flatMap((object) =>
      object.properties.filter(
        (p): p is B.ObjectProperty =>
          p.type === "ObjectProperty" &&
          (name === undefined || keyName(p) === name),
      ),
    );
    if (name !== undefined && properties.length !== objects.length)
      return undefined;
    return all(
      properties.map((property) =>
        choicesOf(property.value as B.Node, steps + 1),
      ),
    );
  }
  return [value];
}

/**
 * Every URL a base URL can be, `*` standing for a part the config fills:
 * a fixed string, a template, codemode's `configBase`, or a helper that
 * returns one, for each value `choicesOf` finds. `undefined` when one of
 * them cannot be read.
 */
function urlsOf(node: B.Node | undefined, steps = 0): string[] | undefined {
  const choices = choicesOf(node, steps);
  if (!choices || steps >= MAX_STEPS) return undefined;
  const each = (nodes: B.Node[]) => {
    const urls = nodes.map((value) => urlsOf(value, steps + 1));
    return urls.every((url) => url !== undefined) ? urls.flat() : undefined;
  };
  if (choices.length !== 1) return each(choices);
  const value = choices[0];
  const fixed = fixedString(value);
  if (fixed !== undefined) return [fixed];
  if (value.type === "TemplateLiteral") {
    const [head, ...rest] = value.quasis.map(
      (q) => q.value.cooked ?? q.value.raw,
    );
    const tail = `*${rest.join("*")}`;
    if (/^[a-z][a-z\d+.-]*:\/\//i.test(head)) return [head + tail];
    // `${base}/v1`: the scheme is the first value's.
    if (head !== "" || !value.expressions[0]) return undefined;
    return urlsOf(value.expressions[0] as B.Node, steps + 1)?.map(
      (prefix) => prefix + tail.slice(1),
    );
  }
  if (value.type !== "CallExpression") return undefined;
  const builder = codemodeImport(value.callee as B.Node);
  if (builder !== undefined)
    return Object.hasOwn(CODEMODE_URL_BUILDERS, builder)
      ? [CODEMODE_URL_BUILDERS[builder]]
      : undefined;
  const helper = resolve(value.callee as B.Node);
  return isFunction(helper)
    ? each(returnsOf(helper).filter((r): r is B.Node => !!r))
    : undefined;
}

/** The field names of a connection schema: a field map or a TypeBox / JSON Schema object. */
function fieldsOf(node: B.Node | undefined): string[] {
  if (!node) return [];
  if (node.type === "CallExpression") {
    const inner = resolve(node.arguments[0] as B.Node);
    return inner?.type === "ObjectExpression" ? keysOf(inner) : [];
  }
  if (node.type !== "ObjectExpression") return [];
  const properties = node.properties.find(
    (p) => p.type === "ObjectProperty" && keyName(p) === "properties",
  ) as B.ObjectProperty | undefined;
  const fields = properties && resolve(properties.value as B.Node);
  return keysOf(fields?.type === "ObjectExpression" ? fields : node);
}

function keysOf(node: B.ObjectExpression): string[] {
  return node.properties.flatMap((p) =>
    p.type === "ObjectProperty" || p.type === "ObjectMethod"
      ? (keyName(p) ?? [])
      : [],
  );
}

function actionOf(
  facts: SourceFacts,
  node: B.CallExpression | B.OptionalCallExpression,
  args: B.Node[],
): void {
  // A name the code computes reads as `*`: the definition is still checked.
  const name = actionName(args[0]) ?? "*";
  const built = builtAction(args[1]);
  if (built) {
    facts.actions.push({ name, line: line(node), ...built });
    return;
  }
  const definition = resolve(args[1]);
  if (definition?.type !== "ObjectExpression") {
    facts.unresolvedActions++;
    return;
  }
  const spread = definition.properties.some((p) => p.type === "SpreadElement");
  const field = (key: string) =>
    definition.properties.find(
      (p) =>
        (p.type === "ObjectProperty" || p.type === "ObjectMethod") &&
        keyName(p) === key,
    ) as B.ObjectProperty | B.ObjectMethod | undefined;

  const access = field("access");
  const accessValue =
    access?.type === "ObjectProperty"
      ? fixedString(resolve(access.value as B.Node))
      : undefined;

  const description = field("description");
  let described: ActionFact["description"];
  if (!description) described = spread ? "unknown" : "missing";
  else if (description.type !== "ObjectProperty") described = "unknown";
  else {
    const text = fixedString(resolve(description.value as B.Node));
    described =
      text === undefined ? "unknown" : text.trim() ? "present" : "missing";
  }

  const input = field("inputSchema");
  facts.actions.push({
    name,
    line: line(node),
    access: access
      ? (accessValue ?? "computed")
      : spread
        ? "computed"
        : undefined,
    description: described,
    input:
      input?.type === "ObjectProperty"
        ? inputOf(input.value as B.Node)
        : input
          ? "unknown"
          : "none",
  });
}

/** An action's name: fixed, or a template whose computed parts read as `*` (`${resource}.create` is `*.create`). */
function actionName(node: B.Node | undefined): string | undefined {
  const value = resolve(node);
  if (value?.type !== "TemplateLiteral") return fixedString(value);
  return value.quasis.map((q) => q.value.cooked ?? q.value.raw).join("*");
}

/** An action one of codemode's builders makes: `shellRunAction({ … })`, imported by name or through a namespace. */
function builtAction(
  node: B.Node | undefined,
): (typeof CODEMODE_ACTION_BUILDERS)[string] | undefined {
  const call = node && unwrap(node);
  if (call?.type !== "CallExpression") return undefined;
  const builder = codemodeImport(call.callee as B.Node);
  return builder !== undefined &&
    Object.hasOwn(CODEMODE_ACTION_BUILDERS, builder)
    ? CODEMODE_ACTION_BUILDERS[builder]
    : undefined;
}

/** The name a value has in codemode, when it is imported from codemode by name or through a namespace. */
function codemodeImport(node: B.Node): string | undefined {
  const value = unwrap(node);
  const module = moduleOf.get(value);
  let binding: Binding | undefined;
  if (value.type === "Identifier") binding = module?.imports.get(value.name);
  else if (isMember(value) && value.object.type === "Identifier") {
    const namespace = module?.imports.get(value.object.name);
    const name = propertyName(value);
    if (namespace?.name === "*" && name)
      binding = { from: namespace.from, name };
  }
  return binding && CODEMODE_MODULES.has(binding.from)
    ? binding.name
    : undefined;
}

/**
 * What kind of input schema a node is, and whether an object one is
 * closed. A helper that returns a schema is judged by what it returns.
 */
function inputOf(
  node: B.Node | null | undefined,
  steps = 0,
): ActionFact["input"] {
  const choices = choicesOf(node, steps);
  if (!choices) return "unknown";
  return choices.length === 1
    ? inputOfValue(choices[0], steps)
    : everyBranch(choices.map((value) => inputOfValue(value, steps + 1)));
}

/** What kind of input schema one value is. */
function inputOfValue(node: B.Node, steps: number): ActionFact["input"] {
  if (node.type === "CallExpression") {
    // t.Object(props, options), Type.Object(...)
    if (isMember(node.callee) && propertyName(node.callee) === "Object")
      return node.arguments[1]
        ? optionsClose(node.arguments[1] as B.Node, steps)
        : "open";
    // t.Union([a, b]): closed when every member is
    if (isMember(node.callee) && propertyName(node.callee) === "Union") {
      const members = resolve(node.arguments[0] as B.Node);
      if (members?.type !== "ArrayExpression" || steps >= MAX_STEPS)
        return "unknown";
      return everyBranch(
        members.elements.map((member) =>
          member && member.type !== "SpreadElement"
            ? inputOf(member, steps + 1)
            : "unknown",
        ),
      );
    }
    // strictObject(props), queryInput(sObject)
    const returned = returnedBy(resolve(node.callee as B.Node));
    return returned && steps < MAX_STEPS
      ? inputOf(returned, steps + 1)
      : "unknown";
  }
  if (node.type !== "ObjectExpression") return "unknown";
  if (node.properties.length === 0) return "none";
  const type = node.properties.find(
    (p) => p.type === "ObjectProperty" && keyName(p) === "type",
  ) as B.ObjectProperty | undefined;
  if (type) {
    // A JSON Schema written out; only an object one has fields to close.
    const kind = fixedString(resolve(type.value as B.Node));
    if (kind === undefined) return "unknown";
    if (kind !== "object") return "closed";
    return closedBy(node) ?? "open";
  }
  // A field map: every entry describes one field.
  const fieldMap = node.properties.every(
    (p) =>
      p.type === "ObjectProperty" &&
      (p.value.type === "ObjectExpression" || p.value.type === "Identifier"),
  );
  return fieldMap ? "fieldMap" : "unknown";
}

/** Whether `t.Object` options close it, in every value they can be. */
function optionsClose(
  node: B.Node,
  steps: number,
): "closed" | "open" | "unknown" {
  const choices = choicesOf(node, steps);
  if (!choices) return "unknown";
  return everyBranch(
    choices.map((value) => {
      const options = objectOf(value, steps + 1);
      return options ? (closedBy(options) ?? "open") : "unknown";
    }),
  );
}

/** Several branches as one: open if any is, closed only if all are. */
function everyBranch(
  inputs: ActionFact["input"][],
): "closed" | "open" | "unknown" {
  if (inputs.includes("open")) return "open";
  return inputs.length > 0 && inputs.every((input) => input === "closed")
    ? "closed"
    : "unknown";
}

/** The one value a function returns: an arrow's expression, or the only `return` in its body. */
function returnedBy(fn: B.Node | undefined): B.Node | undefined {
  if (!isFunction(fn)) return undefined;
  const returned = returnsOf(fn);
  return returned.length === 1 ? (returned[0] ?? undefined) : undefined;
}

/** The object a value stands for, a helper's returned object included: `...atLeastOne(fields)`. */
function objectOf(
  node: B.Node | null | undefined,
  steps = 0,
): B.ObjectExpression | undefined {
  const value = resolve(node);
  if (value?.type === "ObjectExpression") return value;
  if (value?.type !== "CallExpression" || steps >= MAX_STEPS) return undefined;
  return objectOf(returnedBy(resolve(value.callee as B.Node)), steps + 1);
}

/**
 * What options say about `additionalProperties`, the last word winning,
 * spreads of known objects included: `closed`, `open`, `unknown` when a
 * spread or the value cannot be read, `undefined` when they do not say.
 */
function closedBy(
  options: B.ObjectExpression,
): "closed" | "open" | "unknown" | undefined {
  let said: "closed" | "open" | "unknown" | undefined;
  for (const property of options.properties) {
    if (property.type === "SpreadElement") {
      const spread = objectOf(property.argument);
      said = spread ? (closedBy(spread) ?? said) : "unknown";
    } else if (
      property.type === "ObjectProperty" &&
      keyName(property) === "additionalProperties"
    )
      said = additionalOf(resolve(property.value as B.Node));
  }
  return said;
}

/** `additionalProperties: false` closes; `true` or a schema for the extras opens. */
function additionalOf(
  value: B.Node | undefined,
): "closed" | "open" | "unknown" {
  if (!value) return "unknown";
  const flag = booleanOf(value);
  if (flag !== undefined) return flag ? "open" : "closed";
  return value.type === "ObjectExpression" || value.type === "CallExpression"
    ? "open"
    : "unknown";
}

/** A boolean the code writes: `true`, `false`, or `!0` and `!1` as minifiers write them. */
function booleanOf(node: B.Node): boolean | undefined {
  if (node.type === "BooleanLiteral") return node.value;
  if (
    node.type === "UnaryExpression" &&
    node.operator === "!" &&
    node.argument.type === "NumericLiteral"
  )
    return !node.argument.value;
  return undefined;
}

function memberOf(
  facts: SourceFacts,
  node: Member,
  aliases: Set<string>,
): void {
  // Asking whether a field or variable is set reads no login.
  const name = propertyName(node);
  if (!name || presenceOnly(node)) return;
  if (isConfigValue(node.object, aliases))
    facts.configReads.push({ field: name, line: line(node) });
  if (isProcessEnv(node.object) && isLoginName(name))
    facts.envLogins.push({ name, line: line(node) });
}

function isProcessEnv(node: B.Node): boolean {
  return (
    isMember(node) &&
    propertyName(node) === "env" &&
    node.object.type === "Identifier" &&
    node.object.name === "process"
  );
}

function declaratorOf(
  facts: SourceFacts,
  node: B.VariableDeclarator,
  aliases: Set<string>,
): void {
  // const { apiKey } = ctx.connection.config;  const { API_TOKEN } = process.env;
  if (node.id.type === "ObjectPattern" && node.init) {
    const fromConfig = isConfigValue(node.init, aliases);
    const fromEnv = isProcessEnv(node.init);
    if (fromConfig || fromEnv)
      for (const property of node.id.properties) {
        if (property.type !== "ObjectProperty") continue;
        const name = keyName(property);
        if (!name) continue;
        if (fromConfig)
          facts.configReads.push({ field: name, line: line(node) });
        if (fromEnv && isLoginName(name))
          facts.envLogins.push({ name, line: line(node) });
      }
  }
  if (node.id.type === "Identifier" && node.init)
    secretLiteral(facts, node.id.name, node.init);
}

function propertyOf(facts: SourceFacts, node: B.ObjectProperty): void {
  const key = keyName(node);
  if (!key) return;
  const value = node.value as B.Node;
  if (AUTHORIZATION.test(key) && builtHeader(value))
    facts.authHeaders.push(line(node));
  if (
    key === "rejectUnauthorized" &&
    booleanOf(resolve(value) ?? value) === false
  )
    facts.tlsDisabled.push(line(node));
  secretLiteral(facts, key, value);
}

function assignmentOf(facts: SourceFacts, node: B.AssignmentExpression): void {
  if (!isMember(node.left)) return;
  const name = propertyName(node.left);
  if (!name) return;
  // headers.Authorization = token; headers["Authorization"] = token
  if (AUTHORIZATION.test(name) && builtHeader(node.right))
    facts.authHeaders.push(line(node));
  // process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"
  if (name === "NODE_TLS_REJECT_UNAUTHORIZED" && isProcessEnv(node.left.object))
    facts.tlsDisabled.push(line(node));
  secretLiteral(facts, name, node.right);
}

/** Values a header cannot hold: an OAuth definition's `authorization: { url }` is an endpoint. */
const NOT_A_HEADER = new Set([
  "ObjectExpression",
  "ArrayExpression",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ClassExpression",
  "NullLiteral",
  "BooleanLiteral",
  "NumericLiteral",
]);

/** An `Authorization` value the code builds: not a fixed string, and something a header can hold. */
function builtHeader(node: B.Node): boolean {
  const value = resolve(node) ?? unwrap(node);
  return fixedString(value) === undefined && !NOT_A_HEADER.has(value.type);
}

/**
 * A login-named variable or field set to a literal that reads as a secret:
 * long, no spaces, random enough, and not a placeholder, a URL, a file
 * path, a cookie's name, or the name of an environment variable
 * (`MSSQL_PASSWORD`) or a field (`deliveryAccessToken`,
 * `client_secret_value`), as a credential's `local` names its fields.
 */
function secretLiteral(facts: SourceFacts, name: string, value: B.Node): void {
  if (!isLoginName(name)) return;
  const text = fixedString(value);
  if (text === undefined || !looksSecret(text)) return;
  facts.secretLiterals.push({ name, line: line(value) });
}

function looksSecret(text: string): boolean {
  if (text.length < 16 || /\s/.test(text)) return false;
  if (/^[A-Z0-9_]+$/.test(text)) return false; // an environment variable's name
  if (/^[a-z]+(?:[A-Z][a-z]+)+$|^[a-z]+(?:[_-][a-z]+)+$/.test(text))
    return false; // a field's name
  if (/^(\/|\.{1,2}\/|~\/)/.test(text)) return false; // a file path
  if (/^__(Host|Secure)-/.test(text)) return false; // a cookie's name
  if (/:\/\//.test(text) || PLACEHOLDER.test(text)) return false;
  return entropy(text) >= 3.5;
}

/** Shannon entropy in bits per character. */
function entropy(text: string): number {
  const counts = new Map<string, number>();
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / text.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}
