/**
 * Every plugin package this repository ships passes `codemode lint`, the
 * check its users run on any package: a rule a package breaks on purpose
 * is allowed in its package.json with the reason, which the report
 * carries as a warning.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { lintPackage } from "../lint/lint.js";

const PACKAGES = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
);

/** The workspace packages that declare codemode plugins, by folder. */
const pluginPackages = readdirSync(PACKAGES, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => {
    try {
      const manifest = JSON.parse(
        readFileSync(join(PACKAGES, name, "package.json"), "utf8"),
      ) as { codemode?: { plugins?: unknown } };
      return Array.isArray(manifest.codemode?.plugins);
    } catch {
      return false;
    }
  });

describe("the workspace's plugin packages", () => {
  it("are found", () => {
    assert.ok(
      pluginPackages.includes("codemode-tailscale"),
      pluginPackages.join(),
    );
  });

  for (const name of pluginPackages)
    it(`${name} passes codemode lint`, async () => {
      const report = await lintPackage(join(PACKAGES, name));
      assert.deepEqual(
        report.findings
          .filter((finding) => finding.level === "error")
          .map(
            (finding) =>
              `${finding.rule} ${finding.file ?? ""}:${finding.line ?? ""}`,
          ),
        [],
      );
    });
});
