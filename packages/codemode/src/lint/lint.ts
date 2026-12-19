import { existsSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { bundledPluginNames } from "../packages/manager.js";
import { readPackageManifest } from "../packages/manifest.js";
import { accessProblem, writeVerbOf } from "./access.js";
import {
  executableKind,
  installScripts,
  type PackageJson,
  packageFiles,
  packagePath,
  readJson,
  SOURCE_FILE,
  textOf,
} from "./files.js";
import { isLoginName } from "./names.js";
import { secretsIn } from "./secrets.js";
import {
  allowsAt,
  type LintAllow,
  parseSource,
  readSource,
  type SourceFacts,
  type SourceModule,
} from "./source.js";

/** `info` says what was not checked; it never fails a package. */
export type LintLevel = "error" | "warning" | "info";

/** One thing `lintPackage` found. `rule` is stable; `message` says what to do. */
export interface LintFinding {
  rule: string;
  level: LintLevel;
  message: string;
  /** The plugin it concerns, or absent for the package itself. */
  plugin?: string;
  /** The actions it concerns, by their names inside the plugin. */
  actions?: string[];
  /** Why the package allows this rule, when it declares an exemption; the finding is then a warning. */
  allowed?: string;
  /** A file relative to the package, with its line when one is known. */
  file?: string;
  line?: number;
  /** Every place the finding was seen, when there is more than one. */
  locations?: Array<{ file: string; line?: number }>;
}

/** What one plugin of the package declares, as read from its source. */
export interface LintedPlugin {
  name: string;
  version?: string;
  /** Its entry module, relative to the package. */
  file: string;
  /** Actions read from the source; `unresolved` more are registered by computed code. */
  actions: number;
  read: number;
  write: number;
  unspecified: number;
  unresolved: number;
  /** Credential target base URLs written in the source. */
  hosts: string[];
  /** What its code can do beyond calling APIs through codemode. */
  capabilities: string[];
}

export interface LintReport {
  /** No finding is an error. */
  ok: boolean;
  findings: LintFinding[];
  plugins: LintedPlugin[];
}

export interface LintOptions {
  /**
   * Names a plugin cannot take silently. Default: the bundled plugins'
   * names, which select their connections and so their credentials.
   */
  reservedNames?: ReadonlySet<string>;
  /**
   * The level a host gives a rule, or `"off"` to drop it. A host that
   * names a plugin after its folder turns `plugin/name` off; one that
   * supplies typebox to plugins makes `package/host-module-dependency` a
   * warning until it does. A package's own exemptions apply after these.
   */
  levels?: Readonly<Record<string, LintLevel | "off">>;
}

/** Where each finding's remedy is written down. */
const DOCS = "https://github.com/shift-labs-ai/codemode/blob/main/docs/";
const LINKS = {
  credentials: `${DOCS}credentials.md`,
  shell: `${DOCS}plugins.md#run-a-shell-command`,
  binaries: `${DOCS}binaries.md`,
  actions: `${DOCS}plugins.md#define-actions`,
  connection: `${DOCS}plugins.md#declare-a-connection`,
  packages: `${DOCS}packages.md#declare-dependencies`,
  network: `${DOCS}sdk.md#send-traffic-through-a-network`,
} as const;
/** Fields an OAuth or password login keeps, besides what `local` names. */
const SIGNER_FIELDS = new Set([
  "accessToken",
  "refreshToken",
  "clientSecret",
  "password",
]);
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/**
 * Clients of protocols the credential helpers do not sign (raw sockets, mail,
 * databases, directories, shells, browsers): a plugin built on one has to hand its
 * login to it, so reading the login field is not held against it.
 */
const NON_HTTP_CLIENTS = new Set([
  // Raw sockets: mail and other protocols spoken by hand.
  "net",
  "tls",
  "nodemailer",
  "imapflow",
  "imap",
  "imap-simple",
  "node-imap",
  "mssql",
  "tedious",
  "pg",
  "pg-promise",
  "postgres",
  "mysql",
  "mysql2",
  "mongodb",
  "mongoose",
  "oracledb",
  "redis",
  "ioredis",
  "amqplib",
  "kafkajs",
  "ldapjs",
  "ssh2",
  "ssh2-sftp-client",
  "node-ssh",
  "ftp",
  "basic-ftp",
  "puppeteer",
  "puppeteer-core",
  "playwright",
  "playwright-core",
]);

/** A module's package: `mssql/msnodesqlv8` → `mssql`, `@scope/pkg/x` → `@scope/pkg`. */
function packageOf(module: string): string {
  const parts = module.replace(/^node:/, "").split("/");
  return module.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/**
 * Check a plugin package against what a plugin must be to run for other
 * people, by reading it: its package.json, every file it ships, and the
 * syntax tree of its source. No code of the package is loaded or run, so
 * any package can be checked anywhere. A value is followed to where it
 * is written, across the package's files and the files its imports reach.
 * What the source computes at run time (actions registered in a loop,
 * targets built from config, an input no read can follow) is not read,
 * and the report says so with an `info` finding.
 */
export async function lintPackage(
  packageDir: string,
  options: LintOptions = {},
): Promise<LintReport> {
  const dir = resolve(packageDir);
  const findings: LintFinding[] = [];
  const add = (finding: LintFinding) => findings.push(finding);
  const reserved = options.reservedNames ?? bundledPluginNames();
  const pkg = readJson(join(dir, "package.json"));

  for (const script of installScripts(pkg))
    add({
      rule: "package/install-script",
      level: "error",
      file: "package.json",
      message: `Remove the "${script}" script: codemode never runs install scripts, so the package must work without it`,
    });

  let manifest: ReturnType<typeof readPackageManifest>;
  try {
    manifest = readPackageManifest(dir, dir);
  } catch (error) {
    add({ rule: "load/failed", level: "error", message: messageOf(error) });
    return report(findings, [], allowances(pkg), [], options.levels);
  }
  for (const module of manifest.bundledHostModules)
    add({
      rule: "package/host-module-dependency",
      level: "error",
      file: "package.json",
      message: `Move ${module} from dependencies to peerDependencies with "*": codemode supplies it (${LINKS.packages})`,
    });
  for (const peer of manifest.unsatisfiedPeers)
    add({
      rule: "package/peer-range",
      level: "warning",
      file: "package.json",
      message: `${peer.module} ${peer.range} excludes the ${peer.version} that loads it`,
    });

  const files = packageFiles(dir);
  for (const file of files) {
    const kind = executableKind(file);
    if (kind)
      add({
        rule: "package/executable",
        level: "error",
        file: file.path,
        message: `${file.path} is ${kind}: declare the program under codemode.binaries, so it is downloaded, pinned by its SHA-256 and installed once (${LINKS.binaries})`,
      });
  }

  const modules = new Map<string, SourceModule>();
  for (const file of files) {
    const text = textOf(file.absolute);
    if (text === undefined) continue;
    for (const hit of await secretsIn(text))
      add({
        rule: "source/secret",
        level: "error",
        file: file.path,
        line: hit.line,
        message: `Remove ${hit.what} from ${file.path}; a login belongs in a connection field the user fills`,
      });
    if (file.source && !file.test && !file.hidden)
      modules.set(file.path, await parseSource(file.path, text));
  }
  // Every file is parsed before any is read, so a read can follow an import.
  await linkModules(dir, modules);
  const sources = new Map<string, SourceFacts>();
  for (const [path, module] of modules) sources.set(path, readSource(module));

  const entries = manifest.pluginPaths.map((path) => packagePath(dir, path));
  const owners = attribute(entries, sources, modules);
  const plugins: LintedPlugin[] = [];
  for (const entry of entries) {
    const own = [...sources.values()].filter((facts) =>
      owners.get(facts.file)?.has(entry),
    );
    plugins.push(checkPlugin(entry, own, reserved, add));
  }
  // Source no plugin reaches is still the package's.
  const loose = [...sources.values()].filter(
    (facts) => !owners.get(facts.file)?.size,
  );
  if (loose.length)
    checkSource(undefined, loose, credentialFieldsOf(loose), add);

  const inline = [...sources.values()].flatMap((facts) =>
    facts.allows.map((allow) => ({ ...allow, file: facts.file })),
  );
  return report(findings, plugins, allowances(pkg), inline, options.levels);
}

/** One plugin: its declarations, its actions, and the source rules over its files. */
function checkPlugin(
  entry: string,
  facts: SourceFacts[],
  reserved: ReadonlySet<string>,
  add: (finding: LintFinding) => void,
): LintedPlugin {
  const module = facts.find((f) => f.file === entry);
  const computed = module?.exportForm === "computed";
  const objectForm = module?.exportForm === "object";
  const declared = [
    ...new Set([
      ...facts.flatMap((f) => f.names.map((n) => n.name)),
      ...(objectForm ? [module?.objectName] : []),
    ]),
  ];
  const literal = declared.filter((name): name is string => name !== undefined);
  const name = literal[0] ?? entry;
  const at = { plugin: name };
  const unreadable: string[] = [];
  if (computed)
    unreadable.push("the plugin, which its code builds at run time");

  if (literal.length === 0 && declared.length === 0 && !computed)
    add({
      ...at,
      rule: "plugin/name",
      level: "error",
      file: entry,
      message:
        "Declare the plugin's name with setName: a packaged plugin is never named after its file",
    });
  else if (literal.length === 0) unreadable.push("its name");
  for (const value of literal)
    if (!IDENTIFIER.test(value))
      add({
        ...at,
        rule: "plugin/name",
        level: "error",
        file: entry,
        message: `"${value}" cannot be a plugin name: use a JavaScript identifier, camelCase`,
      });
  if (literal.some((value) => reserved.has(value)))
    add({
      ...at,
      rule: "name/reserved",
      level: "warning",
      message: `"${name}" is a bundled plugin's name: this plugin replaces it and receives the accounts connected for it`,
    });

  const actions = facts.flatMap((f) =>
    f.actions.map((action) => ({ ...action, file: f.file })),
  );
  const unresolved = facts.reduce((sum, f) => sum + f.unresolvedActions, 0);
  const delegated = actions.length === 0 && facts.some((f) => f.delegates);
  if (
    actions.length === 0 &&
    unresolved === 0 &&
    !objectForm &&
    !computed &&
    !delegated
  )
    add({
      ...at,
      rule: "plugin/no-actions",
      level: "error",
      message: "Register at least one action",
    });
  if (unresolved)
    unreadable.push(
      `${count(unresolved, "action")} registered by computed code`,
    );
  const unread = actions.filter((a) => a.input === "unknown");
  if (unread.length)
    unreadable.push(
      `the input of ${count(unread.length, "action")}, which code builds (${unread
        .slice(0, 3)
        .map((a) => a.name)
        .join(", ")}${unread.length > 3 ? ", …" : ""})`,
    );
  if (objectForm) unreadable.push("the actions of its object export");
  if (delegated)
    unreadable.push("actions registered by a helper it hands its API to");

  for (const action of actions) {
    const here = {
      ...at,
      actions: [action.name],
      file: action.file,
      line: action.line,
    };
    if (action.access === undefined)
      add({
        ...here,
        rule: "action/access",
        level: "error",
        message: `Declare access: "read" or "write" (${LINKS.actions})`,
      });
    else if (action.access !== "computed") {
      if (accessProblem(action)?.kind === "undeclared")
        add({
          ...here,
          rule: "action/access",
          level: "error",
          message: `Declare access as "read" or "write", not "${action.access}"`,
        });
      const verb = writeVerbOf(action);
      if (verb)
        add({
          ...here,
          rule: "action/access-verb",
          level: "warning",
          message: `"${verb}" usually changes something: label the action "write", or rename it if it only reads`,
        });
    }
    if (action.description === "missing")
      add({
        ...here,
        rule: "action/description",
        level: "error",
        message: "Describe what the action does, in one sentence",
      });
    if (action.input === "open")
      add({
        ...here,
        rule: "action/input-open",
        level: "error",
        message:
          "Set additionalProperties: false on the input, so a misspelled field fails instead of being ignored",
      });
    if (action.input === "fieldMap")
      add({
        ...here,
        rule: "action/input-schema",
        level: "warning",
        message: `Describe the input with a JSON Schema (TypeBox or written out): codemode validates it before the action runs, and never validates a field map (${LINKS.actions})`,
      });
  }

  if (facts.some((f) => f.computedTargets))
    unreadable.push("credential targets built from config");
  const parseErrors = facts.filter((f) => f.parseError);
  for (const f of parseErrors) unreadable.push(`${f.file} (${f.parseError})`);
  if (unreadable.length)
    add({
      ...at,
      rule: "lint/unresolved",
      level: "info",
      message: `Not checked, because the source computes it: ${unreadable.join("; ")}`,
    });

  checkSource(name, facts, credentialFieldsOf(facts), add);

  const read = actions.filter((a) => a.access === "read").length;
  const write = actions.filter((a) => a.access === "write").length;
  return {
    name,
    version: facts.find((f) => f.version)?.version,
    file: entry,
    actions: actions.length,
    read,
    write,
    unspecified: actions.length - read - write,
    unresolved,
    hosts: [
      ...new Set(
        facts.flatMap((f) => f.credentialTargets.map((t) => hostOf(t.url))),
      ),
    ].sort(),
    capabilities: [
      ...new Set(
        facts.flatMap((f) => [
          ...f.capabilities,
          ...(f.subprocess.length ? ["subprocess"] : []),
        ]),
      ),
    ].sort(),
  };
}

/**
 * The connection fields that hold the plugin's login: those its declared
 * credential names, or, with none declared, every field whose name is a
 * login's.
 */
function credentialFieldsOf(facts: SourceFacts[]): {
  declared: boolean;
  fields: Set<string>;
} {
  if (facts.some((f) => f.setsCredential))
    return {
      declared: true,
      fields: new Set([
        ...facts.flatMap((f) => f.credentialFields),
        ...SIGNER_FIELDS,
      ]),
    };
  const names = facts.flatMap((f) => [
    ...f.connectionFields,
    ...f.configReads.map((r) => r.field),
  ]);
  return { declared: false, fields: new Set(names.filter(isLoginName)) };
}

/** The rules over what the source does with logins, programs, requests and TLS. */
function checkSource(
  plugin: string | undefined,
  facts: SourceFacts[],
  login: { declared: boolean; fields: Set<string> },
  add: (finding: LintFinding) => void,
): void {
  const at = plugin ? { plugin } : {};
  const where = (file: string, line: number) => ({ file, line });

  const headers = facts.flatMap((f) =>
    f.authHeaders.map((line) => where(f.file, line)),
  );
  const nonHttp = facts.some((f) =>
    f.modules.some((m) => NON_HTTP_CLIENTS.has(packageOf(m))),
  );
  const reads = nonHttp
    ? []
    : facts.flatMap((f) =>
        f.configReads
          .filter((r) => login.fields.has(r.field))
          .map((r) => ({ ...where(f.file, r.line), field: r.field })),
      );
  if (headers.length || reads.length) {
    const evidence = [
      headers.length
        ? `builds the Authorization header (${count(headers.length, "place")})`
        : "",
      reads.length
        ? `reads ${[...new Set(reads.map((r) => r.field))].join(", ")} from the connection (${count(reads.length, "place")})`
        : "",
    ].filter(Boolean);
    const locations = [
      ...headers,
      ...reads.map(({ file, line }) => ({ file, line })),
    ];
    add({
      ...at,
      rule: "credential/by-hand",
      level: "error",
      ...locations[0],
      locations,
      message: `Handles its login by hand: ${evidence.join(", and ")}. ${login.declared ? "Send" : "Declare the credential and send"} every request through the credential helpers, which place the secret (${LINKS.credentials})`,
    });
  }

  for (const f of facts)
    for (const target of f.credentialTargets)
      if (!/^(https|wss):\/\//.test(target.url))
        add({
          ...at,
          rule: "credential/insecure-target",
          level: "error",
          file: f.file,
          line: target.line,
          message: `The credential is declared for ${target.url}; a target written in the source is https or wss. An http one comes only from the connection's config, through configBase, and is sent only to this machine or through a network that secures it`,
        });

  const env = facts.flatMap((f) =>
    f.envLogins.map((e) => ({ ...where(f.file, e.line), name: e.name })),
  );
  if (env.length)
    add({
      ...at,
      rule: "source/env-login",
      level: "warning",
      ...env[0],
      locations: env.map(({ file, line }) => ({ file, line })),
      message: `Reads ${[...new Set(env.map((e) => `process.env.${e.name}`))].join(", ")}: take each login from a connection field, which an account fills for each person (\`env\` on the field still reads the variable) (${LINKS.connection})`,
    });

  const spawns = facts.flatMap((f) =>
    f.subprocess.map((s) => ({ ...where(f.file, s.line), module: s.module })),
  );
  if (spawns.length)
    add({
      ...at,
      rule: "source/subprocess",
      level: "error",
      ...spawns[0],
      locations: spawns.map(({ file, line }) => ({ file, line })),
      message: `Starts programs through ${[...new Set(spawns.map((s) => s.module))].join(", ")}: use runProgram, runShell or shellRunAction from @shiftlabs/codemode/utils/cli, which bound, abort and clean up the process (${LINKS.shell})`,
    });

  const fetches = facts.flatMap((f) =>
    f.rawFetch.map((line) => where(f.file, line)),
  );
  if (fetches.length)
    add({
      ...at,
      rule: "network/raw-fetch",
      level: "error",
      ...fetches[0],
      locations: fetches,
      message: `Calls or hands on the global fetch (${count(fetches.length, "place")}): send every request through the call's network with networkFetch(ctx), so the network the host chose for the connection (the internet, a tailnet) holds for it (${LINKS.network})`,
    });

  for (const f of facts)
    for (const line of f.tlsDisabled)
      add({
        ...at,
        rule: "source/tls-disabled",
        level: "error",
        file: f.file,
        line,
        message:
          "Keep TLS certificate verification on: turned off, every request this plugin sends can be read and changed in transit",
      });

  for (const f of facts)
    for (const literal of f.secretLiterals)
      add({
        ...at,
        rule: "source/secret",
        level: "error",
        file: f.file,
        line: literal.line,
        message: `Remove the secret assigned to ${literal.name}; a login belongs in a connection field the user fills`,
      });
}

/**
 * Which plugin each source file belongs to. A package of one plugin owns
 * all its source; a package of several follows each entry's relative
 * imports.
 */
function attribute(
  entries: string[],
  sources: Map<string, SourceFacts>,
  modules: Map<string, SourceModule>,
): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>();
  const own = (file: string, entry: string) => {
    const set = owners.get(file) ?? new Set();
    set.add(entry);
    owners.set(file, set);
  };
  if (entries.length === 1) {
    for (const file of sources.keys()) own(file, entries[0]);
    return owners;
  }
  for (const entry of entries) {
    const queue = [entry];
    const seen = new Set<string>();
    while (queue.length) {
      const file = queue.pop() as string;
      if (seen.has(file) || !sources.has(file)) continue;
      seen.add(file);
      own(file, entry);
      for (const specifier of sources.get(file)?.imports ?? []) {
        const target = modules.get(file)?.link?.(specifier)?.file;
        if (target !== undefined) queue.push(target);
      }
    }
  }
  return owners;
}

/** The files a relative import may name, the way TypeScript and Node find them. */
function importCandidates(base: string): string[] {
  const stem = base.replace(/\.(c|m)?js$/, "");
  return [
    base,
    ...[".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".jsx"].map(
      (ext) => stem + ext,
    ),
    ...["ts", "js", "mjs", "cjs"].map((ext) => `${base}/index.${ext}`),
  ];
}

/** The most files outside the package that resolving its imports reads. */
const MAX_OUTSIDE_FILES = 500;

/**
 * Give every module the means to follow its relative imports: to the
 * package's own files, and to source files outside it, such as a
 * monorepo's shared folder. Files outside are read only so names resolve;
 * they are never checked or reported as the package's code.
 */
async function linkModules(
  dir: string,
  modules: Map<string, SourceModule>,
): Promise<void> {
  const outside = new Map<string, SourceModule>();
  const absolute = (module: SourceModule) =>
    isAbsolute(module.file) ? module.file : join(dir, module.file);
  const inPackage = (path: string) =>
    path === dir || path.startsWith(dir + sep);
  /** The files a relative import from a module may name, as absolute paths. */
  const candidates = (module: SourceModule, specifier: string) =>
    importCandidates(resolve(dirname(absolute(module)), specifier));
  /** A package file by its absolute path, or a file already read outside it. */
  const known = (path: string) =>
    modules.get(packagePath(dir, path)) ?? outside.get(path);
  const find = (module: SourceModule, specifier: string) =>
    specifier.startsWith(".")
      ? candidates(module, specifier)
          .map(known)
          .find((found) => found !== undefined)
      : undefined;
  const specifiers = (module: SourceModule) => [
    ...[...module.imports.values()].map((binding) => binding.from),
    ...[...module.exports.values()].flatMap((entry) =>
      typeof entry === "string" ? [] : [entry.from],
    ),
    ...module.exportsAll,
  ];

  const queue = [...modules.values()];
  while (queue.length) {
    const module = queue.pop() as SourceModule;
    for (const specifier of specifiers(module)) {
      if (outside.size >= MAX_OUTSIDE_FILES) break;
      if (!specifier.startsWith(".") || find(module, specifier)) continue;
      const path = candidates(module, specifier).find(
        (candidate) =>
          !inPackage(candidate) &&
          SOURCE_FILE.test(candidate) &&
          existsSync(candidate) &&
          statSync(candidate).isFile(),
      );
      if (path === undefined) continue;
      const text = textOf(path);
      if (text === undefined) continue;
      const found = await parseSource(path, text);
      outside.set(path, found);
      queue.push(found);
    }
  }
  for (const module of [...modules.values(), ...outside.values()])
    module.link = (specifier) => find(module, specifier);
}

/**
 * The report: one finding per cause, with every action it concerns, each
 * at the level the host gives its rule, and an error the package allows
 * turned into a warning that says why. An inline allowance covers a
 * finding only when it covers every place the finding was seen; one with
 * no finding of its rule at its place is reported, so a stale exemption
 * does not linger.
 */
function report(
  findings: LintFinding[],
  plugins: LintedPlugin[],
  allowed: ReadonlyMap<string, string>,
  inline: Array<LintAllow & { file: string }>,
  levels: Readonly<Record<string, LintLevel | "off">> = {},
): LintReport {
  const placesOf = (finding: LintFinding) =>
    finding.locations ??
    (finding.file !== undefined
      ? [{ file: finding.file, line: finding.line }]
      : []);
  /** The inline allowance for this finding's rule at one of its places. */
  const allowAt = (
    finding: LintFinding,
    place: { file: string; line?: number },
  ) =>
    inline.find(
      (allow) =>
        allow.file === place.file &&
        place.line !== undefined &&
        allowsAt(allow, finding.rule, place.line),
    );
  // An allowance is used when a finding of its rule is at its place, even
  // one it cannot turn into a warning: "unused" means nothing is there.
  const used = new Set<LintAllow>();
  for (const finding of findings)
    for (const place of placesOf(finding)) {
      const allow = allowAt(finding, place);
      if (allow) used.add(allow);
    }
  /** The reasons inline comments give for every place of this finding, or undefined. */
  const inlineReason = (finding: LintFinding): string | undefined => {
    const places = placesOf(finding);
    if (!places.length) return undefined;
    const covering = places.map((place) => allowAt(finding, place));
    if (covering.some((allow) => !allow)) return undefined;
    return [...new Set(covering.map((allow) => allow?.reason))].join("; ");
  };
  const merged = new Map<string, LintFinding>();
  for (const found of findings) {
    const level = Object.hasOwn(levels, found.rule)
      ? levels[found.rule]
      : undefined;
    if (level === "off") continue;
    const finding = level ? { ...found, level } : found;
    const key = JSON.stringify([
      finding.rule,
      finding.plugin,
      finding.file,
      finding.line,
      finding.message,
    ]);
    const existing = merged.get(key);
    if (existing && finding.actions)
      existing.actions = [
        ...new Set([...(existing.actions ?? []), ...finding.actions]),
      ];
    else if (!existing) {
      const reason =
        finding.level === "error"
          ? (allowed.get(finding.rule) ?? inlineReason(finding))
          : undefined;
      merged.set(
        key,
        reason === undefined
          ? { ...finding }
          : { ...finding, level: "warning", allowed: reason },
      );
    }
  }
  const unused = levels["lint/unused-allow"];
  if (unused !== "off")
    for (const allow of inline)
      if (!used.has(allow))
        merged.set(`unused:${allow.file}:${allow.line}:${allow.rule}`, {
          rule: "lint/unused-allow",
          level: unused ?? "warning",
          file: allow.file,
          line: allow.line,
          message: `Remove this codemode-lint-allow: no ${allow.rule} finding is here`,
        });
  const all = [...merged.values()];
  return { ok: !all.some((f) => f.level === "error"), findings: all, plugins };
}

/**
 * The rules a package allows, each with its reason, from
 * `"codemode": { "lint": { "allow": { "<rule>": "<why>" } } }` in its
 * package.json. A rule without a reason is not allowed.
 */
function allowances(pkg: PackageJson | undefined): Map<string, string> {
  const allow = pkg?.codemode?.lint?.allow;
  const allowed = new Map<string, string>();
  if (allow && typeof allow === "object")
    for (const [rule, reason] of Object.entries(allow))
      if (typeof reason === "string" && reason.trim())
        allowed.set(rule, reason.trim());
  return allowed;
}

/** `1 place`, `3 places`. */
export function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function messageOf(error: unknown): string {
  return (
    (error instanceof Error ? error.message : String(error)).split("\n")[0] ??
    ""
  );
}
