import { resolve } from "node:path";
import chalk from "chalk";
import {
  type LintedPlugin,
  type LintFinding,
  lintPackage,
} from "../lint/lint.js";
import { failCommand, printJson } from "../utils/output.js";

/**
 * `codemode lint [dir]`: check a plugin package by reading it, print what
 * is wrong, and exit 1 when anything is an error. `--json` prints the
 * report as it is.
 */
export async function lint(
  dir: string | undefined,
  options: { json?: boolean },
): Promise<void> {
  const root = resolve(dir ?? ".");
  let report: Awaited<ReturnType<typeof lintPackage>>;
  try {
    report = await lintPackage(root);
  } catch (error) {
    failCommand(error, { json: options.json });
  }
  if (options.json) printJson(report);
  else {
    for (const finding of report.findings) console.log(line(finding));
    for (const plugin of report.plugins)
      console.log(chalk.dim(summary(plugin)));
    const errors = report.findings.filter((f) => f.level === "error").length;
    const warnings = report.findings.filter(
      (f) => f.level === "warning",
    ).length;
    const plural = (n: number, noun: string) =>
      `${n} ${noun}${n === 1 ? "" : "s"}`;
    console.log(
      errors
        ? chalk.red(
            `✖ ${plural(errors, "error")}, ${plural(warnings, "warning")}`,
          )
        : chalk.green(
            `✓ no errors${warnings ? `, ${plural(warnings, "warning")}` : ""}`,
          ),
    );
  }
  process.exitCode = report.ok ? 0 : 1;
}

function line(finding: LintFinding): string {
  const mark =
    finding.level === "error"
      ? chalk.red("✖")
      : finding.level === "warning"
        ? chalk.yellow("▲")
        : chalk.blue("ℹ");
  const where =
    finding.file !== undefined
      ? `${finding.file}${finding.line !== undefined ? `:${finding.line}` : ""}`
      : (finding.plugin ?? "");
  const more =
    finding.locations && finding.locations.length > 1
      ? chalk.dim(` (+${finding.locations.length - 1} more)`)
      : "";
  const actions = finding.actions?.length
    ? chalk.dim(` (${finding.actions.join(", ")})`)
    : "";
  const allowed = finding.allowed
    ? chalk.dim(` allowed: ${finding.allowed}`)
    : "";
  return `${mark} ${chalk.bold(finding.rule)} ${where ? `${chalk.dim(where)}${more} ` : ""}${finding.message}${actions}${allowed}`;
}

function summary(plugin: LintedPlugin): string {
  const actions = `${plugin.actions} actions (${plugin.read} read, ${plugin.write} write${plugin.unresolved ? `, ${plugin.unresolved} computed` : ""})`;
  const hosts = plugin.hosts.length ? ` → ${plugin.hosts.join(", ")}` : "";
  const can = plugin.capabilities.length
    ? `; can: ${plugin.capabilities.join(", ")}`
    : "";
  return `${plugin.name}${plugin.version ? ` ${plugin.version}` : ""}: ${actions}${hosts}${can}`;
}
