const messages = {
  invalid_definition: "Invalid authentication definition",
  invalid_credentials: "Missing or invalid authentication credentials",
  request_not_allowed: "Authenticated request is outside the approved policy",
  transport_failed:
    "Authenticated request failed; remote outcome may be unknown",
  response_too_large: "Authenticated response exceeds the configured limit",
  credential_store_failed:
    "Credential storage failed; provider outcome may be unknown",
  binding_changed: "Credential binding identity changed",
  unsupported_operation: "Authentication operation is not supported",
  invalid_response: "Invalid provider response",
  request_failed: "Token request failed; provider outcome may be unknown",
  provider_rejected: "Provider rejected the token request",
  reconnect_required: "Credential is no longer valid; reconnect the account",
  insecure_transport:
    "Plain http is sent only to this machine or through a network that encrypts the connection to that host, such as Tailscale; use https",
} as const;

export type AuthErrorCode = keyof typeof messages;

/** Safe to serialize. No raw response, endpoint URL, credential, or nested cause. */
export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly status?: number;

  constructor(code: AuthErrorCode, status?: number) {
    super(messages[code]);
    this.name = "AuthError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Whether a request failed before anything was sent: the transport
 * refused plain http (`insecure_transport`), or the call's network refused
 * the host (`NetworkRefused`, known by its name, so a driver built against
 * another copy of codemode is recognized too). Every path that turns a
 * failed send into an unknown outcome lets these through as they are.
 */
export function refusedBeforeSending(error: unknown): boolean {
  return (
    (error instanceof AuthError && error.code === "insecure_transport") ||
    (error instanceof Error && error.name === "NetworkRefused")
  );
}
