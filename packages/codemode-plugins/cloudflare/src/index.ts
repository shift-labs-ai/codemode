import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { cloudflareCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, cloudflareCredential, "cloudflare", {
    target: "api",
    path,
    method,
    query: qs,
    ...(body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? { json: body }
      : {}),
  });
}

export default function cloudflare(rl: CodemodePluginAPI) {
  rl.setName("cloudflare");
  rl.setVersion("0.1.0");
  rl.setCredential(cloudflareCredential);

  rl.setConnectionSchema({
    apiToken: {
      type: "string",
      required: true,
      description: "Cloudflare API token",
      env: "CLOUDFLARE_API_TOKEN",
    },
  });

  rl.registerAction("zoneCertificate.get", {
    access: "read",
    description: "Get a zone-level origin certificate",
    inputSchema: t.Object(
      {
        zoneId: t.String({ description: "Zone ID" }),
        certificateId: t.String({ description: "Certificate ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { zoneId, certificateId } = input as {
        zoneId: string;
        certificateId: string;
      };
      const data = (await apiRequest(
        ctx,
        "GET",
        `zones/${pathSegment(zoneId)}/origin_tls_client_auth/${pathSegment(certificateId)}`,
      )) as Record<string, unknown>;
      return data.result;
    },
  });

  rl.registerAction("zoneCertificate.list", {
    access: "read",
    description: "List zone-level origin certificates",
    inputSchema: t.Object(
      {
        zoneId: t.String({ description: "Zone ID" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { zoneId, limit } = input as { zoneId: string; limit?: number };
      const qs: Record<string, unknown> = {};
      if (limit) qs.per_page = limit;
      const data = (await apiRequest(
        ctx,
        "GET",
        `zones/${pathSegment(zoneId)}/origin_tls_client_auth`,
        undefined,
        qs,
      )) as Record<string, unknown>;
      return data.result;
    },
  });

  rl.registerAction("zoneCertificate.upload", {
    access: "write",
    description: "Upload a zone-level origin certificate",
    inputSchema: t.Object(
      {
        zoneId: t.String({ description: "Zone ID" }),
        certificate: t.String({ description: "PEM certificate" }),
        privateKey: t.String({ description: "PEM private key" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { zoneId, certificate, privateKey } = input as Record<
        string,
        string
      >;
      const data = (await apiRequest(
        ctx,
        "POST",
        `zones/${pathSegment(zoneId)}/origin_tls_client_auth`,
        {
          certificate,
          private_key: privateKey,
        },
      )) as Record<string, unknown>;
      return data.result;
    },
  });

  rl.registerAction("zoneCertificate.delete", {
    access: "write",
    description: "Delete a zone-level origin certificate",
    inputSchema: t.Object(
      {
        zoneId: t.String({ description: "Zone ID" }),
        certificateId: t.String({ description: "Certificate ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { zoneId, certificateId } = input as {
        zoneId: string;
        certificateId: string;
      };
      const data = (await apiRequest(
        ctx,
        "DELETE",
        `zones/${pathSegment(zoneId)}/origin_tls_client_auth/${pathSegment(certificateId)}`,
      )) as Record<string, unknown>;
      return data.result;
    },
  });
}
