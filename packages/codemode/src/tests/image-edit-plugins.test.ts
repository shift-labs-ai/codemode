import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, describe, it } from "node:test";
import googleImage from "../../../codemode-plugins/googleImage/src/index.js";
import openai from "../../../codemode-plugins/openai/src/index.js";
import recraft from "../../../codemode-plugins/recraft/src/index.js";
import replicate from "../../../codemode-plugins/replicate/src/index.js";
import together from "../../../codemode-plugins/together/src/index.js";
import xai from "../../../codemode-plugins/xai/src/index.js";
import { type CodemodePluginAPI, createPluginAPI } from "../plugin/api.js";
import type { ActionContext, PluginDef } from "../plugin/types.js";
import { getAction, stubFetch } from "./helpers/plugin.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

// A real 1x1 transparent PNG, which readImageInput reads as one from its bytes.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const dir = mkdtempSync(join(tmpdir(), "image-edit-test-"));
const sourcePath = join(dir, "source.png");
writeFileSync(sourcePath, PNG_1X1);
after(() => rmSync(dir, { recursive: true, force: true }));

function makePlugin(
  name: string,
  fn: (api: CodemodePluginAPI) => void,
): PluginDef {
  const { api, resolve } = createPluginAPI(name);
  fn(api);
  return resolve();
}

function ctx(config: Record<string, unknown>): ActionContext {
  return {
    connection: { name: "test", plugin: "test", config },
    log: { info() {}, warn() {}, error() {} },
    async updateConnection() {},
  };
}

const B64_RESULT = PNG_1X1.toString("base64");

/** An edit upload travels as buffered multipart bytes; parse them back. */
async function multipartForm(init?: RequestInit): Promise<FormData> {
  const contentType = new Headers(init?.headers).get("content-type") ?? "";
  assert.ok(
    contentType.startsWith("multipart/form-data"),
    `expected a multipart body, got ${contentType}`,
  );
  return new Response(init?.body as BodyInit, {
    headers: { "content-type": contentType },
  }).formData();
}

describe("image.edit is registered on every image plugin", () => {
  const plugins: Array<[string, (api: CodemodePluginAPI) => void]> = [
    ["openai", openai],
    ["googleImage", googleImage],
    ["xai", xai],
    ["recraft", recraft],
    ["together", together],
    ["replicate", replicate],
  ];
  for (const [name, fn] of plugins) {
    it(`${name} registers image.edit alongside image.create`, () => {
      const plugin = makePlugin(name, fn);
      assert.ok(plugin.actions.some((a) => a.name === "image.create"));
      assert.ok(plugin.actions.some((a) => a.name === "image.edit"));
    });
  }
});

describe("default models", () => {
  // Each plugin answers in its own shape; one reply carries them all.
  const reply = {
    data: [{ b64_json: B64_RESULT }],
    candidates: [
      { content: { parts: [{ inlineData: { data: B64_RESULT } }] } },
    ],
  };
  const cases: Array<
    [string, (api: CodemodePluginAPI) => void, string, string, string]
  > = [
    ["xai", xai, "image.create", "grok-imagine-image-2.0", "body"],
    ["xai", xai, "image.edit", "grok-imagine-image-2.0", "body"],
    ["recraft", recraft, "image.create", "recraftv4_1", "body"],
    ["recraft", recraft, "image.edit", "recraftv4_1", "form"],
    [
      "googleImage",
      googleImage,
      "image.create",
      "gemini-nano-banana-2.1",
      "url",
    ],
    ["googleImage", googleImage, "image.edit", "gemini-nano-banana-2.1", "url"],
  ];
  for (const [name, fn, actionName, model, where] of cases) {
    it(`${name} ${actionName} asks for ${model} and reports it`, async () => {
      let sent = "";
      stubFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (where === "url") sent = String(input);
        else if (where === "form")
          sent = String((await multipartForm(init)).get("model"));
        else sent = JSON.parse(String(init?.body)).model;
        return Response.json(reply);
      });

      const result = (await getAction(makePlugin(name, fn), actionName).execute(
        {
          prompt: "a fox",
          saveDir: dir,
          ...(actionName === "image.edit" ? { imagePath: sourcePath } : {}),
        },
        ctx({ apiKey: "test" }),
      )) as { model: string };

      assert.equal(result.model, model);
      if (where === "url")
        assert.ok(sent.includes(`/models/${model}:generateContent`), sent);
      else assert.equal(sent, model);
    });
  }
});

