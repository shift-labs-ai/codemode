import { type CodemodePluginAPI, networkFetch } from "@shiftlabs/codemode";
import * as t from "typebox";

export default function openThesaurus(rl: CodemodePluginAPI) {
  rl.setName("openThesaurus");
  rl.setVersion("0.1.0");

  rl.setConnectionSchema({});

  rl.registerAction("synonyms.get", {
    access: "read",
    description:
      "Get synonyms for a German word (OpenThesaurus API, no auth required)",
    inputSchema: t.Object(
      {
        text: t.String({ description: "German word to look up" }),
        baseform: t.Optional(t.Boolean({ description: "Return base form of search term" })),
        similar: t.Optional(t.Boolean({ description: "Return similarly written words" })),
        startswith: t.Optional(t.Boolean({ description: "Only match words starting with term" })),
        substring: t.Optional(t.Boolean({ description: "Match partial words" })),
        subsynsets: t.Optional(t.Boolean({ description: "Include sub-terms" })),
        supersynsets: t.Optional(t.Boolean({ description: "Include generic terms" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = (input ?? {}) as Record<string, unknown>;
      const url = new URL("https://www.openthesaurus.de/synonyme/search");
      url.searchParams.set("q", p.text as string);
      url.searchParams.set("format", "application/json");
      for (const key of [
        "baseform",
        "similar",
        "startswith",
        "substring",
        "subsynsets",
        "supersynsets",
      ]) {
        if (p[key]) url.searchParams.set(key, "true");
      }
      const res = await networkFetch(ctx)(url.toString(), {
        headers: { "User-Agent": "codemode" },
      });
      if (!res.ok)
        throw new Error(
          `OpenThesaurus error ${res.status}: ${await res.text()}`,
        );
      const data = (await res.json()) as Record<string, unknown>;
      return data.synsets;
    },
  });
}
