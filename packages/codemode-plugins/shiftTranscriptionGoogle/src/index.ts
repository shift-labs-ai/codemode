import type { CodemodePluginAPI } from "@shiftlabs/codemode";
import * as t from "typebox";
import { shiftClient } from "../../_shared/shiftCredentials.js";
import { AWAIT_DEADLINE_MS } from "../../shiftTranscription/src/shared.js";
import { registerTranscriptionActions } from "../../shiftTranscription/src/transcription.js";

const { credential, request } = shiftClient("shiftTranscriptionGoogle", {
  timeoutMs: AWAIT_DEADLINE_MS,
});

/**
 * Shift Transcription on Google Cloud — the same actions as
 * shiftTranscription, with every upload asking Shift Cloud to run it on
 * Google. Shift Cloud honors that only for organizations it allows
 * (transcription_cloud_routing.requestable_organizations) and refuses it
 * for any other, so installing this anywhere else fails loudly instead of
 * moving work. Same API key and credential as shiftTranscription.
 */
export default function shiftTranscriptionGoogle(rl: CodemodePluginAPI) {
  rl.setName("shiftTranscriptionGoogle");
  rl.setVersion("0.1.0");
  rl.setCredential(credential);
  rl.setConnectionSchema(
    t.Object({
      apiKey: t.String({
        description: "Shift Labs API key",
        env: "SHIFT_LABS_API_KEY",
      }),
    }),
  );

  registerTranscriptionActions(rl, { request, cloud: "gcp" });
}
