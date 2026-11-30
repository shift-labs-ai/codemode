import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { netscalerAdcCredential } from "./credentials.js";
import * as t from "typebox";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  resource: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, netscalerAdcCredential, "netscalerAdc", {
    target: "api",
    path: resource,
    method,
    headers: { "X-NITRO-USER": String(ctx.connection.config.username) },
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function netscalerAdc(rl: CodemodePluginAPI) {
  rl.setName("netscalerAdc");
  rl.setVersion("0.1.0");
  rl.setCredential(netscalerAdcCredential);

  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Netscaler ADC base URL (e.g. https://adc.example.com)",
      env: "NETSCALER_URL",
    },
    username: {
      type: "string",
      required: true,
      description: "Nitro API username",
      env: "NETSCALER_USERNAME",
    },
    password: {
      type: "string",
      required: true,
      description: "Nitro API password",
      env: "NETSCALER_PASSWORD",
    },
  });

  rl.registerAction("certificate.create", {
    access: "write",
    description: "Create an SSL certificate on the appliance",
    inputSchema: t.Object(
      {
        certificateFileName: t.String({ description: "Name (and optional path) for the generated certificate file. Default path: /nsconfig/ssl/" }),
        certificateFormat: t.String({ description: "PEM or DER" }),
        certificateType: t.String({ description: "ROOT_CERT, INTM_CERT, SRVR_CERT, or CLNT_CERT" }),
        certificateRequestFileName: t.String({ description: "Name/path for the CSR file" }),
        privateKeyFileName: t.Optional(t.String({ description: "Private key file name (required for ROOT_CERT)" })),
        caCertificateFileName: t.Optional(t.String({ description: "CA certificate file (required for non-ROOT_CERT)" })),
        caCertificateFileFormat: t.Optional(t.String({ description: "PEM or DER (for CA cert)" })),
        caPrivateKeyFileName: t.Optional(t.String({ description: "CA private key file" })),
        caPrivateKeyFileFormat: t.Optional(t.String({ description: "PEM or DER (for CA key)" })),
        caSerialFileNumber: t.Optional(t.String({ description: "CA serial number file" })),
        pempassphrase: t.Optional(t.String({ description: "PEM passphrase for encrypted key" })),
        subjectaltname: t.Optional(t.String({ description: "Subject Alternative Name (SAN)" })),
        days: t.Optional(t.String({ description: "Validity period in days" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        reqfile: p.certificateRequestFileName,
        certfile: p.certificateFileName,
        certform: p.certificateFormat,
        certType: p.certificateType,
      };
      if (p.certificateType === "ROOT_CERT") {
        if (p.privateKeyFileName) body.keyfile = p.privateKeyFileName;
      } else {
        if (p.caCertificateFileName) body.cacert = p.caCertificateFileName;
        if (p.caCertificateFileFormat)
          body.cacertform = p.caCertificateFileFormat;
        if (p.caPrivateKeyFileName) body.cakey = p.caPrivateKeyFileName;
        if (p.caPrivateKeyFileFormat) body.cakeyform = p.caPrivateKeyFileFormat;
        if (p.caSerialFileNumber) body.caserial = p.caSerialFileNumber;
      }
      if (p.pempassphrase) body.pempassphrase = p.pempassphrase;
      if (p.subjectaltname) body.subjectaltname = p.subjectaltname;
      if (p.days) body.days = p.days;
      await apiRequest(ctx, "POST", "config/sslcert?action=create", {
        sslcert: body,
      });
      return { success: true };
    },
  });

  rl.registerAction("certificate.install", {
    access: "write",
    description: "Install an SSL certificate-key pair on the appliance",
    inputSchema: t.Object(
      {
        certificateKeyPairName: t.String({ description: "Name for the certificate-key pair" }),
        certificateFileName: t.String({ description: "X509 certificate file name/path" }),
        privateKeyFileName: t.String({ description: "Private key file name/path" }),
        certificateFormat: t.String({ description: "PEM or DER" }),
        password: t.Optional(t.String({ description: "PEM passphrase (required for PEM format)" })),
        certificateBundle: t.Optional(t.Boolean({ description: "Parse certificate chain as single file (PEM only)" })),
        notifyExpiration: t.Optional(t.Boolean({ description: "Alert when certificate is about to expire" })),
        notificationPeriod: t.Optional(t.Number({ description: "Days before expiry to alert (10-100, default 10)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        certkey: p.certificateKeyPairName,
        cert: p.certificateFileName,
        key: p.privateKeyFileName,
        inform: p.certificateFormat,
      };
      if (p.certificateFormat === "PEM") {
        if (p.password) body.passplain = p.password;
        body.bundle = p.certificateBundle ? "YES" : "NO";
      }
      if (p.notifyExpiration) {
        body.expirymonitor = "ENABLED";
        body.notificationperiod = p.notificationPeriod ?? 10;
      }
      await apiRequest(ctx, "POST", "config/sslcertkey", {
        sslcertkey: body,
      });
      return { success: true };
    },
  });

  rl.registerAction("file.delete", {
    access: "write",
    description: "Delete a file from the Netscaler ADC appliance",
    inputSchema: t.Object(
      {
        fileName: t.String({ description: "File name (without path)" }),
        fileLocation: t.Optional(t.String({ description: "File location (default /nsconfig/ssl/)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { fileName, fileLocation } = input as Record<string, unknown>;
      // Both are values inside the args query parameter, not path segments.
      const name = encodeURIComponent(String(fileName));
      const loc = encodeURIComponent(String(fileLocation ?? "/nsconfig/ssl/"));
      await apiRequest(
        ctx,
        "DELETE",
        `config/systemfile?args=filename:${name},filelocation:${loc}`,
      );
      return { success: true };
    },
  });
}
