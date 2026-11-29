import { basename } from "node:path";
import { readLocalFile } from "@shiftlabs/codemode";
import * as t from "typebox";
import { DownloadedFile, standardBase64 } from "./base64.js";
import { STRICT } from "./schemas.js";

const id = t.String({ minLength: 1, pattern: "\\S" });

/** What any attachment may say about itself, whatever its bytes are. */
export const attachmentMetadata = {
  name: t.Optional(
    t.String({ ...id, description: "File name; defaults to the path's name." }),
  ),
  mimeType: t.Optional(
    t.String({ ...id, description: "MIME type, e.g. application/pdf." }),
  ),
  inline: t.Optional(
    t.Boolean({
      description:
        "Embed in the HTML body, referenced as cid:<contentId>, instead of attaching.",
    }),
  ),
  contentId: t.Optional(
    t.String({ ...id, description: "Content-ID for inline images." }),
  ),
};

/**
 * An attachment's bytes, given one way each and named as gmail and
 * googleDrive name them: `contentBase64` (base64, or a
 * googleDrive.file.download result passed straight through),
 * `contentPath` (a file on the codemode host) or `content` (UTF-8 text).
 * `sizeNote` states the plugin's own limit.
 */
export function attachmentSources(sizeNote: string) {
  return [
    t.Object(
      {
        ...attachmentMetadata,
        contentBase64: t.Union([t.String(), DownloadedFile], {
          description: `Base64 bytes (standard or base64url; padding and whitespace normalized), or a googleDrive.file.download result, whose name and mimeType are used when not given here. ${sizeNote}`,
        }),
      },
      STRICT,
    ),
    t.Object(
      {
        ...attachmentMetadata,
        contentPath: t.String({
          ...id,
          description: `A regular file on the codemode host, read at call time. ${sizeNote}`,
        }),
      },
      STRICT,
    ),
    t.Object(
      {
        ...attachmentMetadata,
        content: t.String({
          description: `UTF-8 text content, e.g. a generated CSV. ${sizeNote}`,
        }),
      },
      STRICT,
    ),
  ] as const;
}

type Metadata = t.Static<t.TObject<typeof attachmentMetadata>>;
export type AttachmentInput = Metadata &
  (
    | { contentBase64: string | t.Static<typeof DownloadedFile> }
    | { contentPath: string }
    | { content: string }
  );

/** An attachment's bytes, and the name and type it carries or implies. */
export interface AttachmentFile {
  bytes: Buffer;
  name?: string;
  mimeType?: string;
}

/**
 * Bytes given as base64, or as a googleDrive.file.download result, which
 * also supplies a name and type. `subject` names the input in errors
 * (`gmail: attachment 0`).
 */
export function base64File(
  value: string | t.Static<typeof DownloadedFile>,
  subject: string,
): AttachmentFile {
  const result = typeof value === "string" ? undefined : value;
  const content = standardBase64(
    typeof value === "string" ? value : value.contentBase64,
  );
  if (content === undefined)
    throw new Error(`${subject} contentBase64 is not valid base64`);
  return {
    bytes: Buffer.from(content, "base64"),
    name: result?.name || undefined,
    mimeType: result?.mimeType || undefined,
  };
}

/** Bytes given exactly one way: base64, a file on the codemode host, or text. */
export interface ContentSources {
  contentBase64?: string | t.Static<typeof DownloadedFile>;
  contentPath?: string;
  content?: string;
}

/**
 * The bytes of whichever one source the input gives. A download result
 * passed as contentBase64 supplies a name and type; a local file is named
 * for its path; text is text/plain. No source or several, oversized bytes,
 * invalid base64 and unreadable files are refused here, before any
 * request. `subject` names the input in errors (`slack: file.upload`).
 */
export async function contentFile(
  input: ContentSources,
  limits: { subject: string; maxBytes: number; oversize: string },
): Promise<AttachmentFile> {
  const { subject } = limits;
  const given = (["contentBase64", "contentPath", "content"] as const).filter(
    (key) => input[key] !== undefined,
  );
  if (given.length !== 1)
    throw new Error(
      `${subject} takes exactly one of contentBase64, contentPath or content`,
    );
  let file: AttachmentFile;
  if (input.contentBase64 !== undefined) {
    file = base64File(input.contentBase64, subject);
  } else if (input.contentPath !== undefined) {
    file = {
      bytes: await readLocalFile(input.contentPath, {
        subject: `${subject} contentPath`,
        maxBytes: limits.maxBytes,
        oversize: limits.oversize,
      }),
      name: basename(input.contentPath),
    };
  } else {
    file = {
      bytes: Buffer.from(String(input.content), "utf8"),
      mimeType: "text/plain",
    };
  }
  if (file.bytes.length > limits.maxBytes) throw new Error(limits.oversize);
  return file;
}

/**
 * An attachment input's bytes, with the name and type it gives over those
 * its source implies.
 */
export async function attachmentFile(
  input: AttachmentInput,
  index: number,
  limits: { plugin: string; maxBytes: number; oversize: string },
): Promise<AttachmentFile> {
  const file = await contentFile(input, {
    subject: `${limits.plugin}: attachment ${index}`,
    maxBytes: limits.maxBytes,
    oversize: limits.oversize,
  });
  return {
    bytes: file.bytes,
    name: input.name ?? file.name,
    mimeType: input.mimeType ?? file.mimeType,
  };
}
