import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseSource, readSource } from "../lint/source.js";

const here = dirname(fileURLToPath(import.meta.url));
const PLUGINS = join(here, "..", "..", "..", "codemode-plugins");

/**
 * Every request a bundled plugin makes goes through its call's network:
 * signed ones through its declared credential, whose transport sends on
 * the call's network, and credential-free ones (signed URLs, public CDNs,
 * public APIs) through `networkFetch(ctx)`. So no plugin file calls the
 * global `fetch` or hands `globalThis.fetch` on, and a request the host
 * routed through a private network never leaves past it. The files are
 * read by the `network/raw-fetch` lint rule's own reader, so this test and
 * `codemode lint` cannot disagree, and a place the rule allows with a
 * reason (`codemode-lint-allow`) is allowed here too.
 */

const SKIPPED = new Set(["dist", "node_modules", "icons"]);

/** Every plugin source file, at any depth, relative to the plugins folder. */
function pluginSources(dir = PLUGINS): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return SKIPPED.has(entry.name) ? [] : pluginSources(path);
    return /\.(ts|tsx|js)$/.test(entry.name) && !/\.test\./.test(entry.name)
      ? [relative(PLUGINS, path)]
      : [];
  });
}

/** Each place a file sends past its call's network, less the ones it allows. */
async function rawFetches(rel: string): Promise<string[]> {
  const facts = readSource(
    await parseSource(rel, readFileSync(join(PLUGINS, rel), "utf-8")),
  );
  return facts.rawFetch
    .filter(
      (line) =>
        !facts.allows.some(
          (allow) =>
            allow.rule === "network/raw-fetch" &&
            (line === allow.line || line === allow.line + 1),
        ),
    )
    .map((line) => `${rel}:${line}`);
}

describe("every plugin request goes through its call's network", () => {
  it("no plugin file calls the global fetch or hands it on", async () => {
    const found = (await Promise.all(pluginSources().map(rawFetches))).flat();
    assert.deepEqual(
      found,
      [],
      "send it through networkFetch(ctx), or through the plugin's declared credential",
    );
  });
});
