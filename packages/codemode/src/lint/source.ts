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
  /** `registerAction` calls whose name or definition is computed. */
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
  /** Credential target base URLs written as literals. */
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

export interface ActionFact {
  name: string;
  line: number;
  /** `read`/`write`, `undefined` when absent, `"computed"` when not a literal. */
  access?: string;
  description: "present" | "missing" | "unknown";
  input: "none" | "fieldMap" | "closed" | "open" | "unknown";
}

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

export async function readSource(
  file: string,
  text: string,
): Promise<SourceFacts> {
  const facts: SourceFacts = {
    file,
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
    tlsDisabled: [],
    secretLiterals: [],
    capabilities: new Set(),
    allows: [],
  };
  const { parse } = await import("@babel/parser");
  let program: B.Program;
  let comments: B.Comment[];
  try {
    let parsed: B.Comment[] | null | undefined;
    ({ program, comments: parsed } = parse(text, {
      sourceType: "unambiguous",
      plugins: pluginsFor(file),
      errorRecovery: true,
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
      allowImportExportEverywhere: true,
      allowUndeclaredExports: true,
    }));
    comments = parsed ?? [];
  } catch (error) {
    facts.parseError = (error as Error).message.split("\n")[0];
    return facts;
  }
  for (const comment of comments) {
    const allow = ALLOW_COMMENT.exec(comment.value);
    // A reason is what makes an exemption reviewable; without one nothing is allowed.
    if (allow?.[2])
      facts.allows.push({
        rule: allow[1],
        reason: allow[2],
        line: comment.loc?.start.line ?? 0,
      });
  }

  const nodes = collect(program);
  const constants = constantsOf(nodes);
  const configAliases = aliasesOf(nodes);
  // The export first: the calls inside the plugin function are judged against its API parameter.
  for (const node of nodes) {
    if (node.type === "ExportDefaultDeclaration")
      exportOf(facts, node.declaration as B.Node, constants);
    if (node.type === "ExportNamedDeclaration")
      for (const specifier of node.specifiers)
        if (
          specifier.type === "ExportSpecifier" &&
          exportedName(specifier.exported) === "default"
        )
          exportOf(facts, specifier.local, constants);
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
      exportOf(facts, node.right, constants);
  }

  for (const node of nodes) {
    switch (node.type) {
      case "ImportDeclaration":
        importOf(facts, node.source.value, line(node));
        break;
      case "ImportExpression":
      case "CallExpression":
      case "OptionalCallExpression":
        callOf(facts, node, constants);
        break;
      case "MemberExpression":
      case "OptionalMemberExpression":
        memberOf(facts, node, configAliases);
        break;
      case "VariableDeclarator":
        declaratorOf(facts, node, configAliases);
        break;
      case "ObjectProperty":
        propertyOf(facts, node);
        break;
      case "AssignmentExpression":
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
    const parent = node;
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
        for (let i = value.length - 1; i >= 0; i--)
          if (isNode(value[i])) {
            parents.set(value[i] as B.Node, parent);
            stack.push(value[i] as B.Node);
          }
      } else if (isNode(value)) {
        parents.set(value as B.Node, parent);
        stack.push(value as B.Node);
      }
    }
  }
  return out;
}

/** Each node's parent, for the reads whose use decides what they are. */
const parents = new WeakMap<B.Node, B.Node>();

/**
 * A read that only asks whether a value is there: `!x`, `Boolean(x)`,
 * `typeof x`, `x ? a : b`, `if (x)`, `x == null`. It does not handle the
 * value, so a health check that reports `hasApiKey` handles no login.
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

/** `const NAME = <init>` anywhere in the file, by name; a name bound twice is dropped. */
function constantsOf(nodes: B.Node[]): Map<string, B.Node> {
  const seen = new Map<string, B.Node | null>();
  const bind = (name: string, value: B.Node) =>
    seen.set(name, seen.has(name) ? null : value);
  for (const node of nodes) {
    if (
      node.type === "VariableDeclarator" &&
      node.id.type === "Identifier" &&
      node.init
    )
      bind(node.id.name, node.init);
    if (node.type === "FunctionDeclaration" && node.id)
      bind(node.id.name, node);
  }
  const out = new Map<string, B.Node>();
  for (const [name, init] of seen) if (init) out.set(name, init);
  return out;
}

