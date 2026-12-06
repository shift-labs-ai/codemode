import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import {
  dataUrlMedia,
  extForMime,
  mediaDir,
  writeImageFile,
  writeMediaFile,
} from "../../../codemode-plugins/_shared/mediaFile.js";

const dir = mkdtempSync(join(tmpdir(), "media-writer-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

describe("shared media writer", () => {
  it("never overwrites another result with the same provider, timestamp, and index", () => {
    const options = { provider: "fal", stamp: 1, index: 0, saveDir: dir };
    const first = writeMediaFile({ ...options, bytes: Buffer.from("first") });
    const second = writeMediaFile({ ...options, bytes: Buffer.from("second") });
    assert.notEqual(first.path, second.path);
    assert.equal(readFileSync(first.path, "utf8"), "first");
    assert.equal(readFileSync(second.path, "utf8"), "second");
    assert.equal(dirname(first.path), dir);
    if (process.platform !== "win32")
      assert.equal(statSync(first.path).mode & 0o777, 0o600);
  });

  it("writes where the caller asked, else where the host keeps output", () => {
    const ctx = { outputDir: "/host/outbox" };
    assert.equal(mediaDir("/asked", ctx), "/asked");
    for (const blank of [undefined, "", "   "])
      assert.equal(mediaDir(blank, ctx), "/host/outbox");
    assert.equal(mediaDir(undefined, {}), undefined);
  });

  it("uses the same writer for base64 image output", () => {
    const out = writeImageFile({
      base64: Buffer.from("image").toString("base64"),
      provider: "openai-image",
      index: 0,
      saveDir: dir,
    });
    assert.equal(readFileSync(out.path, "utf8"), "image");
    assert.equal(out.byteLength, 5);
    assert.ok(out.path.endsWith(".png"));
  });

  it("names an image for what its bytes are, and other media for what it is declared", () => {
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11,
      0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0x00, 0x00,
    ]);
    const options = { provider: "together", index: 0, saveDir: dir };
    for (const out of [
      writeImageFile({ ...options, base64: jpeg.toString("base64") }),
      writeMediaFile({ ...options, bytes: jpeg, mimeType: "image/webp" }),
    ]) {
      assert.equal(out.mimeType, "image/jpeg");
      assert.ok(out.path.endsWith(".jpg"));
    }
    const svg = writeMediaFile({
      ...options,
      bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    });
    assert.equal(svg.mimeType, "image/svg+xml");
    assert.ok(svg.path.endsWith(".svg"));
    // Raw audio samples can open with the bytes a JPEG does.
    const audio = writeMediaFile({
      ...options,
      bytes: jpeg,
      mimeType: "audio/x-pcm",
    });
    assert.equal(audio.mimeType, "audio/x-pcm");
    assert.ok(audio.path.endsWith(".pcm"));
  });

  it("maps MIME types without allowing paths or prototype keys into extensions", () => {
    for (const [mime, ext] of [
      ["image/jpeg", "jpg"],
      ["video/mp4", "mp4"],
      ["audio/mpeg", "mp3"],
      ["audio/wav", "wav"],
      ["audio/ogg", "ogg"],
      ["audio/opus", "opus"],
      ["audio/x-pcm", "pcm"],
      ["IMAGE/PNG; charset=binary", "png"],
      ["x/../../evil", "bin"],
      ["constructor", "bin"],
    ]) {
      assert.equal(extForMime(mime), ext);
    }
    assert.throws(
      () =>
        writeMediaFile({
          provider: "../escape",
          index: 0,
          bytes: new Uint8Array(),
          saveDir: dir,
        }),
      /invalid media provider/,
    );
  });

  it("reads a data: URL's own bytes and type, base64 or percent-encoded", () => {
    assert.deepEqual(dataUrlMedia("data:image/png;base64,aGk=", "fal"), {
      bytes: Buffer.from("hi"),
      mimeType: "image/png",
    });
    assert.deepEqual(dataUrlMedia("data:,hello%20you", "fal"), {
      bytes: Buffer.from("hello you"),
      mimeType: "application/octet-stream",
    });
    for (const bad of [
      "https://example.com/a.png",
      "data:image/png;base64",
      "data:text/plain,%E0%A4%A",
      "data:image/png;base64,",
    ])
      assert.throws(() => dataUrlMedia(bad, "fal"), /^Error: fal: /, bad);
  });
});
