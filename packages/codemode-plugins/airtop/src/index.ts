import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  networkFetch,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { airtopCredential } from "./credentials.js";
import * as t from "typebox";
import { dataUrlMedia } from "../../_shared/mediaFile.js";

function apiRequest(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  qs?: Record<string, unknown>,
  target: "api" | "hooks" = "api",
): Promise<unknown> {
  const json =
    body &&
    Object.keys(body).length > 0 &&
    method !== "GET" &&
    method !== "DELETE"
      ? body
      : undefined;
  return credentialJson(ctx, airtopCredential, "airtop", {
    target,
    path,
    method,
    query: qs,
    ...(json !== undefined ? { json } : {}),
  });
}

/** A file a caller names by URL, as base64: read from a data: URL, else downloaded. */
async function fileBase64(ctx: ActionContext, url: string): Promise<string> {
  if (url.startsWith("data:"))
    return dataUrlMedia(url, "airtop").bytes.toString("base64");
  const fileRes = await networkFetch(ctx)(url);
  if (!fileRes.ok)
    throw new Error(`Failed to fetch file from ${url}: ${fileRes.status}`);
  return Buffer.from(await fileRes.arrayBuffer()).toString("base64");
}

async function pollUntil(
  ctx: ActionContext,
  path: string,
  statusField: string,
  targetStatuses: string[],
  timeoutMs: number,
  intervalMs = 1000,
): Promise<Record<string, unknown>> {
  const start = Date.now();
  while (true) {
    const data = (await apiRequest(ctx, "GET", path)) as Record<
      string,
      unknown
    >;
    const nested = data.data as Record<string, unknown> | undefined;
    const status = (nested?.[statusField] ?? data[statusField]) as string;
    if (targetStatuses.includes(status)) return data;
    if (Date.now() - start > timeoutMs)
      throw new Error("Timeout reached waiting for status change");
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

export default function airtop(rl: CodemodePluginAPI) {
  rl.setName("airtop");
  rl.setVersion("0.1.0");
  rl.setCredential(airtopCredential);

  rl.setConnectionSchema({
    apiKey: {
      type: "string",
      required: true,
      description: "Airtop API key",
      env: "AIRTOP_API_KEY",
    },
  });

  // ── Session ─────────────────────────────────────────

  rl.registerAction("session.create", {
    access: "write",
    description: "Create a new browser session and wait until it's running",
    inputSchema: t.Object(
      {
        profileName: t.Optional(t.String({ description: "Browser profile name" })),
        timeoutMinutes: t.Optional(t.Number({ description: "Idle timeout in minutes (default 10)" })),
        proxy: t.Optional(t.Boolean({ description: "Enable Airtop proxy" })),
        proxyCountry: t.Optional(t.String({ description: "Proxy country code (e.g. US)" })),
        record: t.Optional(t.Boolean({ description: "Record the session" })),
        solveCaptcha: t.Optional(t.Boolean({ description: "Auto-solve captchas" })),
        saveProfileOnTermination: t.Optional(t.Boolean({ description: "Save profile when session ends" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        profileName,
        timeoutMinutes = 10,
        proxy,
        proxyCountry,
        record,
        solveCaptcha,
        saveProfileOnTermination,
      } = (input ?? {}) as Record<string, unknown>;

      let proxyConfig: unknown = false;
      if (proxy) {
        proxyConfig = proxyCountry
          ? { country: proxyCountry, sticky: true }
          : true;
      }

      const body: Record<string, unknown> = {
        configuration: {
          profileName: profileName ?? "",
          timeoutMinutes,
          proxy: proxyConfig,
          solveCaptcha: solveCaptcha ?? false,
          record: record ?? false,
        },
      };

      const response = (await apiRequest(
        ctx,
        "POST",
        "sessions",
        body,
      )) as Record<string, unknown>;
      const sessionId = (response.data as Record<string, unknown>)
        ?.id as string;
      if (!sessionId) throw new Error("Failed to create session");

      // Poll until running
      await pollUntil(
        ctx,
        `sessions/${pathSegment(sessionId)}`,
        "status",
        ["running"],
        5 * 60 * 1000,
      );

      if (saveProfileOnTermination && profileName) {
        await apiRequest(
          ctx,
          "PUT",
          `sessions/${pathSegment(sessionId)}/save-profile-on-termination/${pathSegment(profileName)}`,
        );
      }

      return { sessionId, ...response };
    },
  });

  rl.registerAction("session.terminate", {
    access: "write",
    description: "Terminate a browser session",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId } = input as { sessionId: string };
      await apiRequest(ctx, "DELETE", `sessions/${pathSegment(sessionId)}`);
      return { success: true };
    },
  });

  rl.registerAction("session.save", {
    access: "write",
    description: "Save a browser profile on session termination",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        profileName: t.String({ description: "Profile name to save" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, profileName } = input as {
        sessionId: string;
        profileName: string;
      };
      const response = await apiRequest(
        ctx,
        "PUT",
        `sessions/${pathSegment(sessionId)}/save-profile-on-termination/${pathSegment(profileName)}`,
      );
      return {
        sessionId,
        profileName,
        ...(response as Record<string, unknown>),
      };
    },
  });

  rl.registerAction("session.waitForDownload", {
    access: "read",
    description: "Wait for a file download to become available in a session",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        timeoutSeconds: t.Optional(t.Number({ description: "Timeout in seconds (default 30)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, timeoutSeconds = 30 } = input as {
        sessionId: string;
        timeoutSeconds?: number;
      };
      // This relies on SSE which we can't do cleanly in a plugin action.
      // Fall back to polling the files endpoint.
      const start = Date.now();
      while (Date.now() - start < timeoutSeconds * 1000) {
        const data = (await apiRequest(ctx, "GET", "files", undefined, {
          sessionIds: sessionId,
        })) as Record<string, unknown>;
        const files =
          ((data.data as Record<string, unknown>)?.files as Array<
            Record<string, unknown>
          >) ?? [];
        const available = files.find((f) => f.status === "available");
        if (available)
          return {
            sessionId,
            fileId: available.id,
            downloadUrl: available.downloadUrl,
          };
        await new Promise((r) => setTimeout(r, 1000));
      }
      throw new Error("Timeout waiting for download");
    },
  });

  // ── Window ──────────────────────────────────────────

  rl.registerAction("window.create", {
    access: "write",
    description: "Create a new browser window in a session",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        url: t.Optional(t.String({ description: "Initial URL to load (default: google.com)" })),
        waitUntil: t.Optional(t.String({ description: "Wait event: load, domContentLoaded, complete, noWait" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, url, waitUntil } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (url) body.url = url;
      if (waitUntil) body.waitUntil = waitUntil;
      const response = (await apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows`,
        body,
      )) as Record<string, unknown>;
      const windowId = (response.data as Record<string, unknown>)
        ?.windowId as string;
      return { sessionId, windowId, ...response };
    },
  });

  rl.registerAction("window.close", {
    access: "write",
    description: "Close a browser window",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, windowId } = input as {
        sessionId: string;
        windowId: string;
      };
      const response = await apiRequest(
        ctx,
        "DELETE",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}`,
      );
      return { sessionId, windowId, ...(response as Record<string, unknown>) };
    },
  });

  rl.registerAction("window.load", {
    access: "write",
    description: "Navigate a window to a URL",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        url: t.String({ description: "URL to navigate to" }),
        waitUntil: t.Optional(t.String({ description: "Wait event: load, domContentLoaded, complete, noWait" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, windowId, url, waitUntil } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { url };
      if (waitUntil) body.waitUntil = waitUntil;
      return apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}`,
        body,
      );
    },
  });

  rl.registerAction("window.list", {
    access: "read",
    description: "List all windows in a session",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId } = input as { sessionId: string };
      return apiRequest(
        ctx,
        "GET",
        `sessions/${pathSegment(sessionId)}/windows`,
      );
    },
  });

  rl.registerAction("window.getLiveView", {
    access: "read",
    description: "Get the live view URL for a window",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        includeNavigationBar: t.Optional(t.Boolean({ description: "Show nav bar in live view" })),
        screenResolution: t.Optional(t.String({ description: "Screen resolution (e.g. 1280x720)" })),
        disableResize: t.Optional(t.Boolean({ description: "Disable window resize" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        sessionId,
        windowId,
        includeNavigationBar,
        screenResolution,
        disableResize,
      } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (includeNavigationBar) qs.includeNavigationBar = true;
      if (screenResolution) qs.screenResolution = screenResolution;
      if (disableResize) qs.disableResize = true;
      return apiRequest(
        ctx,
        "GET",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("window.takeScreenshot", {
    access: "write",
    description: "Take a screenshot of a window (returns base64 data URL)",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, windowId } = input as {
        sessionId: string;
        windowId: string;
      };
      return apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/screenshot`,
      );
    },
  });

  // ── Extraction ──────────────────────────────────────

  rl.registerAction("extraction.query", {
    access: "write",
    description: "Query page content using a natural language prompt",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        prompt: t.String({ description: "Natural language prompt to query the page" }),
        outputSchema: t.Optional(t.String({ description: "JSON schema for structured output" })),
        includeVisualAnalysis: t.Optional(t.Boolean({ description: "Analyze page visually" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        sessionId,
        windowId,
        prompt,
        outputSchema,
        includeVisualAnalysis,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        prompt,
        configuration: {
          experimental: {
            includeVisualAnalysis: includeVisualAnalysis
              ? "enabled"
              : "disabled",
          },
          ...(outputSchema ? { outputSchema } : {}),
        },
      };
      return apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/page-query`,
        body,
      );
    },
  });

  rl.registerAction("extraction.scrape", {
    access: "write",
    description: "Scrape the content of the current page",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, windowId } = input as {
        sessionId: string;
        windowId: string;
      };
      return apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/scrape-content`,
        {},
      );
    },
  });

  rl.registerAction("extraction.getPaginated", {
    access: "write",
    description: "Extract data across paginated pages using a prompt",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        prompt: t.String({ description: "Prompt describing what to extract" }),
        outputSchema: t.Optional(t.String({ description: "JSON schema for structured output" })),
        paginationMode: t.Optional(t.String({ description: "auto, paginated, or infinite-scroll" })),
        interactionMode: t.Optional(t.String({ description: "auto, accurate, or cost-efficient" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        sessionId,
        windowId,
        prompt,
        outputSchema,
        paginationMode,
        interactionMode,
      } = input as Record<string, unknown>;
      const configuration: Record<string, unknown> = {};
      if (outputSchema) configuration.outputSchema = outputSchema;
      if (paginationMode) configuration.paginationMode = paginationMode;
      if (interactionMode) configuration.interactionMode = interactionMode;
      return apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/paginated-extraction`,
        { prompt, configuration },
      );
    },
  });

  // ── Interaction ─────────────────────────────────────

  rl.registerAction("interaction.click", {
    access: "write",
    description: "Click on an element described in natural language",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        elementDescription: t.String({ description: "Natural language description of the element to click" }),
        clickType: t.Optional(t.String({ description: "click, doubleClick, or rightClick (default: click)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        sessionId,
        windowId,
        elementDescription,
        clickType = "click",
      } = input as Record<string, unknown>;
      return apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/click`,
        {
          elementDescription,
          configuration: { clickType },
        },
      );
    },
  });

  rl.registerAction("interaction.hover", {
    access: "write",
    description: "Hover over an element described in natural language",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        elementDescription: t.String({ description: "Natural language description of the element to hover" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, windowId, elementDescription } = input as Record<
        string,
        unknown
      >;
      return apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/hover`,
        {
          elementDescription,
        },
      );
    },
  });

  rl.registerAction("interaction.type", {
    access: "write",
    description:
      "Type text into a browser window, optionally targeting a specific element",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        text: t.String({ description: "Text to type" }),
        elementDescription: t.Optional(t.String({ description: "Element to type into" })),
        pressEnterKey: t.Optional(t.Boolean({ description: "Press Enter after typing" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, windowId, text, elementDescription, pressEnterKey } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = { text };
      if (elementDescription) body.elementDescription = elementDescription;
      if (pressEnterKey) body.pressEnterKey = true;
      return apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/type`,
        body,
      );
    },
  });

  rl.registerAction("interaction.fill", {
    access: "write",
    description: "Fill a form using natural language description of the data",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        formData: t.String({ description: "Form data in natural language (e.g. 'Name: John, Email: john@example.com')" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, windowId, formData } = input as Record<
        string,
        unknown
      >;

      // Start async automation
      const asyncResponse = (await apiRequest(
        ctx,
        "POST",
        `async/sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/execute-automation`,
        { automationId: "auto", parameters: { customData: formData } },
      )) as Record<string, unknown>;

      const reqId = asyncResponse.requestId as string;
      if (!reqId) throw new Error("No requestId received from automation");

      // Poll until completed
      const result = await pollUntil(
        ctx,
        `requests/${pathSegment(reqId)}/status`,
        "status",
        ["completed", "error"],
        5 * 60 * 1000,
      );
      return { sessionId, windowId, ...result };
    },
  });

  rl.registerAction("interaction.scroll", {
    access: "write",
    description: "Scroll within a browser window",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        scrollToElement: t.Optional(t.String({ description: "Natural language description of element to scroll to (automatic mode)" })),
        scrollToEdge: t.Optional(t.Record(t.String(), t.Unknown(), { description: "{ xAxis?: 'left'|'right', yAxis?: 'top'|'bottom' }" })),
        scrollBy: t.Optional(t.Record(t.String(), t.Unknown(), { description: "{ xAxis?: '100px'|'50%', yAxis?: '200px'|'-100px' }" })),
        scrollWithin: t.Optional(t.String({ description: "Natural language description of scrollable area" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        sessionId,
        windowId,
        scrollToElement,
        scrollToEdge,
        scrollBy,
        scrollWithin,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (scrollToElement) body.scrollToElement = scrollToElement;
      if (scrollToEdge) body.scrollToEdge = scrollToEdge;
      if (scrollBy) body.scrollBy = scrollBy;
      if (scrollWithin) body.scrollWithin = scrollWithin;
      return apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/scroll`,
        body,
      );
    },
  });

  // ── Agent ───────────────────────────────────────────

  rl.registerAction("agent.run", {
    access: "write",
    description: "Run an Airtop agent and optionally wait for completion",
    inputSchema: t.Object(
      {
        agentId: t.String({ description: "Agent ID" }),
        parameters: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Agent input parameters" })),
        awaitExecution: t.Optional(t.Boolean({ description: "Wait for agent to complete (default: true)" })),
        timeoutSeconds: t.Optional(t.Number({ description: "Timeout in seconds (default: 600)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        agentId,
        parameters,
        awaitExecution = true,
        timeoutSeconds = 600,
      } = input as Record<string, unknown>;

      // Get agent details for webhook ID
      const agentDetails = (await apiRequest(
        ctx,
        "GET",
        `agents/${pathSegment(agentId)}`,
      )) as Record<string, unknown>;
      const data = agentDetails.data as Record<string, unknown>;
      const webhookId = data?.webhookId as string;
      if (!webhookId) throw new Error("No webhookId found for agent");

      // Invoke agent, on the hooks base of the same origin
      const invocation = (await apiRequest(
        ctx,
        "POST",
        `agents/${pathSegment(agentId)}/webhooks/${pathSegment(webhookId)}`,
        (parameters ?? {}) as Record<string, unknown>,
        undefined,
        "hooks",
      )) as Record<string, unknown>;
      const invocationId = invocation.invocationId as string;
      if (!invocationId) throw new Error("No invocationId received");

      if (!awaitExecution) {
        return { invocationId };
      }

      // Poll for completion
      const start = Date.now();
      while (true) {
        const status = (await apiRequest(
          ctx,
          "GET",
          `agents/${pathSegment(agentId)}/invocations/${pathSegment(invocationId)}`,
        )) as Record<string, unknown>;
        const invData = status.data as Record<string, unknown> | undefined;
        const s = (invData?.status ?? status.status) as string;
        if (s === "completed" || s === "error") {
          if (invData?.error) throw new Error(`Agent error: ${invData.error}`);
          return { invocationId, status: s, output: invData?.output ?? {} };
        }
        if (Date.now() - start > (timeoutSeconds as number) * 1000) {
          throw new Error("Timeout waiting for agent completion");
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    },
  });

  // ── File ────────────────────────────────────────────

  rl.registerAction("file.get", {
    access: "read",
    description: "Get file details by ID",
    inputSchema: t.Object(
      {
        fileId: t.String({ description: "File ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { fileId } = input as { fileId: string };
      return apiRequest(ctx, "GET", `files/${pathSegment(fileId)}`);
    },
  });

  rl.registerAction("file.list", {
    access: "read",
    description: "List files, optionally filtered by session",
    inputSchema: t.Object(
      {
        sessionIds: t.Optional(t.String({ description: "Comma-separated session IDs to filter by" })),
        limit: t.Optional(t.Number({ description: "Max results to return" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionIds, limit } = (input ?? {}) as {
        sessionIds?: string;
        limit?: number;
      };
      const qs: Record<string, unknown> = {};
      if (sessionIds) qs.sessionIds = sessionIds;
      if (limit) qs.limit = limit;
      return apiRequest(ctx, "GET", "files", undefined, qs);
    },
  });

  rl.registerAction("file.delete", {
    access: "write",
    description: "Delete a file by ID",
    inputSchema: t.Object(
      {
        fileId: t.String({ description: "File ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { fileId } = input as { fileId: string };
      await apiRequest(ctx, "DELETE", `files/${pathSegment(fileId)}`);
      return { success: true };
    },
  });

  rl.registerAction("file.upload", {
    access: "write",
    description: "Upload a file from a URL to a session",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        fileName: t.String({ description: "File name (must be unique per session)" }),
        url: t.String({ description: "URL to fetch the file from" }),
        fileType: t.Optional(t.String({ description: "File type: customer_upload, browser_download, screenshot, video" })),
        triggerFileInput: t.Optional(t.Boolean({ description: "Trigger file input dialog (default: true)" })),
        elementDescription: t.Optional(t.String({ description: "Description of file input element" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        sessionId,
        windowId,
        fileName,
        url,
        fileType = "customer_upload",
        triggerFileInput: triggerInput = true,
        elementDescription,
      } = input as Record<string, unknown>;

      // The file: a data: URL's own bytes, or a public, credential-free
      // download of the caller's URL through the call's network.
      const base64 = await fileBase64(ctx, url as string);

      // Create file
      const createResponse = (await apiRequest(ctx, "POST", "files", {
        fileName,
        fileType,
        content: base64,
      })) as Record<string, unknown>;
      const fileId = (createResponse.data as Record<string, unknown>)
        ?.id as string;

      // Push to session
      await apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/files`,
        {
          fileId,
        },
      );

      // Trigger file input if needed
      if (triggerInput) {
        const body: Record<string, unknown> = { fileId };
        if (elementDescription) body.elementDescription = elementDescription;
        await apiRequest(
          ctx,
          "POST",
          `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/trigger-file-input`,
          body,
        );
      }

      return { sessionId, windowId, fileId, success: true };
    },
  });

  rl.registerAction("file.load", {
    access: "write",
    description: "Load an existing file into a session and trigger file input",
    inputSchema: t.Object(
      {
        sessionId: t.String({ description: "Session ID" }),
        windowId: t.String({ description: "Window ID" }),
        fileId: t.String({ description: "File ID to load" }),
        elementDescription: t.Optional(t.String({ description: "Description of file input element" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { sessionId, windowId, fileId, elementDescription } =
        input as Record<string, unknown>;

      // Push to session
      await apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/files`,
        {
          fileId,
        },
      );

      // Trigger file input
      const body: Record<string, unknown> = { fileId };
      if (elementDescription) body.elementDescription = elementDescription;
      await apiRequest(
        ctx,
        "POST",
        `sessions/${pathSegment(sessionId)}/windows/${pathSegment(windowId)}/trigger-file-input`,
        body,
      );

      return { sessionId, windowId, fileId, success: true };
    },
  });
}
