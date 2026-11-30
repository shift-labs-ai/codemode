import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
  slashEncodedSegment,
} from "@shiftlabs/codemode";
import { gitlabCredential } from "./credentials.js";
import * as t from "typebox";

/** A GitLab API call; a DELETE carries a body where GitLab needs one (file deletes). */
function gl(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, gitlabCredential, "gitlab", {
    target: "api",
    path,
    method,
    query,
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

/** A project by its namespace and name, as one encoded segment. */
function projectPath(owner: unknown, repo: unknown): string {
  return `projects/${slashEncodedSegment(`${owner}/${repo}`)}`;
}

export default function gitlab(rl: CodemodePluginAPI) {
  rl.setName("gitlab");
  rl.setVersion("0.1.0");
  rl.setCredential(gitlabCredential);

  rl.setConnectionSchema({
    server: {
      type: "string",
      required: false,
      description: "GitLab server URL (default: https://gitlab.com)",
      env: "GITLAB_SERVER",
      default: "https://gitlab.com",
    },
    token: {
      type: "string",
      required: true,
      description: "GitLab personal access token",
      env: "GITLAB_TOKEN",
    },
  });

  // ── Issue ───────────────────────────────────────────

  rl.registerAction("issue.create", {
    access: "write",
    description: "Create an issue",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Group/user namespace" }),
        repo: t.String({ description: "Project name" }),
        title: t.String({ description: "Issue title" }),
        description: t.Optional(t.String({ description: "Issue description (markdown)" })),
        labels: t.Optional(t.String({ description: "Comma-separated labels" })),
        assigneeIds: t.Optional(t.Array(t.Unknown(), { description: "Array of assignee user IDs" })),
        dueDate: t.Optional(t.String({ description: "Due date (YYYY-MM-DD)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        title,
        description: desc,
        labels,
        assigneeIds,
        dueDate,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { title };
      if (desc) body.description = desc;
      if (labels) body.labels = labels;
      if (assigneeIds) body.assignee_ids = assigneeIds;
      if (dueDate) body.due_date = dueDate;
      return gl(ctx, "POST", `${projectPath(owner, repo)}/issues`, body);
    },
  });

  rl.registerAction("issue.get", {
    access: "read",
    description: "Get an issue",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
        issueIid: t.Number({ description: "Issue IID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, issueIid } = input as Record<string, unknown>;
      return gl(
        ctx,
        "GET",
        `${projectPath(owner, repo)}/issues/${pathSegment(issueIid)}`,
      );
    },
  });

  rl.registerAction("issue.update", {
    access: "write",
    description: "Update an issue",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
        issueIid: t.Number({ description: "Issue IID" }),
        title: t.Optional(t.String({ description: "New title" })),
        description: t.Optional(t.String({ description: "New description" })),
        labels: t.Optional(t.String({ description: "Comma-separated labels" })),
        assigneeIds: t.Optional(t.Array(t.Unknown(), { description: "Assignee IDs" })),
        stateEvent: t.Optional(t.String({ description: "close or reopen" })),
        dueDate: t.Optional(t.String({ description: "Due date" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        issueIid,
        title,
        description: desc,
        labels,
        assigneeIds,
        stateEvent,
        dueDate,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (title) body.title = title;
      if (desc !== undefined) body.description = desc;
      if (labels !== undefined) body.labels = labels;
      if (assigneeIds) body.assignee_ids = assigneeIds;
      if (stateEvent) body.state_event = stateEvent;
      if (dueDate) body.due_date = dueDate;
      return gl(
        ctx,
        "PUT",
        `${projectPath(owner, repo)}/issues/${pathSegment(issueIid)}`,
        body,
      );
    },
  });

  rl.registerAction("issue.createNote", {
    access: "write",
    description: "Create a comment (note) on an issue",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
        issueIid: t.Number({ description: "Issue IID" }),
        body: t.String({ description: "Comment body (markdown)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        issueIid,
        body: noteBody,
      } = input as Record<string, unknown>;
      return gl(
        ctx,
        "POST",
        `${projectPath(owner, repo)}/issues/${pathSegment(issueIid)}/notes`,
        { body: noteBody },
      );
    },
  });

  rl.registerAction("issue.lock", {
    access: "write",
    description: "Lock an issue's discussion",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
        issueIid: t.Number({ description: "Issue IID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, issueIid } = input as Record<string, unknown>;
      return gl(
        ctx,
        "PUT",
        `${projectPath(owner, repo)}/issues/${pathSegment(issueIid)}`,
        { discussion_locked: true },
      );
    },
  });

  // ── Release ─────────────────────────────────────────

  rl.registerAction("release.create", {
    access: "write",
    description: "Create a release",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID or path" }),
        tagName: t.String({ description: "Tag name" }),
        name: t.Optional(t.String({ description: "Release name" })),
        description: t.Optional(t.String({ description: "Release notes (markdown)" })),
        ref: t.Optional(t.String({ description: "Commit SHA or branch for new tag" })),
        milestones: t.Optional(t.Array(t.Unknown(), { description: "Milestone titles" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        projectId,
        tagName,
        name,
        description: desc,
        ref,
        milestones,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = { tag_name: tagName };
      if (name) body.name = name;
      if (desc) body.description = desc;
      if (ref) body.ref = ref;
      if (milestones) body.milestones = milestones;
      return gl(
        ctx,
        "POST",
        `projects/${slashEncodedSegment(projectId)}/releases`,
        body,
      );
    },
  });

  rl.registerAction("release.get", {
    access: "read",
    description: "Get a release by tag",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID or path" }),
        tagName: t.String({ description: "Tag name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { projectId, tagName } = input as Record<string, unknown>;
      return gl(
        ctx,
        "GET",
        `projects/${slashEncodedSegment(projectId)}/releases/${slashEncodedSegment(tagName)}`,
      );
    },
  });

  rl.registerAction("release.list", {
    access: "read",
    description: "List releases",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID or path" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
        orderBy: t.Optional(t.String({ description: "released_at or created_at" })),
        sort: t.Optional(t.String({ description: "asc or desc" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { projectId, limit, orderBy, sort } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (limit) qs.per_page = limit;
      if (orderBy) qs.order_by = orderBy;
      if (sort) qs.sort = sort;
      return gl(
        ctx,
        "GET",
        `projects/${slashEncodedSegment(projectId)}/releases`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("release.update", {
    access: "write",
    description: "Update a release",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID or path" }),
        tagName: t.String({ description: "Tag name" }),
        name: t.Optional(t.String({ description: "New name" })),
        description: t.Optional(t.String({ description: "New description" })),
        milestones: t.Optional(t.Array(t.Unknown(), { description: "Milestone titles" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        projectId,
        tagName,
        name,
        description: desc,
        milestones,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (name) body.name = name;
      if (desc !== undefined) body.description = desc;
      if (milestones) body.milestones = milestones;
      return gl(
        ctx,
        "PUT",
        `projects/${slashEncodedSegment(projectId)}/releases/${slashEncodedSegment(tagName)}`,
        body,
      );
    },
  });

  rl.registerAction("release.delete", {
    access: "write",
    description: "Delete a release",
    inputSchema: t.Object(
      {
        projectId: t.String({ description: "Project ID or path" }),
        tagName: t.String({ description: "Tag name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { projectId, tagName } = input as Record<string, unknown>;
      await gl(
        ctx,
        "DELETE",
        `projects/${slashEncodedSegment(projectId)}/releases/${slashEncodedSegment(tagName)}`,
      );
      return { success: true };
    },
  });

  // ── Repository ──────────────────────────────────────

  rl.registerAction("repository.get", {
    access: "read",
    description: "Get project details",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo } = input as { owner: string; repo: string };
      return gl(ctx, "GET", projectPath(owner, repo));
    },
  });

  rl.registerAction("repository.listIssues", {
    access: "read",
    description: "List issues for a project",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
        state: t.Optional(t.String({ description: "opened, closed, all" })),
        labels: t.Optional(t.String({ description: "Comma-separated labels" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, state, labels, limit } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (state) qs.state = state;
      if (labels) qs.labels = labels;
      if (limit) qs.per_page = limit;
      return gl(
        ctx,
        "GET",
        `${projectPath(owner, repo)}/issues`,
        undefined,
        qs,
      );
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.listProjects", {
    access: "read",
    description: "List projects for a user",
    inputSchema: t.Object(
      {
        username: t.String({ description: "Username" }),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { username, limit } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (limit) qs.per_page = limit;
      return gl(
        ctx,
        "GET",
        `users/${pathSegment(username)}/projects`,
        undefined,
        qs,
      );
    },
  });

  // ── File ────────────────────────────────────────────

  rl.registerAction("file.get", {
    access: "read",
    description: "Get a file from repository",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
        filePath: t.String({ description: "File path" }),
        ref: t.Optional(t.String({ description: "Branch/tag/SHA (default: main)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        filePath,
        ref = "main",
      } = input as Record<string, unknown>;
      return gl(
        ctx,
        "GET",
        `${projectPath(owner, repo)}/repository/files/${slashEncodedSegment(filePath)}`,
        undefined,
        { ref },
      );
    },
  });

  rl.registerAction("file.createOrUpdate", {
    access: "write",
    description: "Create or update a file in repository",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
        filePath: t.String({ description: "File path" }),
        content: t.String({ description: "File content" }),
        branch: t.String({ description: "Target branch" }),
        commitMessage: t.String({ description: "Commit message" }),
        startBranch: t.Optional(t.String({ description: "Base branch for new branch" })),
        encoding: t.Optional(t.String({ description: "text (default) or base64" })),
        authorName: t.Optional(t.String({ description: "Commit author name" })),
        authorEmail: t.Optional(t.String({ description: "Commit author email" })),
        isUpdate: t.Optional(t.Boolean({ description: "true=PUT (update), false=POST (create, default)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        filePath,
        content,
        branch,
        commitMessage,
        startBranch,
        encoding,
        authorName,
        authorEmail,
        isUpdate,
      } = input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        branch,
        commit_message: commitMessage,
        content,
      };
      if (startBranch) body.start_branch = startBranch;
      if (encoding) body.encoding = encoding;
      if (authorName) body.author_name = authorName;
      if (authorEmail) body.author_email = authorEmail;
      const method = isUpdate ? "PUT" : "POST";
      return gl(
        ctx,
        method,
        `${projectPath(owner, repo)}/repository/files/${slashEncodedSegment(filePath)}`,
        body,
      );
    },
  });

  rl.registerAction("file.delete", {
    access: "write",
    description: "Delete a file from repository",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
        filePath: t.String({ description: "File path" }),
        branch: t.String({ description: "Branch" }),
        commitMessage: t.String({ description: "Commit message" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, filePath, branch, commitMessage } = input as Record<
        string,
        unknown
      >;
      return gl(
        ctx,
        "DELETE",
        `${projectPath(owner, repo)}/repository/files/${slashEncodedSegment(filePath)}`,
        {
          branch,
          commit_message: commitMessage,
        },
      );
    },
  });

  rl.registerAction("file.list", {
    access: "read",
    description: "List repository tree (directory contents)",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Namespace" }),
        repo: t.String({ description: "Project" }),
        path: t.Optional(t.String({ description: "Directory path" })),
        ref: t.Optional(t.String({ description: "Branch/tag/SHA" })),
        recursive: t.Optional(t.Boolean({ description: "List recursively" })),
        limit: t.Optional(t.Number({ description: "Max results" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, path, ref, recursive, limit } = (input ??
        {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (path) qs.path = path;
      if (ref) qs.ref = ref;
      if (recursive) qs.recursive = true;
      if (limit) qs.per_page = limit;
      return gl(
        ctx,
        "GET",
        `${projectPath(owner, repo)}/repository/tree`,
        undefined,
        qs,
      );
    },
  });
}
