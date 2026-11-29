/**
 * googleMeet: what each action sends. A space is addressed however the
 * caller names it, a meeting code resolved to the space's name where Meet
 * needs one; settings become a body and the update mask that names them;
 * lists page or gather; a conference is filtered by its space.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import googleMeet from "../../../codemode-plugins/googleMeet/src/index.js";
import type { AuthenticatedRequest } from "../credentials/transport.js";
import { createPluginAPI } from "../plugin/api.js";
import type { ActionContext } from "../plugin/types.js";

type Answer = (request: AuthenticatedRequest) => unknown;

function run(action: string, input: Record<string, unknown>, answer: Answer) {
  const { api, resolve } = createPluginAPI("googleMeet");
  googleMeet(api);
  const found = resolve().actions.find((a) => a.name === action);
  assert.ok(found, `expected googleMeet.${action}`);
  const requests: AuthenticatedRequest[] = [];
  const ctx: ActionContext = {
    connection: { name: "googleMeet", plugin: "googleMeet", config: {} },
    credentials: {
      async request(request) {
        requests.push(request);
        return Response.json(answer(request));
      },
      async probe() {
        return { outcome: "unverified" };
      },
    },
    log: { info() {}, warn() {}, error() {} },
    async updateConnection() {},
  };
  return { result: Promise.resolve(found.execute(input, ctx)), requests };
}

function json(request: AuthenticatedRequest): unknown {
  const raw = request.body;
  if (raw === undefined) return undefined;
  return JSON.parse(
    typeof raw === "string" ? raw : new TextDecoder().decode(raw),
  );
}

describe("googleMeet spaces", () => {
  it("reads a space by its meeting link's code", async () => {
    const { result, requests } = run(
      "space.get",
      { space: "https://meet.google.com/abc-mnop-xyz?authuser=0" },
      () => ({ name: "spaces/jQCFfuBOdN5z" }),
    );
    await result;
    assert.equal(requests.length, 1);
    assert.equal(requests[0].target, "meet");
    assert.equal(requests[0].method, "GET");
    assert.equal(requests[0].path, "spaces/abc-mnop-xyz");
  });

  it("resolves a meeting code to the space's name before changing it, and sends only the settings given", async () => {
    const { result, requests } = run(
      "space.update",
      {
        space: "abc-mnop-xyz",
        autoRecording: true,
        autoTranscription: false,
        accessType: "TRUSTED",
      },
      (request) =>
        request.method === "GET"
          ? { name: "spaces/jQCFfuBOdN5z" }
          : { ok: true },
    );
    await result;
    assert.deepEqual(
      requests.map((r) => `${r.method} ${r.path.split("?")[0]}`),
      ["GET spaces/abc-mnop-xyz", "PATCH spaces/jQCFfuBOdN5z"],
    );
    const mask = new URLSearchParams(requests[1].path.split("?")[1]).get(
      "updateMask",
    );
    assert.deepEqual(mask?.split(",").sort(), [
      "config.access_type",
      "config.artifact_config.recording_config.auto_recording_generation",
      "config.artifact_config.transcription_config.auto_transcription_generation",
    ]);
    assert.deepEqual(json(requests[1]), {
      config: {
        accessType: "TRUSTED",
        artifactConfig: {
          recordingConfig: { autoRecordingGeneration: "ON" },
          transcriptionConfig: { autoTranscriptionGeneration: "OFF" },
        },
      },
    });
  });

  it("changes a space named by its name without reading it first", async () => {
    const { result, requests } = run(
      "space.update",
      {
        space: "spaces/jQCFfuBOdN5z",
        moderation: true,
        chatRestriction: "HOSTS_ONLY",
        joinAsViewer: false,
        attendanceReport: true,
      },
      () => ({}),
    );
    await result;
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, "PATCH");
    assert.equal(requests[0].path.split("?")[0], "spaces/jQCFfuBOdN5z");
    assert.deepEqual(json(requests[0]), {
      config: {
        moderation: "ON",
        moderationRestrictions: {
          chatRestriction: "HOSTS_ONLY",
          defaultJoinAsViewerType: "OFF",
        },
        attendanceReportGenerationType: "GENERATE_REPORT",
      },
    });
  });

  it("creates a space with its settings and no mask", async () => {
    const { result, requests } = run(
      "space.create",
      { autoSmartNotes: true },
      () => ({ name: "spaces/new" }),
    );
    assert.deepEqual(await result, { name: "spaces/new" });
    assert.equal(requests[0].method, "POST");
    assert.equal(requests[0].path, "spaces");
    assert.deepEqual(json(requests[0]), {
      config: {
        artifactConfig: {
          smartNotesConfig: { autoSmartNotesGeneration: "ON" },
        },
      },
    });
  });

  it("ends a space's call by its name", async () => {
    const { result, requests } = run(
      "space.endActiveConference",
      { space: "jQCFfuBOdN5z" },
      () => ({}),
    );
    assert.deepEqual(await result, { success: true });
    assert.equal(requests[0].method, "POST");
    assert.equal(requests[0].path, "spaces/jQCFfuBOdN5z:endActiveConference");
  });

  it("refuses a meeting code that answers no space", async () => {
    const { result } = run(
      "space.update",
      { space: "abc-mnop-xyz", autoRecording: true },
      () => ({}),
    );
    await assert.rejects(
      result,
      /no space answered for meeting code abc-mnop-xyz/,
    );
  });
});

describe("googleMeet conference records", () => {
  it("filters by a space's meeting code beside the caller's filter", async () => {
    const { result, requests } = run(
      "conferenceRecord.list",
      { space: "abc-mnop-xyz", filter: "end_time IS NULL", pageSize: 5 },
      () => ({ conferenceRecords: [] }),
    );
    await result;
    const query = new URLSearchParams(requests[0].path.split("?")[1]);
    assert.equal(requests[0].path.split("?")[0], "conferenceRecords");
    assert.equal(
      query.get("filter"),
      'space.meeting_code = "abc-mnop-xyz" AND (end_time IS NULL)',
    );
    assert.equal(query.get("pageSize"), "5");
  });

  it("filters by a space's name", async () => {
    const { result, requests } = run(
      "conferenceRecord.list",
      { space: "spaces/jQCFfuBOdN5z" },
      () => ({}),
    );
    await result;
    const query = new URLSearchParams(requests[0].path.split("?")[1]);
    assert.equal(query.get("filter"), 'space.name = "spaces/jQCFfuBOdN5z"');
  });

  it("refuses a space that could break out of the filter's quotes", async () => {
    const { result, requests } = run(
      "conferenceRecord.list",
      { space: 'x" OR space.name != "' },
      () => ({}),
    );
    await assert.rejects(result, /not a space name, ID or meeting code/);
    assert.deepEqual(requests, []);
  });

  it("gathers every page of a transcript with returnAll", async () => {
    const { result, requests } = run(
      "transcriptEntry.list",
      { transcript: "conferenceRecords/c1/transcripts/t1", returnAll: true },
      (request) =>
        request.path.includes("pageToken=p2")
          ? { transcriptEntries: [{ text: "two" }] }
          : { transcriptEntries: [{ text: "one" }], nextPageToken: "p2" },
    );
    assert.deepEqual(await result, [{ text: "one" }, { text: "two" }]);
    assert.equal(requests.length, 2);
    assert.equal(
      requests[0].path,
      "conferenceRecords/c1/transcripts/t1/entries?pageSize=100",
    );
  });

  it("answers one page as the API does, its token included", async () => {
    const page = { recordings: [{ name: "r" }], nextPageToken: "n" };
    const { result, requests } = run(
      "recording.list",
      { conferenceRecord: "c1", pageToken: "p" },
      () => page,
    );
    assert.deepEqual(await result, page);
    assert.equal(
      requests[0].path,
      "conferenceRecords/c1/recordings?pageToken=p",
    );
  });

  it("refuses a child name of another shape before any request", async () => {
    for (const [action, input] of [
      ["participant.get", { participant: "conferenceRecords/c/recordings/r" }],
      ["recording.get", { recording: "spaces/s/recordings/r" }],
      [
        "transcriptEntry.list",
        { transcript: "conferenceRecords/c/transcripts" },
      ],
    ] as const) {
      const { result, requests } = run(action, input, () => ({}));
      await assert.rejects(result, { code: "request_not_allowed" }, action);
      assert.deepEqual(requests, [], action);
    }
  });
});
