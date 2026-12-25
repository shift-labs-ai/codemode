import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import shiftTranscription from "../../../codemode-plugins/shiftTranscription/src/index.js";
import shiftTranscriptionGoogle from "../../../codemode-plugins/shiftTranscriptionGoogle/src/index.js";
import { type CodemodePluginAPI, createPluginAPI } from "../plugin/api.js";
import type { ActionContext } from "../plugin/types.js";
import { getAction, stubFetch } from "./helpers/plugin.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function make(name: string, plugin: (api: CodemodePluginAPI) => void) {
  const { api, resolve } = createPluginAPI(name);
  plugin(api);
  return resolve();
}

function ctx(plugin: string): ActionContext {
  return {
    connection: { name: plugin, plugin, config: { apiKey: "shift_test" } },
    log: { info() {}, warn() {}, error() {} },
    async updateConnection() {},
  };
}

/** Runs transcription.transcribe and answers the asset body each plugin sent. */
async function assetBodyOf(
  name: string,
  plugin: (api: CodemodePluginAPI) => void,
): Promise<unknown> {
  const directory = await mkdtemp(
    join(tmpdir(), "shift-transcription-google-"),
  );
  const media = join(directory, "note.mp3");
  await writeFile(media, "media-bytes");
  let assetBody: unknown;
  stubFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/v1/services/transcription/assets")) {
      assetBody = JSON.parse(String(init?.body));
      return Response.json({
        asset: { id: "asset_1" },
        upload: {
          method: "PUT",
          url: "https://uploads.invalid/asset_1",
          headers: { "content-type": "audio/mpeg" },
          expiresAt: "2026-12-17T12:15:00.000Z",
        },
      });
    }
    if (url === "https://uploads.invalid/asset_1") {
      return new Response(null, { status: 200 });
    }
    if (url.endsWith("/assets/asset_1/complete")) {
      return Response.json({ id: "asset_1", status: "ready" });
    }
    if (url.endsWith("/v1/services/transcription/jobs")) {
      return Response.json({ id: "job_1", status: "queued" });
    }
    throw new Error(`unexpected request: ${url}`);
  });
  await getAction(make(name, plugin), "transcription.transcribe").execute(
    { path: media },
    ctx(name),
  );
  return assetBody;
}

describe("shiftTranscriptionGoogle plugin", () => {
  it("offers exactly shiftTranscription's actions", () => {
    const google = make("shiftTranscriptionGoogle", shiftTranscriptionGoogle);
    const original = make("shiftTranscription", shiftTranscription);
    assert.deepEqual(
      Object.keys(google.actions).sort(),
      Object.keys(original.actions).sort(),
    );
  });

  it("asks Shift Cloud to run its uploads on Google", async () => {
    assert.deepEqual(
      await assetBodyOf("shiftTranscriptionGoogle", shiftTranscriptionGoogle),
      { contentType: "audio/mpeg", sizeBytes: 11, cloud: "gcp" },
    );
  });

  it("leaves shiftTranscription's uploads to Shift Cloud's own routing", async () => {
    assert.deepEqual(
      await assetBodyOf("shiftTranscription", shiftTranscription),
      { contentType: "audio/mpeg", sizeBytes: 11 },
    );
  });
});
