/**
 * Google Meet plugin for codemode, over the Meet REST API v2.
 *
 * Surface area:
 *
 *   space.create / space.get / space.update / space.endActiveConference
 *
 *   conferenceRecord.list / conferenceRecord.get
 *   participant.list / participant.get / participantSession.list
 *   recording.list / recording.get
 *   transcript.list / transcript.get / transcriptEntry.list
 *
 * A space is the meeting room; a conference record is one call held in
 * it; recordings, transcripts and participants belong to a record.
 * `space.update` sets the room's access, moderation and automatic
 * artifacts (recording, transcription, smart notes) before a call starts,
 * including on the Meet a Calendar event created, which Calendar names
 * by its meeting code in `conferenceData.conferenceId`.
 *
 * Meet accepts user authorization only: a person's login, or a service
 * account with domain-wide delegation acting as one (its connection names
 * the user in `serviceAccountSubject`). Recording and transcript files
 * live in Drive and Docs; their records here say where.
 */

import {
  type ActionContext,
  type CodemodePluginAPI,
  pathSegment,
} from "@shiftlabs/codemode";
import * as t from "typebox";
import {
  googleCredential,
  googleJsonRequest,
  googleListAll,
  googleOAuth,
} from "../../_shared/googleAuth.js";
import { maskedFields } from "../../_shared/googleFieldMask.js";
import { resourceName } from "../../_shared/googleNames.js";
import {
  googleConnection,
  optionalBoolean,
} from "../../_shared/googleSchemas.js";
import { atLeastOne, strictObject, stringEnum } from "../../_shared/schemas.js";

const PLUGIN = "googleMeet";
const API_BASE = "https://meet.googleapis.com/v2/";

/**
 * Settings on every space the user can reach, Calendar's included
 * (`space.get`, `space.update`); spaces this app creates and ends
 * (`space.create`, `space.endActiveConference`); and reading conference
 * records and their artifacts.
 */
const SCOPES = [
  "https://www.googleapis.com/auth/meetings.space.settings",
  "https://www.googleapis.com/auth/meetings.space.created",
  "https://www.googleapis.com/auth/meetings.space.readonly",
];

// ─── Request ─────────────────────────────────────────────────────

function meetRequest(
  ctx: ActionContext,
  method: string,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return googleJsonRequest(
    ctx,
    PLUGIN,
    SCOPES,
    method,
    `${API_BASE}${path}`,
    body,
    qs,
  );
}

// ─── Names ───────────────────────────────────────────────────────

/** A meeting code as people type it: `abc-mnop-xyz`. */
const MEETING_CODE = /^[a-z]+-[a-z]+-[a-z]+$/i;

/**
 * The key a space is addressed by, from whichever way the input names
 * it: `spaces/{id}`, a bare ID, a meeting code, or a meeting link
 * (`https://meet.google.com/abc-mnop-xyz`). Only the key's own segment
 * reaches a path.
 */
