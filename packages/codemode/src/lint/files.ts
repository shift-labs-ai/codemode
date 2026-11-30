import {
  closeSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";
import { extname, join, relative, sep } from "node:path";

const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"];
/** Files whose syntax tree is read. */
export const SOURCE_FILE = /\.(c|m)?(j|t)sx?$/;
/** Tests and their fixtures: they set fake logins on purpose and never run in a host. */
const TEST_FILE =
  /(^|\/)(__tests__|tests?|fixtures?)\/|\.(test|spec)\.(c|m)?(j|t)sx?$/;
/** Native modules and programs, whatever their bytes. */
const NATIVE_EXTENSIONS = new Set([".node", ".so", ".dylib", ".dll", ".exe"]);
/** Text files larger than this are not read for secrets. */
const MAX_TEXT_BYTES = 8 * 1024 * 1024;

export interface PackageJson {
  scripts?: Record<string, unknown>;
  codemode?: { lint?: { allow?: Record<string, unknown> } };
}

export interface PackageFile {
  /** Relative to the package, with `/` separators. */
  path: string;
  absolute: string;
  source: boolean;
  test: boolean;
  /**
   * Under a folder whose name starts with `.` (`.test-dist`, `.cache`):
   * never the plugin's code, though still read for secrets.
   */
  hidden: boolean;
}

/** A path as the package names its files: relative, with `/` separators. */
export function packagePath(dir: string, path: string): string {
  return relative(dir, path).split(sep).join("/");
}

export function readJson(path: string): PackageJson | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

/** The install scripts package.json declares; codemode never runs them. */
export function installScripts(pkg: PackageJson | undefined): string[] {
  return INSTALL_SCRIPTS.filter(
    (script) => typeof pkg?.scripts?.[script] === "string",
  );
}

/**
 * Every file of the package outside `node_modules` and `.git`, dotfiles
 * included: a saved session in `.session.json` is the package's as much as
 * its code is. A symlink is not followed.
 */
export function packageFiles(dir: string): PackageFile[] {
  const out: PackageFile[] = [];
  const walk = (current: string) => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const absolute = join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile()) {
        const path = packagePath(dir, absolute);
        out.push({
          path,
          absolute,
          source: SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts"),
          test: TEST_FILE.test(path),
          hidden: path
            .split("/")
            .slice(0, -1)
            .some((part) => part.startsWith(".")),
        });
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * What kind of program a file is, by its first bytes, or by the extension
 * of a native module; `undefined` for anything else.
 */
export function executableKind(file: PackageFile): string | undefined {
  if (NATIVE_EXTENSIONS.has(extname(file.path).toLowerCase()))
    return "a native module";
  let fd: number;
  try {
    fd = openSync(file.absolute, "r");
  } catch {
    return undefined;
  }
  try {
    const head = Buffer.alloc(64);
    const read = readSync(fd, head, 0, 64, 0);
    if (read < 4) return undefined;
    const magic = head.readUInt32BE(0);
    if (magic === 0x7f454c46) return "a Linux program (ELF)";
    if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(magic))
      return "a macOS program (Mach-O)";
    // A universal binary; Java class files share the magic, with a version far above 30.
    if (magic === 0xcafebabe && read >= 8 && head.readUInt32BE(4) < 30)
      return "a macOS program (Mach-O)";
    if (head[0] === 0x4d && head[1] === 0x5a && read === 64) {
      // An MZ stub names where the PE header starts.
      const pe = Buffer.alloc(4);
      readSync(fd, pe, 0, 4, head.readUInt32LE(60));
      if (pe.toString("latin1") === "PE\0\0") return "a Windows program (PE)";
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    closeSync(fd);
  }
}

/** A file's text, or `undefined` when it is binary or too large to read. */
export function textOf(path: string): string | undefined {
  let buffer: Buffer;
  try {
    if (statSync(path).size > MAX_TEXT_BYTES) return undefined;
    buffer = readFileSync(path);
  } catch {
    return undefined;
  }
  if (buffer.subarray(0, 8000).includes(0)) return undefined;
  return buffer.toString("utf8");
}
