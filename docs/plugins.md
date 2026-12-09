# Plugins

A plugin is a TypeScript or JavaScript module that registers actions under one name. Write a plugin to give code access to an API or a host capability that the [bundled plugins](bundled-plugins.md) do not cover.

Plugins run inside the codemode process with its permissions. To share a plugin with other people or projects, publish it as a [package](packages.md).

## Create a plugin

Put the module in a `plugins` folder. Codemode loads `.codemode/plugins/` from a trusted project and `~/.codemode/plugins/` for every project:

```text
.codemode/plugins/weather.ts
```

The module default-exports a function that receives the plugin API and registers actions:

```typescript
import { type CodemodePluginAPI, networkFetch } from "@shiftlabs/codemode";
import * as t from "typebox";

export default function weather(rl: CodemodePluginAPI) {
  rl.setName("weather");
  rl.setVersion("1.0.0");

  rl.registerAction("forecast.get", {
    access: "read",
    description: "Get the current temperature at a coordinate.",
    inputSchema: t.Object(
      {
        latitude: t.Number({ minimum: -90, maximum: 90 }),
        longitude: t.Number({ minimum: -180, maximum: 180 }),
      },
      { additionalProperties: false },
    ),
    async execute({ latitude, longitude }, ctx) {
      const url = new URL("https://api.open-meteo.com/v1/forecast");
      url.searchParams.set("latitude", String(latitude));
      url.searchParams.set("longitude", String(longitude));
      url.searchParams.set("current", "temperature_2m");
      const response = await networkFetch(ctx)(url);
      if (!response.ok)
        throw new Error(`weather: request failed (HTTP ${response.status})`);
      return response.json();
    },
  });
}
```

`networkFetch(ctx)` sends the request through the network the host chose for the connection, the internet unless it says otherwise. Codemode loads the file directly, with no build step. The imports of `@shiftlabs/codemode` and `typebox` resolve to the copies codemode itself uses, so the plugin folder needs no `node_modules`.

Call the action:

```bash
codemode exec 'return await weather.forecast.get({ latitude: 52.52, longitude: 13.41 })'
```

