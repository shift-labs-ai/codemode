/**
 * Whether a name holds a login: a connection field (`apiKey`,
 * `client_secret`), an environment variable (`ORDERS_API_TOKEN`) or a
 * variable in code. A name is split into its words, whatever its case
 * (`apiKey`, `api_key`, `API-KEY`), and judged by its last words, so a
 * name that only mentions a login (`tokenUrl`, `passwordPolicy`,
 * `publicKey`) is not one.
 */

/** A last word that is a login by itself. */
const LOGIN_WORDS = new Set([
  "token",
  "tokens",
  "secret",
  "secrets",
  "password",
  "passwords",
  "passwd",
  "pwd",
  "pass",
  "passphrase",
  "apikey",
  "apikeys",
  "credential",
  "credentials",
  "cookie",
  "cookies",
  "jwt",
  "pat",
  "privatekey",
  "secretkey",
  "accesskey",
  "signingkey",
]);

/** Two last words that together are a login, where the last alone is not (`key`). */
const LOGIN_PAIRS = new Set([
  "api key",
  "access key",
  "secret key",
  "private key",
  "app key",
  "auth key",
  "subscription key",
  "master key",
  "signing key",
  "encryption key",
  "license key",
  "client secret",
  "app secret",
]);

/** The words of a name, lowercased: `ORDERS_API_TOKEN` → orders, api, token. */
export function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

/** Whether a field, variable or environment name holds a login. */
export function isLoginName(name: string): boolean {
  const parts = words(name);
  const last = parts.at(-1);
  if (!last) return false;
  if (LOGIN_WORDS.has(last)) return true;
  const pair = parts.slice(-2).join(" ");
  return parts.length >= 2 && LOGIN_PAIRS.has(pair);
}
