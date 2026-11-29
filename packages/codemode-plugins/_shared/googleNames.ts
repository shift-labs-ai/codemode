import { AuthError, pathSegment } from "@shiftlabs/codemode";
import * as t from "typebox";

/**
 * A resource Google names by a fixed path of collections and IDs, as its
 * list answers it (`properties/1234/customDimensions/5678`). The template
 * (`["properties", "*", "customDimensions", "*"]`) gives the input its
 * pattern and the request its path, so a name of any other shape reaches
 * neither.
 */
export function resourceName(template: readonly string[], description: string) {
  return {
    schema: t.String({
      pattern: `^${template.map((part) => (part === "*" ? "[^/]+" : part)).join("/")}$`,
      description,
    }),
    /** The name as a request path, each ID one encoded segment. */
    path(name: string): string {
      const segments = name.split("/");
      if (
        segments.length !== template.length ||
        template.some((part, at) => part !== "*" && part !== segments[at])
      )
        throw new AuthError("request_not_allowed");
      return segments.map(pathSegment).join("/");
    },
  };
}
