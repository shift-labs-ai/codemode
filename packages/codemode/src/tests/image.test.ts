import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import {
  imageBase64,
  imageDataUrl,
  imageFacts,
  isDataUrl,
  readDataUrl,
  readLocalImage,
} from "../utils/image.js";
import { png } from "./helpers/image.js";

const dir = mkdtempSync(join(tmpdir(), "image-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

describe("imageFacts", () => {
  it("tells an image's type and size from its first bytes", () => {
    assert.deepEqual(imageFacts(png(640, 480)), {
      mimeType: "image/png",
      width: 640,
      height: 480,
    });
    const gif = Buffer.alloc(16);
    gif.write("GIF89a");
    gif.writeUInt16LE(320, 6);
    gif.writeUInt16LE(200, 8);
    assert.deepEqual(imageFacts(gif), {
      mimeType: "image/gif",
      width: 320,
      height: 200,
    });
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11,
      0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0x00, 0x00,
    ]);
    assert.deepEqual(imageFacts(jpeg), {
      mimeType: "image/jpeg",
      width: 640,
      height: 480,
    });
    const webp = Buffer.alloc(30);
    webp.write("RIFF");
    webp.write("WEBP", 8);
    webp.write("VP8X", 12);
    webp.writeUIntLE(799, 24, 3);
    webp.writeUIntLE(599, 27, 3);
    assert.deepEqual(imageFacts(webp), {
      mimeType: "image/webp",
      width: 800,
      height: 600,
    });
    assert.deepEqual(
      imageFacts(
        Buffer.from(
          '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>',
        ),
      ),
      { mimeType: "image/svg+xml" },
    );
    assert.equal(imageFacts(Buffer.from("plain text, long enough")), undefined);
  });
});

describe("an image's bytes for an API", () => {
  it("are base64, or a data URL with the image's type", () => {
    const image = { bytes: new Uint8Array([0]), mimeType: "image/png" };
    assert.equal(imageBase64(image), "AA==");
    assert.equal(imageDataUrl(image), "data:image/png;base64,AA==");
  });

  it("are read back from a data URL, base64 or percent-encoded, and a malformed or empty one is refused", () => {
    const image = { bytes: Buffer.from("hi"), mimeType: "image/png" };
    assert.deepEqual(readDataUrl(imageDataUrl(image), "fal"), image);
    assert.deepEqual(readDataUrl("data:,hello%20you", "fal"), {
      bytes: Buffer.from("hello you"),
      mimeType: "application/octet-stream",
    });
    for (const bad of [
      "https://example.com/a.png",
      "data:image/png;base64",
      "data:image/png;base64,",
      "data:,",
      // A comma after the fragment is no part of the URL.
      "data:image/png#frag,AA==",
      "data:,#hello",
    ])
      assert.throws(() => readDataUrl(bad, "fal"), /^Error: fal: /, bad);
  });

  it("percent-decode byte by byte, up to the fragment: any byte as %XX, and a % that starts no escape as itself", () => {
    for (const [value, bytes] of [
      ["data:,a%23b#c", [...Buffer.from("a#b")]],
      ["data:image/png;base64,AA==#frag", [0x00]],
      ["data:application/octet-stream,%FF%00%e0", [0xff, 0x00, 0xe0]],
      ["data:,%E0%A4%A", [0xe0, 0xa4, 0x25, 0x41]],
      ["data:,100%", [...Buffer.from("100%")]],
      ["data:,%zz%4", [...Buffer.from("%zz%4")]],
    ] as const)
      assert.deepEqual(
        readDataUrl(value, "fal").bytes,
        Buffer.from(bytes),
        value,
      );
  });

  it("are base64 when the last parameter says so, in any case, after its escapes are decoded, and percent-encoded otherwise", () => {
    const zero = Buffer.from([0]);
    for (const value of [
      "data:image/png;BASE64,AA==",
      "data:image/png;Base64 ,AA==",
      "data:image/png;charset=x;base64,AA==",
      "data:image/png;base64,AA%3D%3D",
      "data:image/png;base64,A%41==",
    ])
      assert.deepEqual(
        readDataUrl(value, "fal"),
        { bytes: zero, mimeType: "image/png" },
        value,
      );
    // base64 that is not the last parameter is a parameter like any other.
    assert.deepEqual(readDataUrl("data:text/plain;base64;x=y,AA==", "fal"), {
      bytes: Buffer.from("AA=="),
      mimeType: "text/plain",
    });
    assert.deepEqual(
      readDataUrl("data:;base64,AA==", "fal").mimeType,
      "application/octet-stream",
    );
  });

  it("are a data URL by a scheme in any case, as every URL scheme is", () => {
    for (const value of ["data:,a", "DATA:,a", "Data:image/png;base64,AA=="])
      assert.equal(isDataUrl(value), true, value);
    for (const value of ["https://example.com/data:,a", " data:,a", "data", ""])
      assert.equal(isDataUrl(value), false, value);
    assert.deepEqual(readDataUrl("DATA:,a", "fal").bytes, Buffer.from("a"));
  });

  it("keep every byte of a one-byte payload and of multi-byte, combining and right-to-left text", () => {
    assert.deepEqual(readDataUrl("data:,a", "fal").bytes, Buffer.from("a"));
    const text = "€ שלום e\u0301";
    assert.deepEqual(
      readDataUrl(
        `data:text/plain;charset=utf-8,${encodeURIComponent(text)}`,
        "fal",
      ),
      { bytes: Buffer.from(text), mimeType: "text/plain" },
    );
  });

  it("refuse a base64 payload with any byte outside the alphabet, never dropping it, and skip whitespace", () => {
    for (const payload of ["!!!!", "A!AA", "AA-_", "A", "AA=", "AA==="])
      assert.throws(
        () => readDataUrl(`data:image/png;base64,${payload}`, "replicate"),
        { message: "replicate: malformed base64 in data URL" },
        payload,
      );
    for (const payload of ["AA", "A A=%0A=", "AAA", "AAA="])
      assert.equal(
        readDataUrl(`data:image/png;base64,${payload}`, "replicate").bytes
          .byteLength,
        payload.startsWith("AAA") ? 2 : 1,
        payload,
      );
  });
});

describe("readLocalImage", () => {
  const options = {
    subject: "example: photo",
    maxBytes: 1024 * 1024,
    types: ["image/png", "image/jpeg"],
  };

  it("reads an image with what its bytes say it is", async () => {
    const file = join(dir, "photo.jpg");
    writeFileSync(file, png(640, 480));
    const image = await readLocalImage(file, options);
    assert.deepEqual(
      { ...image, bytes: image.bytes.byteLength },
      {
        mimeType: "image/png",
        width: 640,
        height: 480,
        bytes: 33,
        fileName: "photo.jpg",
      },
    );
  });

  it("refuses a file that is none of the types, whatever its name, and one too large", async () => {
    const text = join(dir, "notes.png");
    writeFileSync(text, "not an image");
    await assert.rejects(() => readLocalImage(text, options), {
      message: "example: photo is not a PNG or JPEG image.",
    });
    const svg = join(dir, "logo.svg");
    writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    await assert.rejects(
      () =>
        readLocalImage(svg, {
          ...options,
          types: ["image/png", "image/jpeg", "image/webp"],
        }),
      { message: "example: photo is not a PNG, JPEG or WebP image." },
    );
    const big = join(dir, "big.png");
    writeFileSync(big, Buffer.concat([png(10, 10), Buffer.alloc(40)]));
    await assert.rejects(
      () => readLocalImage(big, { ...options, maxBytes: 64 }),
      { message: /^example: photo is larger than / },
    );
  });
});