function spaceKey(input: string): string {
  let value = input.trim();
  const link = /^https:\/\/meet\.google\.com\/([^/?#]+)/.exec(value);
  if (link) value = link[1];
  if (value.startsWith("spaces/")) value = value.slice("spaces/".length);
  return value;
}

/**
 * `spaces/{id}`: the canonical name `space.update` and
 * `space.endActiveConference` need. A meeting code only aliases a space
 * for reading, so one is resolved through `spaces.get` first.
 */
async function spaceName(ctx: ActionContext, input: string): Promise<string> {
  const key = spaceKey(input);
  if (!MEETING_CODE.test(key)) return `spaces/${pathSegment(key)}`;
  const space = (await meetRequest(
    ctx,
    "GET",
    `spaces/${pathSegment(key)}`,
  )) as {
    name?: unknown;
  };
  if (typeof space.name !== "string" || !space.name.startsWith("spaces/"))
    throw new Error(`${PLUGIN}: no space answered for meeting code ${key}`);
  return `spaces/${pathSegment(space.name.slice("spaces/".length))}`;
}

const spaceInput = t.String({
  minLength: 1,
  description:
    "The space: its name (spaces/jQCFfuBOdN5z), its meeting code (abc-mnop-xyz, as a Calendar event's conferenceData.conferenceId), or its meeting link",
});

/**
 * A conference record, by its ID or its name (`conferenceRecords/{id}`),
 * as `conferenceRecord.list` and a space's `activeConference` answer it.
 */
const conferenceInput = t.String({
  minLength: 1,
  description:
    "The conference record: its name (conferenceRecords/abc123) or its ID",
});

function conferenceName(input: string): string {
  const id = input.startsWith("conferenceRecords/")
    ? input.slice("conferenceRecords/".length)
    : input;
  return `conferenceRecords/${pathSegment(id)}`;
}

/** A resource beneath a conference record, named as its list answers it. */
function child(collection: string, what: string) {
  return resourceName(
    ["conferenceRecords", "*", collection, "*"],
    `The ${what}'s name, as its list answers it: conferenceRecords/abc123/${collection}/def456`,
  );
}

const PARTICIPANT = child("participants", "participant");
const RECORDING = child("recordings", "recording");
const TRANSCRIPT = child("transcripts", "transcript");

// ─── Space settings ──────────────────────────────────────────────

const onOff = (value: boolean | undefined) =>
  value === undefined ? undefined : value ? "ON" : "OFF";
const restriction = stringEnum(["HOSTS_ONLY", "NO_RESTRICTION"] as const);

/** A space's settings, as the inputs that set them. */
const spaceSettings = {
  accessType: t.Optional(
    stringEnum(["OPEN", "TRUSTED", "RESTRICTED"] as const, {
      description:
        "Who joins without knocking: OPEN anyone with the link, TRUSTED the host's organization and invitees, RESTRICTED invitees only",
    }),
  ),
  entryPointAccess: t.Optional(
    stringEnum(["ALL", "CREATOR_APP_ONLY"] as const, {
      description:
        "ALL entry points, or only those of the Cloud project that created the space",
    }),
  ),
  moderation: t.Optional(
    t.Boolean({
      description:
        "Host management on: the restrictions below and co-hosts take effect",
    }),
  ),
  chatRestriction: t.Optional(restriction),
  reactionRestriction: t.Optional(restriction),
  presentRestriction: t.Optional(restriction),
  joinAsViewer: t.Optional(
    t.Boolean({
      description: "Under moderation, people join as viewers by default",
    }),
  ),
  attendanceReport: t.Optional(
    t.Boolean({
      description: "Generate an attendance report to Drive and email",
    }),
  ),
  autoRecording: t.Optional(
    t.Boolean({
      description: "Record automatically when someone who may record joins",
    }),
  ),
  autoTranscription: t.Optional(
    t.Boolean({
      description:
        "Transcribe automatically when someone who may transcribe joins",
    }),
  ),
  autoSmartNotes: t.Optional(
    t.Boolean({
      description:
        'Take smart notes ("Take notes for me") automatically when someone who may joins',
    }),
  ),
};

/**
 * The settings given, keyed by their mask paths beneath the space, so
 * one mapping builds both a new space's body and an update's mask.
 */
function settingsFields(
  p: t.Static<t.TObject<typeof spaceSettings>>,
): Record<string, unknown> {
  return {
    "config.access_type": p.accessType,
    "config.entry_point_access": p.entryPointAccess,
    "config.moderation": onOff(p.moderation),
    "config.moderation_restrictions.chat_restriction": p.chatRestriction,
    "config.moderation_restrictions.reaction_restriction":
      p.reactionRestriction,
    "config.moderation_restrictions.present_restriction": p.presentRestriction,
    "config.moderation_restrictions.default_join_as_viewer_type": onOff(
      p.joinAsViewer,
    ),
    "config.attendance_report_generation_type":
      p.attendanceReport === undefined
        ? undefined
        : p.attendanceReport
          ? "GENERATE_REPORT"
          : "DO_NOT_GENERATE",
    "config.artifact_config.recording_config.auto_recording_generation": onOff(
      p.autoRecording,
    ),
    "config.artifact_config.transcription_config.auto_transcription_generation":
      onOff(p.autoTranscription),
    "config.artifact_config.smart_notes_config.auto_smart_notes_generation":
      onOff(p.autoSmartNotes),
  };
}

// ─── Lists ───────────────────────────────────────────────────────

const filterInput = (fields: string) =>
  t.Optional(
    t.String({
      minLength: 1,
      description: `A filter in Google's EBNF syntax over ${fields}`,
    }),
  );

/** One page of a list, or every page; `max` is the API's page ceiling. */
function paging(max: number) {
  return {
    pageSize: t.Optional(
      t.Integer({
        minimum: 1,
        maximum: max,
        description: `The most to answer in one page (at most ${max})`,
      }),
    ),
    pageToken: t.Optional(
      t.String({
        minLength: 1,
        description:
          "nextPageToken of the page before, with every other input the same",
      }),
    ),
    returnAll: optionalBoolean,
  };
}

/**
 * A list's page as the API answers it, nextPageToken included; or, with
 * `returnAll`, every item across its pages.
 */
async function list(
  ctx: ActionContext,
  path: string,
  key: string,
  max: number,
  p: { pageSize?: number; pageToken?: string; returnAll?: boolean },
  query: Record<string, unknown> = {},
): Promise<unknown> {
  const qs = { ...query, pageToken: p.pageToken };
  if (p.returnAll)
    return googleListAll(
      (page) => meetRequest(ctx, "GET", path, undefined, page),
      key,
      { ...qs, pageSize: p.pageSize ?? max },
    );
  return meetRequest(ctx, "GET", path, undefined, {
    ...qs,
    pageSize: p.pageSize,
  });
}

/** Conference filters: the caller's, and the space it is held in. */
function conferenceFilter(
  space: string | undefined,
  filter: string | undefined,
): string | undefined {
  const clauses: string[] = [];
  if (space !== undefined) {
    const key = spaceKey(space);
    if (!/^[A-Za-z0-9_-]+$/.test(key))
      throw new Error(
        `${PLUGIN}: not a space name, ID or meeting code: ${space}`,
      );
    clauses.push(
      MEETING_CODE.test(key)
        ? `space.meeting_code = "${key}"`
        : `space.name = "spaces/${key}"`,
    );
  }
  if (filter !== undefined) clauses.push(`(${filter})`);
  return clauses.length ? clauses.join(" AND ") : undefined;
}

// ─── Plugin ──────────────────────────────────────────────────────

const settingsChange = atLeastOne(spaceSettings);

export default function googleMeet(rl: CodemodePluginAPI) {
  rl.setName(PLUGIN);
  rl.setVersion("0.1.0");
  rl.setCredential(googleCredential(PLUGIN, SCOPES));

  rl.setOAuth(googleOAuth(PLUGIN, SCOPES, "GOOGLE_MEET"));

  rl.setConnectionSchema(t.Object(googleConnection("GOOGLE_MEET")));

  // ── Spaces ────────────────────────────────────────────

  rl.registerAction("space.create", {
    access: "write",
    description:
      "Create a meeting space (a standalone Meet link), with any settings given",
    inputSchema: strictObject(spaceSettings),
    async execute(p, ctx) {
      const { body } = maskedFields(settingsFields(p));
      return meetRequest(ctx, "POST", "spaces", body);
    },
  });

  rl.registerAction("space.get", {
    access: "read",
    description:
      "Get a meeting space: its link, meeting code, settings and active conference",
    inputSchema: strictObject({ space: spaceInput }),
    async execute(p, ctx) {
      return meetRequest(
        ctx,
        "GET",
        `spaces/${pathSegment(spaceKey(p.space))}`,
      );
    },
  });

  rl.registerAction("space.update", {
    access: "write",
    description:
      "Change a meeting space's settings, only those given: access, moderation, and automatic recording, transcription and smart notes. Works on the Meet of a Calendar event by its meeting code.",
    inputSchema: strictObject(
      { space: spaceInput, ...spaceSettings },
      settingsChange,
    ),
    async execute(p, ctx) {
      const { body, updateMask } = maskedFields(settingsFields(p));
      return meetRequest(ctx, "PATCH", await spaceName(ctx, p.space), body, {
        updateMask,
      });
    },
  });

  rl.registerAction("space.endActiveConference", {
    access: "write",
    description:
      "End the call running in a space, removing everyone from it. Only for spaces this app created.",
    inputSchema: strictObject({ space: spaceInput }),
    async execute(p, ctx) {
      await meetRequest(
        ctx,
        "POST",
        `${await spaceName(ctx, p.space)}:endActiveConference`,
      );
      return { success: true };
    },
  });

  // ── Conference records ────────────────────────────────

  rl.registerAction("conferenceRecord.list", {
    access: "read",
    description:
      "List conference records (calls held), newest first. Records are kept 30 days after a call ends.",
    inputSchema: strictObject({
      space: t.Optional(spaceInput),
      filter: filterInput(
        'space.meeting_code, space.name, start_time and end_time, e.g. start_time>="2026-01-01T00:00:00Z" or end_time IS NULL for calls in progress',
      ),
      ...paging(100),
    }),
    async execute(p, ctx) {
      return list(ctx, "conferenceRecords", "conferenceRecords", 100, p, {
        filter: conferenceFilter(p.space, p.filter),
      });
    },
  });

  rl.registerAction("conferenceRecord.get", {
    access: "read",
    description: "Get a conference record: its space, start and end",
    inputSchema: strictObject({ conferenceRecord: conferenceInput }),
    async execute(p, ctx) {
      return meetRequest(ctx, "GET", conferenceName(p.conferenceRecord));
    },
  });

  // ── Participants ──────────────────────────────────────

  rl.registerAction("participant.list", {
    access: "read",
    description:
      "List who joined a call: signed-in, anonymous and phone participants, with first join and last leave",
    inputSchema: strictObject({
      conferenceRecord: conferenceInput,
      filter: filterInput(
        "earliest_start_time and latest_end_time, e.g. latest_end_time IS NULL for those still in the call",
      ),
      ...paging(250),
    }),
    async execute(p, ctx) {
      return list(
        ctx,
        `${conferenceName(p.conferenceRecord)}/participants`,
        "participants",
        250,
        p,
        { filter: p.filter },
      );
    },
  });

  rl.registerAction("participant.get", {
    access: "read",
    description: "Get one participant of a call",
    inputSchema: strictObject({ participant: PARTICIPANT.schema }),
    async execute(p, ctx) {
      return meetRequest(ctx, "GET", PARTICIPANT.path(p.participant));
    },
  });

  rl.registerAction("participantSession.list", {
    access: "read",
    description:
      "List a participant's sessions in a call: each time they joined and left",
    inputSchema: strictObject({
      participant: PARTICIPANT.schema,
      filter: filterInput(
        "start_time and end_time, e.g. end_time IS NULL for a session in progress",
      ),
      ...paging(250),
    }),
    async execute(p, ctx) {
      return list(
        ctx,
        `${PARTICIPANT.path(p.participant)}/participantSessions`,
        "participantSessions",
        250,
        p,
        { filter: p.filter },
      );
    },
  });

  // ── Recordings ────────────────────────────────────────

  rl.registerAction("recording.list", {
    access: "read",
    description:
      "List a call's recordings, each with its state and the Drive file it was saved to",
    inputSchema: strictObject({
      conferenceRecord: conferenceInput,
      ...paging(100),
    }),
    async execute(p, ctx) {
      return list(
        ctx,
        `${conferenceName(p.conferenceRecord)}/recordings`,
        "recordings",
        100,
        p,
      );
    },
  });

  rl.registerAction("recording.get", {
    access: "read",
    description: "Get one recording: its state and Drive file",
    inputSchema: strictObject({ recording: RECORDING.schema }),
    async execute(p, ctx) {
      return meetRequest(ctx, "GET", RECORDING.path(p.recording));
    },
  });

  // ── Transcripts ───────────────────────────────────────

  rl.registerAction("transcript.list", {
    access: "read",
    description:
      "List a call's transcripts, each with its state and the Google Doc it was saved to",
    inputSchema: strictObject({
      conferenceRecord: conferenceInput,
      ...paging(100),
    }),
    async execute(p, ctx) {
      return list(
        ctx,
        `${conferenceName(p.conferenceRecord)}/transcripts`,
        "transcripts",
        100,
        p,
      );
    },
  });

  rl.registerAction("transcript.get", {
    access: "read",
    description: "Get one transcript: its state and Google Doc",
    inputSchema: strictObject({ transcript: TRANSCRIPT.schema }),
    async execute(p, ctx) {
      return meetRequest(ctx, "GET", TRANSCRIPT.path(p.transcript));
    },
  });

  rl.registerAction("transcriptEntry.list", {
    access: "read",
    description:
      "List a transcript's entries in spoken order: each the participant, the text, its language and its start and end. Use returnAll for the whole transcript.",
    inputSchema: strictObject({
      transcript: TRANSCRIPT.schema,
      ...paging(100),
    }),
    async execute(p, ctx) {
      return list(
        ctx,
        `${TRANSCRIPT.path(p.transcript)}/entries`,
        "transcriptEntries",
        100,
        p,
      );
    },
  });
}