/** The node a value stands for: through casts, parentheses and up to three constants. */
function resolve(
  node: B.Node | null | undefined,
  constants: Map<string, B.Node>,
  depth = 0,
): B.Node | undefined {
  if (!node) return undefined;
  const value = unwrap(node);
  if (value.type !== "Identifier") return value;
  return depth < 3
    ? resolve(constants.get(value.name), constants, depth + 1)
    : undefined;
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
function exportOf(
  facts: SourceFacts,
  declaration: B.Node,
  constants: Map<string, B.Node>,
): void {
  const value = resolve(declaration, constants) ?? declaration;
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
      facts.objectName = name ? fixedString(name.value as B.Node) : undefined;
      return;
    }
    default:
      facts.exportForm = "computed";
  }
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
  constants: Map<string, B.Node>,
): void {
  if (node.type === "ImportExpression") {
    const module = fixedString(node.source);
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
    const module = fixedString(node.arguments[0] as B.Node);
    if (module) importOf(facts, module, line(node));
    return;
  }
  if (callee.type === "Identifier" && callee.name === "eval") {
    facts.capabilities.add("eval");
    return;
  }
  if (callee.type === "Identifier" && callee.name === "staticCredential") {
    credentialOf(facts, node.arguments[0] as B.Node, constants);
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
        name: fixedString(resolve(args[0], constants)),
        line: line(node),
      });
      return;
    }
    case "setVersion":
      facts.version ??= fixedString(resolve(args[0], constants));
      return;
    case "setCredential":
      facts.setsCredential = true;
      return;
    case "setConnectionSchema":
      facts.connectionFields.push(
        ...fieldsOf(resolve(args[0], constants), constants),
      );
      return;
    case "registerAction":
      actionOf(facts, node, args, constants);
      return;
    case "set":
    case "append":
    case "setRequestHeader":
    case "setHeader":
    case "header": {
      // headers.set("Authorization", token)
      const name = fixedString(args[0]);
      if (name && AUTHORIZATION.test(name) && args[1] && builtHeader(args[1]))
        facts.authHeaders.push(line(node));
      return;
    }
  }
}

/** A `staticCredential({ local, targets })`: the fields it signs with and where it may go. */
function credentialOf(
  facts: SourceFacts,
  arg: B.Node | undefined,
  constants: Map<string, B.Node>,
): void {
  const spec = resolve(arg, constants);
  if (spec?.type !== "ObjectExpression") return;
  for (const property of spec.properties) {
    if (property.type !== "ObjectProperty") continue;
    const key = keyName(property);
    const value = resolve(property.value as B.Node, constants);
    if (key === "local" && value?.type === "ObjectExpression")
      for (const part of value.properties)
        if (part.type === "ObjectProperty")
          facts.credentialFields.push(...fieldNamesOf(part.value as B.Node));
    if (key === "targets") {
      if (value?.type === "ObjectExpression")
        targetsOf(facts, value, constants);
      else facts.computedTargets = true;
    }
  }
}

/** The config fields a `local` part reads: `"apiKey"`, `{ field }`, `{ concat: [...] }`. */
function fieldNamesOf(node: B.Node): string[] {
  const fixed = fixedString(node);
  if (fixed !== undefined) return [fixed];
  if (node.type !== "ObjectExpression") return [];
  const out: string[] = [];
  for (const property of node.properties) {
    if (property.type !== "ObjectProperty") continue;
    const key = keyName(property);
    if (key === "field") {
      const field = fixedString(property.value as B.Node);
      if (field) out.push(field);
    }
    if (key === "concat" && property.value.type === "ArrayExpression")
      for (const element of property.value.elements)
        if (element) out.push(...fieldNamesOf(element as B.Node));
  }
  return out;
}

function targetsOf(
  facts: SourceFacts,
  targets: B.ObjectExpression,
  constants: Map<string, B.Node>,
): void {
  for (const target of targets.properties) {
    if (target.type !== "ObjectProperty") continue;
    const value = resolve(target.value as B.Node, constants);
    if (value?.type !== "ObjectExpression") {
      facts.computedTargets = true;
      continue;
    }
    for (const field of value.properties) {
      if (field.type !== "ObjectProperty" || keyName(field) !== "baseUrl")
        continue;
      const url = fixedString(resolve(field.value as B.Node, constants));
      if (url === undefined) facts.computedTargets = true;
      else facts.credentialTargets.push({ url, line: line(field) });
    }
  }
}

