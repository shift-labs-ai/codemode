/**
 * hackernews reads Hacker News's public APIs through the call's network:
 * each story list, an item, a search, and a failure reported by status
 * alone.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import hackernews from "../../../codemode-plugins/hackernews/src/index.js";
import type { Network } from "../network/network.js";
import { createPluginAPI } from "../plugin/api.js";
import type { ActionContext } from "../plugin/types.js";
import { getAction } from "./helpers/plugin.js";

function plugin() {
  const { api, resolve } = createPluginAPI("hackernews");
  hackernews(api);
  return resolve();
}

/** A call whose network answers each URL by `answer`, and the URLs it was asked for. */
function through(answer: (url: string) => Response) {
  const asked: string[] = [];
  const network: Network = {
    fetch: (async (input: RequestInfo | URL) => {
      const url = String(input);
      asked.push(url);
      return answer(url);
    }) as typeof fetch,
    dial: async () => {
      throw new Error("not dialed");
    },
  };
  const ctx: ActionContext = {
    connection: { name: "hn", plugin: "hackernews", config: {} },
    log: { info() {}, warn() {}, error() {} },
    async updateConnection() {},
    network,
  };
  return { ctx, asked };
}

const FIREBASE = "https://hacker-news.firebaseio.com/v0";

describe("hackernews", () => {
  it("reads each story list's first items through the call's network", async () => {
    for (const [action, list] of [
      ["all.top", "topstories"],
      ["all.new", "newstories"],
      ["all.best", "beststories"],
    ]) {
      const { ctx, asked } = through((url) =>
        url.endsWith(`/${list}.json`)
          ? Response.json([1, 2, 3])
          : Response.json({ id: Number(url.match(/item\/(\d+)/)?.[1]) }),
      );
      const items = await getAction(plugin(), action).execute(
        { limit: 2 },
        ctx,
      );
      assert.deepEqual(items, [{ id: 1 }, { id: 2 }], action);
      assert.deepEqual(asked, [
        `${FIREBASE}/${list}.json`,
        `${FIREBASE}/item/1.json`,
        `${FIREBASE}/item/2.json`,
      ]);
    }
  });

  it("searches through Algolia and answers the hits", async () => {
    const { ctx, asked } = through(() => Response.json({ hits: [{ id: 7 }] }));
    const hits = await getAction(plugin(), "article.search").execute(
      { query: "tailnet", tags: "story", limit: 5 },
      ctx,
    );
    assert.deepEqual(hits, [{ id: 7 }]);
    assert.equal(
      asked[0],
      "https://hn.algolia.com/api/v1/search?query=tailnet&tags=story&hitsPerPage=5",
    );
  });

  it("reports a failure by status, never by what the API answered", async () => {
    const { ctx } = through(
      () => new Response("upstream said something long", { status: 503 }),
    );
    await assert.rejects(
      getAction(plugin(), "article.get").execute({ articleId: "1" }, ctx),
      (error: Error & { status?: number }) =>
        error.message === "hackernews: request failed (HTTP 503)" &&
        error.status === 503,
    );
  });
});