describe("openai image.edit", () => {
  it("POSTs multipart form to /v1/images/edits with image file and prompt", async () => {
    const action = getAction(makePlugin("openai", openai), "image.edit");
    let seen: { url: string; init?: RequestInit } = { url: "" };
    stubFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      seen = { url: String(input), init };
      return new Response(
        JSON.stringify({ data: [{ b64_json: B64_RESULT }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });

    const result = (await action.execute(
      { prompt: "make the sky red", imagePath: sourcePath, saveDir: dir },
      ctx({ apiKey: "sk-test" }),
    )) as { images: Array<{ path: string }> };

    assert.equal(seen.url, "https://api.openai.com/v1/images/edits");
    const form = await multipartForm(seen.init);
    assert.equal(form.get("prompt"), "make the sky red");
    assert.equal(form.get("model"), "gpt-image-2.6-flare");
    const file = form.get("image[]");
    assert.ok(file instanceof Blob, "image[] should be a file part");
    assert.equal(result.images.length, 1);
  });

  it("prefers the per-call model, then the connection default", async () => {
    const action = getAction(makePlugin("openai", openai), "image.edit");
    const seen: RequestInit[] = [];
    stubFetch(async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(init ?? {});
      return new Response(
        JSON.stringify({ data: [{ b64_json: B64_RESULT }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });

    const base = { prompt: "x", imagePath: sourcePath, saveDir: dir };
    await action.execute(
      { ...base, model: "gpt-image-2.5-sunburst" },
      ctx({ apiKey: "sk-test", defaultModel: "gpt-image-2" }),
    );
    await action.execute(
      base,
      ctx({ apiKey: "sk-test", defaultModel: "gpt-image-2" }),
    );

    const models: string[] = [];
    for (const init of seen)
      models.push(String((await multipartForm(init)).get("model")));
    assert.deepEqual(models, ["gpt-image-2.5-sunburst", "gpt-image-2"]);
  });

  it("forwards the gpt-image-2.5 quality tiers and a custom size untouched", async () => {
    const action = getAction(makePlugin("openai", openai), "image.edit");
    let captured: RequestInit | undefined;
    stubFetch(async (_input: RequestInfo | URL, init?: RequestInit) => {
      captured = init;
      return new Response(
        JSON.stringify({ data: [{ b64_json: B64_RESULT }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });

    await action.execute(
      {
        prompt: "sharpen the label",
        imagePath: sourcePath,
        model: "gpt-image-2.5-sunburst",
        quality: "max",
        size: "1536x864",
        saveDir: dir,
      },
      ctx({ apiKey: "sk-test" }),
    );

    const form = await multipartForm(captured);
    assert.equal(form.get("model"), "gpt-image-2.5-sunburst");
    assert.equal(form.get("quality"), "max");
    assert.equal(form.get("size"), "1536x864");
  });

  it("rejects when neither imagePath nor imagePaths is given", async () => {
    const action = getAction(makePlugin("openai", openai), "image.edit");
    await assert.rejects(
      () => action.execute({ prompt: "x" }, ctx({ apiKey: "sk-test" })),
      /imagePath/,
    );
  });
});

describe("openai image.create", () => {
  // Captures the JSON body of each generations call and answers with one image.
  function captureBodies(): Record<string, unknown>[] {
    const bodies: Record<string, unknown>[] = [];
    stubFetch(async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({ data: [{ b64_json: B64_RESULT }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });
    return bodies;
  }

  it("defaults to gpt-image-2.6-flare", async () => {
    const action = getAction(makePlugin("openai", openai), "image.create");
    const bodies = captureBodies();

    const result = (await action.execute(
      { prompt: "a red bicycle", saveDir: dir },
      ctx({ apiKey: "sk-test" }),
    )) as { model: string };

    assert.equal(bodies[0]?.model, "gpt-image-2.6-flare");
    assert.equal(result.model, "gpt-image-2.6-flare");
  });

  it("prefers the per-call model, then the connection default", async () => {
    const action = getAction(makePlugin("openai", openai), "image.create");
    const bodies = captureBodies();

    await action.execute(
      { prompt: "x", model: "gpt-image-2.5-sunburst", saveDir: dir },
      ctx({ apiKey: "sk-test", defaultModel: "gpt-image-2" }),
    );
    await action.execute(
      { prompt: "x", saveDir: dir },
      ctx({ apiKey: "sk-test", defaultModel: "gpt-image-2" }),
    );

    assert.deepEqual(
      bodies.map((b) => b.model),
      ["gpt-image-2.5-sunburst", "gpt-image-2"],
    );
  });

  it("asks every model for a PNG, and sends no input of the retired DALL-E line", async () => {
    const action = getAction(makePlugin("openai", openai), "image.create");
    const bodies = captureBodies();

    for (const model of ["gpt-image-2.6-flare", "gpt-image-2"]) {
      await action.execute(
        { prompt: "x", model, saveDir: dir },
        ctx({ apiKey: "sk-test" }),
      );
    }

    for (const body of bodies) {
      assert.equal(body.output_format, "png");
      assert.equal(body.response_format, undefined);
      assert.equal(body.style, undefined);
    }
  });

  it("forwards the gpt-image-2.5 quality tiers and a custom size untouched", async () => {
    const action = getAction(makePlugin("openai", openai), "image.create");
    const bodies = captureBodies();

    await action.execute(
      {
        prompt: "a wide banner",
        model: "gpt-image-2.5-flare",
        quality: "xhigh",
        size: "1536x864",
        saveDir: dir,
      },
      ctx({ apiKey: "sk-test" }),
    );
    await action.execute(
      { prompt: "pick for me", quality: "auto", size: "auto", saveDir: dir },
      ctx({ apiKey: "sk-test" }),
    );

    assert.equal(bodies[0]?.quality, "xhigh");
    assert.equal(bodies[0]?.size, "1536x864");
    assert.equal(bodies[1]?.quality, "auto");
    assert.equal(bodies[1]?.size, "auto");
  });

  it("documents the current models on the model inputs, and none that are shut down", () => {
    const plugin = makePlugin("openai", openai);
    for (const name of ["image.create", "image.edit"]) {
      const { properties: schema } = getAction(plugin, name).inputSchema as {
        properties: Record<string, { description?: string }>;
      };
      for (const model of [
        "gpt-image-2.6-flare",
        "gpt-image-2.6-sunburst",
        "gpt-image-2.5-flare",
        "gpt-image-2.5-sunburst",
        "| gpt-image-2.",
      ]) {
        assert.ok(
          schema.model?.description?.includes(model),
          `${name}.model should mention ${model}`,
        );
      }
      assert.doesNotMatch(
        JSON.stringify(schema),
        /dall-e|gpt-image-1\b/i,
        `${name} should name no model that is shut down`,
      );
      assert.ok(schema.quality?.description?.includes("xhigh"));
      assert.ok(schema.quality?.description?.includes("max"));
      // Three of the four size rules let 512x512 through; only the total-pixel
      // floor rejects it, so an agent that never reads it fails at the API.
      assert.ok(
        schema.size?.description?.includes("655,360"),
        `${name}.size should state the minimum total pixels`,
      );
    }
  });
});

describe("googleImage image.edit", () => {
  it("sends the image inline next to the instruction", async () => {
    const action = getAction(
      makePlugin("googleImage", googleImage),
      "image.edit",
    );
    let body: {
      contents?: Array<{ parts?: Array<Record<string, unknown>> }>;
    } = {};
    stubFetch(async (_input: RequestInfo | URL, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { inlineData: { data: B64_RESULT, mimeType: "image/png" } },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const result = (await action.execute(
      { prompt: "replace the label", imagePath: sourcePath, saveDir: dir },
      ctx({ apiKey: "g-test" }),
    )) as { images: Array<{ path: string }> };

    const parts = body.contents?.[0]?.parts ?? [];
    assert.equal(parts[0]?.text, "replace the label");
    const inline = parts[1]?.inlineData as { data?: string; mimeType?: string };
    assert.equal(inline?.data, PNG_1X1.toString("base64"));
    assert.equal(inline?.mimeType, "image/png");
    assert.equal(result.images.length, 1);
  });

  it("throws when the model returns no image", async () => {
    const action = getAction(
      makePlugin("googleImage", googleImage),
      "image.edit",
    );
    stubFetch(
      async () =>
        new Response(JSON.stringify({ candidates: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    await assert.rejects(
      () =>
        action.execute(
          { prompt: "x", imagePath: sourcePath },
          ctx({ apiKey: "g-test" }),
        ),
      /no edited image/,
    );
  });
});

describe("xai image.edit", () => {
  it("POSTs JSON (not multipart) to /v1/images/edits with a data-URI image", async () => {
    const action = getAction(makePlugin("xai", xai), "image.edit");
    let seen: {
      url: string;
      contentType?: string;
      body?: Record<string, unknown>;
    } = {
      url: "",
    };
    stubFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      // The broker's transport sends a Headers instance and a buffered body.
      seen = {
        url: String(input),
        contentType:
          new Headers(init?.headers).get("content-type") ?? undefined,
        body: JSON.parse(String(init?.body)),
      };
      return new Response(
        JSON.stringify({ data: [{ b64_json: B64_RESULT }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });

    await action.execute(
      { prompt: "make it night", imagePath: sourcePath, saveDir: dir },
      ctx({ apiKey: "x-test" }),
    );

    assert.equal(seen.url, "https://api.x.ai/v1/images/edits");
    assert.equal(seen.contentType, "application/json");
    assert.equal(seen.body?.model, "grok-imagine-image-2.0");
    const image = seen.body?.image as { url?: string };
    assert.ok(image?.url?.startsWith("data:image/png;base64,"));
  });
});

describe("recraft image.edit", () => {
  it("POSTs a multipart form to /v1/images/imageToImage with strength", async () => {
    const action = getAction(makePlugin("recraft", recraft), "image.edit");
    let seen: { url: string; init?: RequestInit } = { url: "" };
    stubFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      seen = { url: String(input), init };
      return new Response(
        JSON.stringify({ data: [{ b64_json: B64_RESULT }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });

    await action.execute(
      { prompt: "winter", imagePath: sourcePath, strength: 0.4, saveDir: dir },
      ctx({ apiKey: "r-test" }),
    );

    assert.equal(
      seen.url,
      "https://external.api.recraft.ai/v1/images/imageToImage",
    );
    const form = await multipartForm(seen.init);
    assert.equal(form.get("prompt"), "winter");
    assert.equal(form.get("strength"), "0.4");
    assert.ok(form.get("image") instanceof Blob, "image should be a file part");
  });
});

describe("recraft image.edit source types", () => {
  it("takes an SVG, which the other plugins refuse", async () => {
    const svgPath = join(dir, "logo.svg");
    writeFileSync(svgPath, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    let sent: FormData | undefined;
    stubFetch(async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent = await multipartForm(init);
      return Response.json({ data: [{ b64_json: B64_RESULT }] });
    });

    await getAction(makePlugin("recraft", recraft), "image.edit").execute(
      { prompt: "thicker lines", imagePath: svgPath, saveDir: dir },
      ctx({ apiKey: "r-test" }),
    );
    assert.equal((sent?.get("image") as Blob).type, "image/svg+xml");

    await assert.rejects(
      () =>
        getAction(makePlugin("xai", xai), "image.edit").execute(
          { prompt: "thicker lines", imagePath: svgPath, saveDir: dir },
          ctx({ apiKey: "x-test" }),
        ),
      { message: "xai: imagePath is not a PNG, JPEG, WebP or GIF image." },
    );
  });
});

describe("together image.create", () => {
  it("asks its current address for the default model, with steps only when a call sets them", async () => {
    const action = getAction(makePlugin("together", together), "image.create");
    const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
    stubFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return Response.json({ data: [{ b64_json: B64_RESULT }] });
    });

    await action.execute(
      { prompt: "a fox", saveDir: dir },
      ctx({ apiKey: "t-test" }),
    );
    await action.execute(
      { prompt: "a fox", steps: 12, saveDir: dir },
      ctx({ apiKey: "t-test" }),
    );

    assert.equal(sent[0].url, "https://api.together.ai/v1/images/generations");
    assert.equal(sent[0].body.model, "black-forest-labs/FLUX.2-dev");
    assert.ok(!("steps" in sent[0].body));
    assert.equal(sent[1].body.steps, 12);
  });
});

describe("together image.edit", () => {
  it("sends image_url data URI to the generations endpoint with a Kontext default", async () => {
    const action = getAction(makePlugin("together", together), "image.edit");
    let body: Record<string, unknown> = {};
    stubFetch(async (_input: RequestInfo | URL, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({ data: [{ b64_json: B64_RESULT }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });

    await action.execute(
      { prompt: "anime style", imagePath: sourcePath, saveDir: dir },
      ctx({ apiKey: "t-test" }),
    );

    assert.equal(body.model, "black-forest-labs/FLUX.1-kontext-pro");
    assert.ok(String(body.image_url).startsWith("data:image/png;base64,"));
    assert.ok(!("steps" in body));
  });
});

describe("replicate image.edit", () => {
  it("creates a prediction with input_image data URI and downloads the output", async () => {
    const action = getAction(makePlugin("replicate", replicate), "image.edit");
    let predictionBody: { input?: Record<string, unknown> } = {};
    stubFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("api.replicate.com")) {
        predictionBody = JSON.parse(String(init?.body));
        assert.ok(
          url.endsWith(
            "/models/black-forest-labs/flux-kontext-pro/predictions",
          ),
          `unexpected prediction URL: ${url}`,
        );
        return new Response(
          JSON.stringify({
            status: "succeeded",
            output: "https://cdn.replicate.test/out.png",
            urls: { get: "https://api.replicate.com/v1/predictions/p1" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      // Output download.
      return new Response(PNG_1X1, {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    });

    const result = (await action.execute(
      { prompt: "remove the cat", imagePath: sourcePath, saveDir: dir },
      ctx({ apiToken: "rep-test" }),
    )) as { images: Array<{ path: string }> };

    assert.equal(predictionBody.input?.prompt, "remove the cat");
    assert.ok(
      String(predictionBody.input?.input_image).startsWith(
        "data:image/png;base64,",
      ),
    );
    assert.equal(result.images.length, 1);
  });

  it("writes an output answered inline as a data: URL, its scheme in any case, from the URL itself, fetching nothing for it", async () => {
    const action = getAction(makePlugin("replicate", replicate), "image.edit");
    const fetched: string[] = [];
    stubFetch(async (input: RequestInfo | URL) => {
      fetched.push(String(input));
      return Response.json({
        status: "succeeded",
        output: `DATA:image/png;base64,${B64_RESULT}`,
        urls: { get: "https://api.replicate.com/v1/predictions/p1" },
      });
    });

    const result = (await action.execute(
      { prompt: "remove the cat", imagePath: sourcePath, saveDir: dir },
      ctx({ apiToken: "rep-test" }),
    )) as { images: Array<{ path: string; mimeType: string }> };

    assert.deepEqual(readFileSync(result.images[0].path), PNG_1X1);
    assert.equal(result.images[0].mimeType, "image/png");
    assert.equal(fetched.length, 1);
  });

  it("names inline output it cannot read as inline media, never by its URL, and keeps the outputs it can", async () => {
    const action = getAction(makePlugin("replicate", replicate), "image.edit");
    const answer = (output: string[]) =>
      stubFetch(async () =>
        Response.json({
          status: "succeeded",
          output,
          urls: { get: "https://api.replicate.com/v1/predictions/p1" },
        }),
      );
    const input = { prompt: "p", imagePath: sourcePath, saveDir: dir };
    answer([`data:image/png;base64,${B64_RESULT}`, "data:image/png;base64,"]);
    const partly = (await action.execute(
      input,
      ctx({ apiToken: "rep-test" }),
    )) as { images: unknown[]; failures: unknown[] };
    assert.equal(partly.images.length, 1);
    assert.deepEqual(partly.failures, [
      { url: "inline media", reason: "replicate: empty inline media" },
    ]);
    const secret = `data:text/plain;base64${"A".repeat(40)}`;
    answer([secret]);
    await assert.rejects(
      () => action.execute(input, ctx({ apiToken: "rep-test" })),
      (error: Error) =>
        error.message.includes("inline media: replicate: malformed data URL") &&
        !error.message.includes(secret),
    );
  });

  it("sends array-valued image input when the key ends in _input", async () => {
    const action = getAction(makePlugin("replicate", replicate), "image.edit");
    let predictionBody: { input?: Record<string, unknown> } = {};
    stubFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("api.replicate.com")) {
        predictionBody = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            status: "succeeded",
            output: "https://cdn.replicate.test/out.png",
            urls: { get: "https://api.replicate.com/v1/predictions/p1" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(PNG_1X1, {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    });

    await action.execute(
      {
        prompt: "combine",
        imagePath: sourcePath,
        model: "google/nano-banana",
        imageInputKey: "image_input",
        saveDir: dir,
      },
      ctx({ apiToken: "rep-test" }),
    );

    const arr = predictionBody.input?.image_input;
    assert.ok(Array.isArray(arr), "image_input should be an array");
    assert.ok(String(arr[0]).startsWith("data:image/png;base64,"));
  });
});
