import shiftTranscriptionGoogle from "../../../../codemode-plugins/shiftTranscriptionGoogle/src/index.js";
import type { CredentialFixture } from "./fixture.js";

export default {
  plugin: shiftTranscriptionGoogle,
  name: "shiftTranscriptionGoogle",
  config: { apiKey: "shift_key" },
  secrets: ["apiKey"],
  action: "transcription.job.list",
  input: {},
  response: { jobs: [] },
  target: "api",
  wire: {
    url: "https://cloud.shift-labs.ai/v1/services/transcription/jobs",
    header: ["authorization", "Bearer shift_key"],
  },
} satisfies CredentialFixture;