/** The field names of a connection schema: a field map or a TypeBox / JSON Schema object. */
function fieldsOf(
  node: B.Node | undefined,
  constants: Map<string, B.Node>,
): string[] {
  if (!node) return [];
  if (node.type === "CallExpression") {
    const inner = resolve(node.arguments[0] as B.Node, constants);
    return inner?.type === "ObjectExpression" ? keysOf(inner) : [];
  }
  if (node.type !== "ObjectExpression") return [];
  const properties = node.properties.find(
    (p) => p.type === "ObjectProperty" && keyName(p) === "properties",
  ) as B.ObjectProperty | undefined;
  if (properties?.value.type === "ObjectExpression")
    return keysOf(properties.value);
  return keysOf(node);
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
  constants: Map<string, B.Node>,
): void {
  const name = fixedString(resolve(args[0], constants));
  const definition = resolve(args[1], constants);
  if (name === undefined || definition?.type !== "ObjectExpression") {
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
      ? fixedString(resolve(access.value as B.Node, constants))
      : undefined;

  const description = field("description");
  let described: ActionFact["description"];
  if (!description) described = spread ? "unknown" : "missing";
  else if (description.type !== "ObjectProperty") described = "unknown";
  else {
    const text = fixedString(resolve(description.value as B.Node, constants));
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
        ? inputOf(resolve(input.value as B.Node, constants), constants)
        : input
          ? "unknown"
          : "none",
  });
}

/** What kind of input schema a node is, and whether an object one is closed. */
function inputOf(
  node: B.Node | undefined,
  constants: Map<string, B.Node>,
): ActionFact["input"] {
  if (!node) return "unknown";
  if (node.type === "CallExpression") {
    // t.Object(props, options), Type.Object(...)
    if (
      node.callee.type === "MemberExpression" &&
      propertyName(node.callee) === "Object"
    ) {
      if (!node.arguments[1]) return "open";
      const options = resolve(node.arguments[1] as B.Node, constants);
      if (options?.type !== "ObjectExpression") return "unknown";
      return closedBy(options) ?? "open";
    }
    return "unknown";
  }
  if (node.type !== "ObjectExpression") return "unknown";
  if (node.properties.length === 0) return "none";
  const type = node.properties.find(
    (p) => p.type === "ObjectProperty" && keyName(p) === "type",
  ) as B.ObjectProperty | undefined;
  if (type) {
    // A JSON Schema written out; only an object one has fields to close.
    const kind = fixedString(type.value as B.Node);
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

/** `closed` when the options set `additionalProperties: false`, `undefined` when they do not say. */
function closedBy(
  options: B.ObjectExpression,
): "closed" | "unknown" | undefined {
  if (options.properties.some((p) => p.type === "SpreadElement"))
    return "unknown";
  const additional = options.properties.find(
    (p) => p.type === "ObjectProperty" && keyName(p) === "additionalProperties",
  ) as B.ObjectProperty | undefined;
  if (!additional) return undefined;
  return falseLiteral(additional.value as B.Node) ? "closed" : undefined;
}

/** `false`, or `!1` as minifiers write it. */
function falseLiteral(node: B.Node): boolean {
  return (
    (node.type === "BooleanLiteral" && node.value === false) ||
    (node.type === "UnaryExpression" &&
      node.operator === "!" &&
      node.argument.type === "NumericLiteral" &&
      node.argument.value === 1)
  );
}

function memberOf(
  facts: SourceFacts,
  node: Member,
  aliases: Set<string>,
): void {
  const name = propertyName(node);
  if (!name) return;
  if (isConfigValue(node.object, aliases) && !presenceOnly(node))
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
  if (key === "rejectUnauthorized" && falseLiteral(value))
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
function builtHeader(value: B.Node): boolean {
  return (
    fixedString(value) === undefined && !NOT_A_HEADER.has(unwrap(value).type)
  );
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
