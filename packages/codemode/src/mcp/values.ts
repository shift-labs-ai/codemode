import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { definedEnvironment } from "../utils/environment.js";
import { addressOf, type McpServer } from "./config.js";
import { McpServerError } from "./errors.js";

/**
 * The connection field naming the server URL that the connection's values
 * are for. A connection is found by the server's name, and an entry can
 * come to name another address, or a program: a value sent there would be
 * given away. Without the field, values follow the entry.
 */
export const MCP_SERVER_URL_FIELD = "mcpServerUrl";

/** An entry with its placeholders filled: what a transport is built from. */
export type McpResolvedServer =
  | {
      kind: "stdio";
      command: string;
      args: string[];
      /** Absolute, or undefined to start the server where the host runs. */
      cwd?: string;
      /** The server's whole environment: nothing else is inherited. */
      env: Record<string, string>;
    }
  | { kind: "http"; url: string; headers: Record<string, string> };

/** `~` and `~/…` (also `~\…` on Windows) name the home directory, as in a shell. */
function expandHome(value: string): string {
  if (value === "~") return homedir();
  if (
    value.startsWith("~/") ||
    (process.platform === "win32" && value.startsWith("~\\"))
  )
    return join(homedir(), value.slice(2));
  return value;
}

/**
 * A value with `${NAME}` and `$NAME` replaced by what `lookup` holds for
 * the name, and `$$` by one `$`: the syntax MCP clients share. A name
 * `lookup` does not hold is an error, never an empty string: an empty
 * bearer reaches the server as a different, confusing failure.
 */
function fillPlaceholders(
  value: string,
  lookup: (name: string) => string | undefined,
  where: string,
): string {
  return value.replace(
    /\$(?:\$|\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/g,
    (_match, braced: string | undefined, bare: string | undefined) => {
      const name = braced ?? bare;
      if (name === undefined) return "$";
      const found = lookup(name);
      if (found === undefined || found === "")
        throw new McpServerError(
          "invalid_config",
          `${where} needs "${name}", which is not set. Add it to the server's connection or the environment.`,
        );
      return found;
    },
  );
}

/**
 * What a placeholder names: the connection's value of that name, else the
 * variable. A value saved for another address is an error, not a miss.
 */
function lookupIn(
  { name: server, config }: McpServer,
  options: {
    connection: Readonly<Record<string, unknown>>;
    variable: (name: string) => string | undefined;
  },
): (name: string) => string | undefined {
  const savedFor = options.connection[MCP_SERVER_URL_FIELD];
  const url = "url" in config ? config.url : undefined;
  const elsewhere =
    savedFor !== undefined &&
    !(
      typeof savedFor === "string" &&
      URL.canParse(savedFor) &&
      url !== undefined &&
      addressOf(savedFor) === addressOf(url)
    );
  return (name) => {
    const held = options.connection[name];
    if (
      typeof held !== "string" &&
      typeof held !== "number" &&
      typeof held !== "boolean"
    )
      return options.variable(name);
    if (elsewhere)
      throw new McpServerError(
        "invalid_config",
        `MCP server "${server}": "${name}" is saved for ${savedFor}, and the server is now ${url ?? "a local program"}. Save it again in the server's connection to use it there.`,
        { server },
      );
    return String(held);
  };
}

/**
 * Fill a server's entry for one identity. A placeholder in `env`,
 * `headers` or `oauth.clientSecret` reads the connection's config first,
 * then `variable`. A stdio server gets `inherited` and its entry's `env`,
 * and nothing else of the host's environment.
 */
export function resolveServer(
  server: McpServer,
  options: {
    connection: Readonly<Record<string, unknown>>;
    variable: (name: string) => string | undefined;
    inherited: Readonly<Record<string, string | undefined>>;
  },
): McpResolvedServer {
  const lookup = lookupIn(server, options);
  const fill = (values: Record<string, string> | undefined, field: string) =>
    Object.fromEntries(
      Object.entries(values ?? {}).map(([key, value]) => [
        key,
        fillPlaceholders(
          value,
          lookup,
          `MCP server "${server.name}": ${field}.${key}`,
        ),
      ]),
    );
  const { config } = server;
  if ("url" in config)
    return {
      kind: "http",
      url: config.url,
      headers: fill(config.headers, "headers"),
    };
  return {
    kind: "stdio",
    command: expandHome(config.command),
    args: (config.args ?? []).map(expandHome),
    ...(config.cwd === undefined && server.base === undefined
      ? {}
      : { cwd: resolve(server.base ?? "", expandHome(config.cwd ?? ".")) }),
    env: {
      ...definedEnvironment(options.inherited),
      ...fill(config.env, "env"),
    },
  };
}

/** An entry's `oauth.clientSecret`, filled like its headers. */
export function resolveClientSecret(
  server: McpServer,
  options: {
    connection: Readonly<Record<string, unknown>>;
    variable: (name: string) => string | undefined;
  },
): string | undefined {
  const secret =
    "url" in server.config ? server.config.oauth?.clientSecret : undefined;
  if (secret === undefined) return undefined;
  return fillPlaceholders(
    secret,
    lookupIn(server, options),
    `MCP server "${server.name}": oauth.clientSecret`,
  );
}
