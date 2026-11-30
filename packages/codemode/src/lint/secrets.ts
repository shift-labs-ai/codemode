/**
 * Secrets written into a package's files, found by the forms their issuers
 * publish: tolkien's catalog (`@shiftlabs/tolkien`) holds each form with
 * its source, and its lexer cuts a token exactly where a value starts and
 * ends, so `--tw-mask-linear-…` is never read as a key that starts `sk-`.
 * Every text file is read, data files included: a saved session is as much
 * a leak as a key in code.
 */

/** The catalog's kinds that are secrets, and how a finding names each. */
const KINDS: Record<string, string> = {
  AWS_ACCESS_KEY_ID: "an AWS access key ID",
  GITHUB_TOKEN: "a GitHub token",
  SLACK_TOKEN: "a Slack token",
  STRIPE_KEY: "a Stripe key",
  GOOGLE_API_KEY: "a Google API key",
  NPM_TOKEN: "an npm token",
  JWT: "a JSON Web Token",
  PEM_HEADER: "a private key",
};

/** What follows a PEM header when the key itself is written there. */
const PEM_BODY = /^(?:\s|\\n|\\r)*[A-Za-z0-9+/=]{64,}/;

export interface SecretHit {
  /** What it is, for the message: "a GitHub token". */
  what: string;
  line: number;
}

let lexer:
  | {
      tokens(text: string): {
        ofKind(
          ...kinds: string[]
        ): Array<{ kind: string; start: number; end: number }>;
      };
    }
  | undefined;

/** The secrets in one file's text, by line. The value itself is never returned. */
export async function secretsIn(text: string): Promise<SecretHit[]> {
  if (!lexer) {
    const { Lexer, catalog } = await import("@shiftlabs/tolkien");
    lexer = new Lexer(catalog.of(...Object.keys(KINDS)));
  }
  const hits: SecretHit[] = [];
  for (const token of lexer.tokens(text).ofKind(...Object.keys(KINDS))) {
    // A header alone is code building a PEM around a key it holds elsewhere.
    if (
      token.kind === "PEM_HEADER" &&
      !PEM_BODY.test(text.slice(token.end, token.end + 200))
    )
      continue;
    hits.push({
      what: KINDS[token.kind] ?? token.kind,
      line: lineAt(text, token.start),
    });
  }
  return hits;
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (
    let i = text.indexOf("\n");
    i !== -1 && i < index;
    i = text.indexOf("\n", i + 1)
  )
    line++;
  return line;
}
