import { generateKeyPairSync } from "node:crypto";
import googleMeet from "../../../../codemode-plugins/googleMeet/src/index.js";
import type { CredentialFixture } from "./fixture.js";

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

export default {
  plugin: googleMeet,
  name: "googleMeet",
  // Meet takes user authorization only, so a service account signs with
  // domain-wide delegation, acting as the user its subject names.
  config: {
    authMethod: "serviceAccount",
    serviceAccountEmail: "meet@project.iam.gserviceaccount.com",
    serviceAccountPrivateKey: privateKey,
    serviceAccountSubject: "dana@example.com",
    // A fresh token in the flat CLI fields, so the local run signs
    // without a token request first.
    accessToken: "meet_access",
    accessTokenExpiresAt: 4102444800000,
  },
  secrets: ["serviceAccountPrivateKey", "accessToken"],
  action: "conferenceRecord.list",
  input: {},
  response: { conferenceRecords: [] },
  target: "meet",
  wire: {
    url: "https://meet.googleapis.com/v2/conferenceRecords",
    header: ["authorization", "Bearer meet_access"],
  },
} satisfies CredentialFixture;
