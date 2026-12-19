/**
 * airtop's file.upload takes the file by URL: a data: URL's own bytes,
 * or a download of any other URL through the call's network.
 */

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import airtop from "../../../codemode-plugins/airtop/src/index.js";
import { createPluginAPI } from "../plugin/api.js";
import type { ActionContext } from "../plugin/types.js";
import { getAction, stubFetch } from "./helpers/plugin.js";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function upload() {
  const { api, resolve } = createPluginAPI("airtop");
  airtop(api);
  return getAction(resolve(), "file.upload");
}

const ctx: ActionContext = {
  connection: { name: "t", plugin: "airtop", config: { apiKey: "k" } },
  log: { info() {}, warn() {}, error() {} },
  async updateConnection() {},
};

/** Airtop's API answering every call with a file id, and what it was sent. */
function airtopApi() {
  const sent: Array<{ url: string; body: unknown }> = [];
  stubFetch(async (input, init) => {
    const url = String(input);
    sent.push({
      url,
      body: init?.body
        ? JSON.parse(Buffer.from(init.body as Uint8Array).toString())
        : undefined,
    });
    if (url.startsWith("https://files.example/"))
      return new Response("downloaded");
    return Response.json({ data: { id: "f1" } });
  });
  return sent;
}

const input = (url: string) => ({
  sessionId: "s1",
  windowId: "w1",
  fileName: "a.txt",
  url,
  triggerFileInput: false,
});

describe("airtop file.upload", () => {
  it("uploads a data: URL's own bytes, its scheme in any case, fetching nothing for them", async () => {
    for (const dataUrl of [
      "data:text/plain,inline%20file",
      "DATA:text/plain,inline%20file",
    ]) {
      const sent = airtopApi();
      await upload().execute(input(dataUrl), ctx);
      assert.deepEqual(sent[0], {
        url: "https://api.airtop.ai/api/v1/files",
        body: {
          fileName: "a.txt",
          fileType: "customer_upload",
          content: Buffer.from("inline file").toString("base64"),
        },
      });
      assert.ok(
        sent.every(({ url }) => url.startsWith("https://api.airtop.ai")),
        dataUrl,
      );
    }
  });

  it("refuses a data: URL it cannot read, sending nothing anywhere", async () => {
    const sent = airtopApi();
    for (const [url, message] of [
      ["data:text/plain", "airtop: malformed data URL"],
      ["data:text/plain;base64,", "airtop: empty inline media"],
    ])
      await assert.rejects(upload().execute(input(url), ctx), { message }, url);
    assert.deepEqual(sent, []);
  });

  it("downloads any other URL and uploads what it answered", async () => {
    const sent = airtopApi();
    await upload().execute(input("https://files.example/a.txt"), ctx);
    assert.equal(sent[0].url, "https://files.example/a.txt");
    assert.deepEqual(sent[1].body, {
      fileName: "a.txt",
      fileType: "customer_upload",
      content: Buffer.from("downloaded").toString("base64"),
    });
  });
});