`codemode init` trusts the project it creates. In a project created another way, run `codemode trust` before its plugins load. See [Project trust](security.md#understand-project-trust).

## Define actions

`registerAction(name, definition)` adds one action. The name is relative to the plugin and can contain dots, so `forecast.get` in the plugin `weather` is called as `weather.forecast.get()`. Do not repeat the plugin name in it.

| Field | Purpose |
|---|---|
| `access` | `"read"` for actions that only retrieve data. `"write"` for anything that creates, changes, deletes, sends, executes, or may otherwise affect a system |
| `description` | One sentence that code sees in `actions.find()` and `actions.describe()` |
| `inputSchema` | A TypeBox object schema. Codemode validates input against it before `execute` runs |
| `outputSchema` | A JSON Schema of the result's structured part. Optional; `actions.describe()` returns it |
| `hints` | `destructive`, `idempotent`, and `openWorld`: what the action says about its effects beyond `access`. Optional |
| `execute(input, ctx)` | The implementation. Its return value is the action's result |

Set `additionalProperties: false` on the input schema so a misspelled field is rejected instead of ignored.

Name each input as the provider's own reference names that parameter, in camelCase. Linear's `issue(id:)` becomes `linear.issue.get({ id })`, and AgentMail's `inbox_id` becomes `inboxId`. An agent that knows the API then already knows the action, and a value the provider returns can be passed back under the same name.

Return plain data. Results are converted to JSON before they reach the caller. Throw an `Error` to fail the call; the caller receives its message.

Return a file's path instead of large or binary content. `writeOutputFile(prefix, extension, data, ctx.outputDir)` from `@shiftlabs/codemode` writes a new file that only the user can read and answers its path. An action does not shorten its result for a reader's sake: codemode cuts what a run returns to the host's [output limit](sdk.md#limit-a-runs-result), and code inside the run works with whole values. An action that must hold less than it produces writes the whole with `OutputFileWriter` and cuts what it keeps with `cutText(text, limit, { keep, path })`, the function codemode itself cuts with.

`execute` receives a context as its second argument:

| Property | Contents |
|---|---|
| `ctx.connection` | The resolved connection, with its `config` |
| `ctx.context` | A value the host passed to `execute()` for this run, invisible to the calling code |
| `ctx.credentials` | The host's request signer, when the host keeps credentials outside this process |
| `ctx.network` | The network the connection's traffic goes through: its `fetch` (`networkFetch(ctx)`) and `dial(host, port)` for a TCP stream (`networkOf(ctx).dial`). Every request and connection the action makes itself goes through it. See [Send traffic through a network](sdk.md#send-traffic-through-a-network) |
| `ctx.signal` | An `AbortSignal` that fires when the run that made the call ends. Pass it to work that should stop with the run |
| `ctx.outputDir` | Where the host keeps output files, when it names a place. Write large or binary output there with `writeOutputFile()` and return the path |
| `ctx.maxOutputBytes` | How much the host lets an action hold in memory and hand back, 8 MiB by default. Pass it to `runShell`, or keep what is past it in a file |
| `ctx.output(text)` | Hands the host output while the action runs, for a host that [follows the run](sdk.md#follow-a-run). It returns a promise while the host is behind: await it before producing more |
| `ctx.binary(name)` | The path of a [binary](binaries.md) the plugin declares. Rejects when the host has not installed it. Run one with `runBinary(ctx, name, args)` |
| `ctx.log` | `info`, `warn`, and `error`, prefixed with the plugin name |
| `ctx.updateConnection(patch)` | Persists a change to the connection's config through the host |

`setDescription(text)` says what the plugin's actions are for as a group. Code reads it with `actions.plugin(name)`.

## Declare a connection

A plugin that needs configuration declares a connection schema. Each field can name the environment variable that supplies it:

```typescript
rl.setConnectionSchema(
  t.Object({
    apiKey: t.String({ env: "ORDERS_API_KEY", description: "Orders API key" }),
    region: t.Optional(t.Union([t.Literal("us"), t.Literal("eu")])),
  }),
);
```

The values arrive in `ctx.connection.config`. See [Connections](connections.md) for how a user supplies them.

## Authenticate requests

A plugin that calls an authenticated API declares its credential and sends requests through codemode's helpers. It does not read the secret or build an `Authorization` header:

```typescript
import { credentialJson, pathSegment, type CodemodePluginAPI, staticCredential } from "@shiftlabs/codemode";
import * as t from "typebox";

const credential = staticCredential({
  id: "orders",
  auth: { kind: "bearer" },
  local: { secret: "apiKey" },
  targets: {
    api: { baseUrl: "https://api.orders.example/v1/", methods: ["GET"] },
  },
});

export default function orders(rl: CodemodePluginAPI) {
  rl.setName("orders");
  rl.setVersion("1.0.0");
  rl.setCredential(credential);
  rl.setConnectionSchema(t.Object({ apiKey: t.String({ env: "ORDERS_API_KEY" }) }));

  rl.registerAction("list", {
    access: "read",
    description: "List an organization's orders, newest first.",
    inputSchema: t.Object(
      { orgId: t.String({ minLength: 1 }) },
      { additionalProperties: false },
    ),
    execute: ({ orgId }, ctx) =>
      credentialJson(ctx, credential, "orders", {
        target: "api",
        path: `orgs/${pathSegment(orgId)}/orders`,
      }),
  });
}
```

The declaration states what the secret is, how it is placed, and the HTTPS targets that may receive it. Codemode refuses any request outside those targets. A host that keeps credentials elsewhere signs the same requests without the plugin changing.

[Credentials](credentials.md) covers every kind of declaration, including OAuth, AWS, and cookie sessions. [Credentials Reference](credentials-reference.md) lists the request and error helpers.

## Run a shell command

A plugin that runs commands uses `runShell` from `@shiftlabs/codemode/utils/cli`. It starts one new process per call and ends that process, and everything it started, when the call times out or is aborted:

```typescript
import { runShell } from "@shiftlabs/codemode/utils/cli";

const result = await runShell(
  { program: "/bin/bash", args: ["-c"] },
  "git status --short",
  {
    ctx,
    cwd: repo,
    timeoutMs: 30_000,
    signal: ctx.signal,
    maxOutputBytes: ctx.maxOutputBytes,
    outputDir: ctx.outputDir,
  },
);
// { output: " M README.md\n", exitCode: 0, truncated: false, wallTimeMs: 12 }
```

Pass `ctx` so that the host's [`spawnHook`](sdk.md#shape-how-commands-start) shapes how the command starts and a host that [follows the run](sdk.md#follow-a-run) receives the output as it is written, `ctx.signal` so that a command ends with the run that started it, `ctx.maxOutputBytes` so that it holds as much output as the host allows, and `ctx.outputDir` so that the rest is kept where the host keeps its output files.

| Outcome | Result |
|---|---|
| The script exits, with any exit code | Resolves with `output`, `exitCode`, `truncated`, and `wallTimeMs` |
| A signal ends the shell | Resolves with `exitCode` 128 plus the signal's number |
| The program cannot start, or `cwd` does not exist | Rejects with a `ShellError` whose `code` is `spawn_failed` |
| The script outlives `timeoutMs` | Rejects with `code` `timed_out`. `output` holds what it wrote |
| `signal` aborts | Rejects with `code` `aborted` |

`output` is stdout and stderr together. They are two pipes, so a line of one may land before an earlier line of the other. Output is returned whole up to `maxOutputBytes`, which guards the process's memory. Past that it is its last lines, closed by a line that says which lines they are, and the whole of it is written to a file named by `fullOutputPath` that only your account can read. The file is in `outputDir`, or in the system's temporary directory.

The command inherits the environment of the codemode process, with `env` added to it. Check a failure with `isShellError()`.

The command runs in a process group of its own. On a timeout, on an abort, and when the codemode process is interrupted, codemode sends SIGTERM to the group and to every process the command started, including one that left the group. What is still running 5 seconds later gets SIGKILL, and the call settles after that. A command whose shell has already exited is not signalled: the call stops reading its output, and a process it left in the background keeps running, as it does after a command that returns. A codemode process that exits, or is interrupted a second time, kills its commands at once. On Windows the command's process tree is always killed at once.

A plugin that is a shell or an interpreter registers `shellRunAction` instead, which gives it the same `run` action as `bash`, `powershell`, and `node`: the inputs `command`, `cwd` and `timeoutMs`, and the result above. The plugin names the program and turns a command into its script:

```typescript
import { shellConnectionSchema, shellRunAction } from "@shiftlabs/codemode/utils/cli";

rl.setConnectionSchema(shellConnectionSchema("/bin/zsh"));
rl.registerAction(
  "run",
  shellRunAction({
    shell: "zsh",
    outputFilePrefix: "codemode-zsh",
    prepare: (command, shell) => ({
      program: { program: shell ?? "/bin/zsh", args: ["-c"] },
      script: command,
    }),
  }),
);
```

`shell` is the connection's `shell` value when it has one. `prepare` can also return `env`, which is added to the command's environment.

## Run a program

A plugin that runs a program with arguments, and no shell, uses `runProgram`:

```typescript
import { runProgram } from "@shiftlabs/codemode/utils/cli";

const { stdout, stderr, exitCode } = await runProgram(ctx, "git", ["rev-parse", "HEAD"], {
  cwd: repo,
  timeoutMs: 30_000,
});
```

It takes the action's `ctx`, so the program ends with the run, holds as much output as the host allows, starts as the host's [`spawnHook`](sdk.md#shape-how-commands-start) says, and hands its output to a host that [follows the run](sdk.md#follow-a-run). It answers `stdout`, `stderr`, `exitCode`, `truncated`, and `wallTimeMs`, and rejects with a `ShellError` as `runShell` does.

The program does not inherit the environment of the codemode process. It gets a short list of it, such as `PATH`, `HOME`, and the proxy variables, and the variables passed as `env`. Pass each variable the program needs by name.

`runBinary(ctx, name, args, options)` runs a [binary](binaries.md) the plugin declares in the same way.

## Understand how plugins load

Codemode looks for plugins in this order:

1. A trusted project's `.codemode/plugins/` folder, then the paths in its `.codemode/plugins.json`
2. `~/.codemode/plugins/`
3. Configured [MCP servers](mcp.md), each as a plugin of its tools
4. Installed [packages](packages.md)
5. The plugins bundled with codemode

The first plugin with a name keeps it, and codemode reports later duplicates on stderr. A plugin that does not call `setName` is named after its module file, which for a folder is `index`, so always set the name.

A plugin's name is a variable in the code that calls it. It must be a JavaScript identifier, and it cannot be a reserved word or one of the runtime's own names: `actions`, `console`, `fetch`, `require`, and `FerroSearch`. Codemode refuses a plugin with any other name when it loads.

A `plugins` folder accepts these layouts:

| Entry | Loaded module |
|---|---|
| `orders.ts` or `orders.js` | The file |
| `orders/` with a `package.json` that sets `main` | The `main` module |
| `orders/` with a `package.json` that sets `codemode.plugins` | Every listed module, under the [package rules](packages.md#create-a-package) |
| `orders/` otherwise | The first of `src/index.ts`, `src/index.js`, `index.ts`, and `index.js` |

Codemode skips folders whose names start with `_` or `.`, and files ending in `.d.ts` or `.test.ts`.

`plugins.json` lists modules that live elsewhere. Relative paths resolve from the `.codemode` folder:

```json
{
  "plugins": [{ "path": "../tools/orders.ts" }]
}
```

A bundled plugin's name is protected, because the name selects the connection and so the credentials. A local plugin named like a bundled plugin is not loaded unless `config.json` lists that name:

```json
{
  "replaceableBuiltins": ["github"]
}
```

An MCP server takes a bundled plugin's name only while no connection puts that plugin in use. See [Understand names](mcp.md#understand-names).

A broken plugin does not stop the others from loading. Codemode reports the module's path and the reason on stderr and continues.

## Understand where plugin code runs

Plugin modules and their `execute` functions run in the host process, with full access to Node.js and to the dependencies the host process can resolve. Calling code runs in a separate worker thread and reaches a plugin only through its actions.

Loading a plugin runs its module. Keep work out of the module's top level and out of the registration function, which runs on every start.

A module can also default-export a plain object with `name`, `version`, and `actions`. The function form is preferred because it gives the module the typed plugin API.

## Debug a plugin

List what loaded and where it came from, then inspect one action from inside a run:

```bash
codemode plugin list
codemode exec 'return actions.describe("weather.forecast.get")'
codemode exec 'return actions.check("weather.forecast.get", { latitude: 52.52 })'
```

`codemode actions --json` prints every loaded action with its schema. Load failures appear on stderr with the module path. Common causes are a name that cannot be a variable, a missing entry point, a malformed `package.json` or `plugins.json`, an untrusted project, and a name that another plugin already holds.

## Check a plugin

Check a plugin before other people use it:

```bash
codemode lint ./orders
```

`codemode lint` reads a plugin folder or package and never runs it: it reads `package.json`, every file the package ships, and the syntax tree of its source. Any package can be checked on any machine. It exits with 1 when any finding is an error.

A value is followed to where it is written: through constants, imports and re-exports, properties of objects, spreads, both branches of a condition, every member of a union, every element a `for … of` loop gives its variable, and helpers whose body returns it. An input built as `t.Object(fields, STRICT)` with `STRICT` imported from another file is judged as closed. Codemode's own building blocks are known: an action from `shellRunAction` is a closed `write` action, and a base URL from `configBase` reads as `https`: an `http` one comes only from a connection's config, and is refused when sent unless the connection's network secures the hop. A credential's `targets` may be a function of the config; each base URL is judged by every value it can take, and a part the config fills reads as `*`, as in `https://*.zendesk.com/`. An action registered under a name the code computes is still checked, its name read as `*` (`` `${resource}.create` `` is `*.create`). An import that leaves the package, such as a monorepo's shared folder, is followed to read names only; that file is not checked as the package's code. What cannot be followed is listed under `lint/unresolved`.

A plugin passes when each person's login comes from their connection and reaches the API through the credential helpers, as [Authenticate requests](#authenticate-requests) describes. That is what lets every person use their own account.

| Rule | Level | Fails when |
|---|---|---|
| `load/failed` | error | No plugin entry point is found, or `package.json` cannot be read |
| `plugin/name` | error | The plugin declares no name, or a name that is not a JavaScript identifier |
| `plugin/no-actions` | error | It registers no action |
| `action/access` | error | An action declares no `access`, or one other than `read` and `write` |
| `action/description` | error | An action has no description |
| `action/input-open` | error | A JSON Schema input object does not set `additionalProperties: false` |
| `credential/by-hand` | error | The code builds an `Authorization` header, or reads a login field of `ctx.connection.config`, instead of sending through the [credential helpers](credentials.md). Every place is listed |
| `credential/insecure-target` | error | The credential is declared for a host that is not `https` or `wss` |
| `source/secret` | error | A key, token, private key or session is written in a file of the package, data files included |
| `source/subprocess` | error | The code starts programs through `child_process`, `Bun.spawn` or a wrapper such as `execa`, instead of [`runProgram`](#run-a-program), or [`runShell` or `shellRunAction`](#run-a-shell-command) |
| `source/tls-disabled` | error | The code turns TLS certificate verification off |
| `network/raw-fetch` | error | The code calls the global `fetch`, or hands it on (`const f = fetch`, `{ fetch }`, `globalThis.fetch`, `const { fetch } = globalThis`), instead of `networkFetch(ctx)`, the network the host chose for the connection. A `fetch` the code binds itself is its own. Every place is listed |
| `package/executable` | error | The package ships a program or native module instead of declaring it under [`codemode.binaries`](binaries.md) |
| `package/install-script`, `package/host-module-dependency` | error | `package.json` has an install script, or lists codemode or typebox as a dependency |
| `name/reserved` | warning | The plugin takes a bundled plugin's name, so it replaces that plugin and receives the accounts connected for it |
| `action/input-schema` | warning | An input is written as a field map: describe it with a JSON Schema, which codemode validates before the action runs |
| `action/access-verb` | warning | A `read` action's name starts with a verb that changes something, such as `trash` or `create` |
| `source/env-login` | warning | The code reads a login from `process.env`, such as `ORDERS_API_TOKEN`, instead of a connection field |
| `package/peer-range` | warning | The package's peer range excludes the codemode that loads it |
| `lint/unused-allow` | warning | A `codemode-lint-allow` comment allows nothing on its line or the next |
| `lint/unresolved` | info | The source computes something the lint does not read: an action whose definition is built at run time, a base URL taken from the config as it is, a plugin built at run time, an action's input built by code it cannot follow. Never a failure |

Secrets are found by the forms their issuers publish, through [tolkien](https://github.com/shift-labs-ai/tolkien)'s catalog, and by a login's name given a random literal. A plugin built on a client the credential helpers cannot sign, such as a mail, SQL or SSH client or a raw socket, may read its login fields. Code under `tests/` and `fixtures/`, in `*.test.*` and `*.spec.*` files, and under folders whose names start with `.` is not checked as the plugin's code, though every file is read for secrets.

Each finding names its rule, the plugin, the file and line, and what to change. `--json` prints the report, which also lists, for each plugin, its actions by access, the hosts its credential is declared for, and what its code can do beyond calling APIs: start programs, open raw sockets, `eval`.

Code that must break a rule says why, in a comment on the line of the finding or the line before it. The finding is then a warning that carries the reason. A finding seen in several places needs a comment at each, and a comment without a reason allows nothing:

```typescript
// codemode-lint-allow credential/by-hand: Wolt's emailed step-up confirmation is part of signing in
headers: { authorization: `Bearer ${confirmationToken}` },
```

A package can allow a rule everywhere, with its reason, in its `package.json`:

```json
{
  "codemode": {
    "lint": { "allow": { "credential/by-hand": "the bank's login needs a one-time code" } }
  }
}
```

`lintPackage(dir)` is the same check as a library call; see [Check a plugin package](sdk.md#check-a-plugin-package).

## Share a plugin

Publish plugins as a package to install them with `codemode install`. A package names its plugin modules in `package.json` and carries its own dependencies. See [Packages](packages.md).

To add a plugin to the bundled set, see [`packages/codemode-plugins`](../packages/codemode-plugins/README.md).
