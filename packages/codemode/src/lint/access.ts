import { words } from "./names.js";

/** An action as these rules see it: its name and its `access` label, whatever was written. */
interface LabelledAction {
  name: string;
  access?: string;
}

/**
 * What is wrong with an action's `access` label, or undefined when nothing
 * is. Hosts gate actions on `access`, so an action must declare one, and
 * one whose verb changes something is a write whatever it is labelled: a
 * mislabelled mutation is a permission hole. Labelling a read-shaped
 * action `write` is always allowed, the conservative call.
 *
 * The bundled plugins' access check (`scripts/lint-plugin-access.ts`)
 * holds both halves as errors. `codemode lint` holds the undeclared half
 * as an error and judges verbs with `writeVerbOf`, a wider vocabulary
 * that warns, because it reads plugins whose names nobody here chose.
 */
export function accessProblem(
  action: LabelledAction,
):
  | { kind: "undeclared" }
  | { kind: "mutating-read"; verb: string }
  | undefined {
  if (action.access !== "read" && action.access !== "write")
    return { kind: "undeclared" };
  const verb = verbOf(action.name);
  if (action.access === "read" && MUTATING_VERBS.has(verb))
    return { kind: "mutating-read", verb };
  return undefined;
}

/** The verbs that change something. */
const MUTATING_VERBS: ReadonlySet<string> = new Set([
  "add",
  "append",
  "approve",
  "archive",
  "assign",
  "cancel",
  "close",
  "copy",
  "create",
  "delete",
  "disable",
  "edit",
  "enable",
  "forward",
  "grant",
  "insert",
  "install",
  "invite",
  "leave",
  "mark",
  "merge",
  "move",
  "post",
  "publish",
  "push",
  "reject",
  "remove",
  "rename",
  "reopen",
  "replace",
  "reply",
  "restart",
  "restore",
  "revoke",
  "rotate",
  "send",
  "set",
  "share",
  "start",
  "stop",
  "submit",
  "trash",
  "trigger",
  "unarchive",
  "unassign",
  "uninstall",
  "unpublish",
  "unshare",
  "unsubscribe",
  "untrash",
  "update",
  "upload",
  "upsert",
]);

/**
 * The words of an action name's last segment (`record.createMany` →
 * create, many; `create_booking` → create, booking). The first is its
 * verb, so a noun such as `order.get` or `release.list` is not mistaken
 * for one.
 */
function nameWords(actionName: string): string[] {
  return words(actionName.split(".").at(-1) ?? actionName);
}

function verbOf(actionName: string): string {
  return nameWords(actionName)[0] ?? "";
}

/**
 * Verbs beyond `MUTATING_VERBS` that change something in the services
 * outside plugins call: bookings, payments, messages, accounts, devices.
 * `codemode lint` warns on a `read` action named by one; the bundled check
 * keeps its own list as an error.
 *
 * Only verbs that are rarely a noun or a read are here. Measured on 720
 * customer plugins, these name reads at least as often as writes, and are
 * left out: save (a download to the workspace), resolve, checkout,
 * schedule, connect, link, watch, pin, patch, finish, block, issue, label,
 * tag, flag, store, sync, import, execute, invoke, sign, checkin.
 */
const WRITE_VERBS: ReadonlySet<string> = new Set([
  ...MUTATING_VERBS,
  "accept",
  "activate",
  "apply",
  "attach",
  "ban",
  "book",
  "charge",
  "clear",
  "clone",
  "comment",
  "commit",
  "complete",
  "confirm",
  "deactivate",
  "decline",
  "decrement",
  "deploy",
  "destroy",
  "detach",
  "disconnect",
  "dismiss",
  "dispatch",
  "drop",
  "duplicate",
  "enqueue",
  "enroll",
  "erase",
  "follow",
  "increment",
  "kick",
  "kill",
  "launch",
  "like",
  "lock",
  "migrate",
  "modify",
  "mute",
  "notify",
  "pause",
  "pay",
  "prepend",
  "provision",
  "purge",
  "put",
  "react",
  "refund",
  "regenerate",
  "register",
  "reorder",
  "reschedule",
  "reserve",
  "reset",
  "resize",
  "resume",
  "scale",
  "snooze",
  "subscribe",
  "suspend",
  "terminate",
  "toggle",
  "transfer",
  "truncate",
  "unblock",
  "unenroll",
  "unfollow",
  "unlink",
  "unlock",
  "unmute",
  "unpin",
  "unregister",
  "unset",
  "untag",
  "unwatch",
  "vote",
  "wipe",
  "write",
]);

/**
 * The verb a `read` action's name suggests is a write, or `undefined`.
 * A name is a guess, so `codemode lint` makes this a warning and the
 * label stands.
 */
export function writeVerbOf(action: LabelledAction): string | undefined {
  if (action.access !== "read") return undefined;
  const [verb = "", ...later] = nameWords(action.name);
  if (!WRITE_VERBS.has(verb)) return undefined;
  // `trashRead`, `deleteStatus`: a later word says it reads.
  return later.some((word) => READ_WORDS.has(word)) ? undefined : verb;
}

/** Words that, after a verb, make an action name a read of it. */
const READ_WORDS: ReadonlySet<string> = new Set([
  "read",
  "get",
  "list",
  "search",
  "find",
  "count",
  "status",
  "preview",
  "info",
  "view",
  "check",
  "lookup",
  "describe",
  "history",
  "log",
  "logs",
]);
