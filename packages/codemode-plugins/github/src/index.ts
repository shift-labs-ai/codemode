import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  pathSegments,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { GITHUB_API_VERSION, githubCredential } from "./credentials.js";
import * as t from "typebox";

function gh(
  ctx: ActionContext,
  method: HttpMethod,
  path: string,
  body?: Record<string, unknown>,
  query?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, githubCredential, "github", {
    target: "api",
    path,
    method,
    query,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
    },
    // DELETE carries a body where GitHub needs one (a file's sha and message).
    ...(body && Object.keys(body).length > 0 && method !== "GET"
      ? { json: body }
      : {}),
  });
}

export default function github(rl: CodemodePluginAPI) {
  rl.setName("github");
  rl.setVersion("0.1.0");
  rl.setCredential(githubCredential);

  rl.setConnectionSchema({
    token: {
      type: "string",
      required: true,
      description: "GitHub personal access token",
      env: "GITHUB_TOKEN",
    },
    baseUrl: {
      type: "string",
      required: false,
      description: "API base URL (default: https://api.github.com)",
      env: "GITHUB_API_URL",
      default: "https://api.github.com",
    },
  });

  // ── File ────────────────────────────────────────────

  rl.registerAction("file.get", {
    access: "read",
    description: "Get a file's content from a repository",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        path: t.String({ description: "File path" }),
        ref: t.Optional(t.String({ description: "Branch, tag, or commit SHA" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, path, ref } = input as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (ref) qs.ref = ref;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/contents/${pathSegments(path)}`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("file.createOrUpdate", {
    access: "write",
    description: "Create or update a file in a repository",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        path: t.String({ description: "File path" }),
        content: t.String({ description: "File content (will be base64 encoded)" }),
        message: t.String({ description: "Commit message" }),
        sha: t.Optional(t.String({ description: "SHA of file being replaced (required for updates)" })),
        branch: t.Optional(t.String({ description: "Branch name" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, path, content, message, sha, branch } =
        input as Record<string, unknown>;
      const body: Record<string, unknown> = {
        message,
        content: btoa(content as string),
      };
      if (sha) body.sha = sha;
      if (branch) body.branch = branch;
      return gh(
        ctx,
        "PUT",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/contents/${pathSegments(path)}`,
        body,
      );
    },
  });

  rl.registerAction("file.delete", {
    access: "write",
    description: "Delete a file from a repository",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        path: t.String({ description: "File path" }),
        sha: t.String({ description: "SHA of file to delete" }),
        message: t.String({ description: "Commit message" }),
        branch: t.Optional(t.String({ description: "Branch name" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, path, sha, message, branch } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { sha, message };
      if (branch) body.branch = branch;
      return gh(
        ctx,
        "DELETE",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/contents/${pathSegments(path)}`,
        body,
      );
    },
  });

  rl.registerAction("file.list", {
    access: "read",
    description: "List contents of a directory",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        path: t.Optional(t.String({ description: "Directory path (default: root)" })),
        ref: t.Optional(t.String({ description: "Branch, tag, or SHA" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, path, ref } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (ref) qs.ref = ref;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/contents/${path ? pathSegments(path) : ""}`,
        undefined,
        qs,
      );
    },
  });

  // ── Issue ───────────────────────────────────────────

  rl.registerAction("issue.create", {
    access: "write",
    description: "Create an issue",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        title: t.String({ description: "Issue title" }),
        body: t.Optional(t.String({ description: "Issue body (markdown)" })),
        labels: t.Optional(t.Array(t.Unknown(), { description: "Label names" })),
        assignees: t.Optional(t.Array(t.Unknown(), { description: "Assignee usernames" })),
        milestone: t.Optional(t.Number({ description: "Milestone number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        title,
        body: issueBody,
        labels,
        assignees,
        milestone,
      } = input as Record<string, unknown>;
      const b: Record<string, unknown> = { title };
      if (issueBody) b.body = issueBody;
      if (labels) b.labels = labels;
      if (assignees) b.assignees = assignees;
      if (milestone) b.milestone = milestone;
      return gh(
        ctx,
        "POST",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/issues`,
        b,
      );
    },
  });

  rl.registerAction("issue.get", {
    access: "read",
    description: "Get an issue",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        issueNumber: t.Number({ description: "Issue number" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, issueNumber } = input as Record<string, unknown>;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/issues/${pathSegment(issueNumber)}`,
      );
    },
  });

  rl.registerAction("issue.update", {
    access: "write",
    description: "Update an issue",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        issueNumber: t.Number({ description: "Issue number" }),
        title: t.Optional(t.String({ description: "New title" })),
        body: t.Optional(t.String({ description: "New body" })),
        state: t.Optional(t.String({ description: "open or closed" })),
        labels: t.Optional(t.Array(t.Unknown(), { description: "Labels" })),
        assignees: t.Optional(t.Array(t.Unknown(), { description: "Assignees" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, issueNumber, ...fields } = input as Record<
        string,
        unknown
      >;
      return gh(
        ctx,
        "PATCH",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/issues/${pathSegment(issueNumber)}`,
        fields,
      );
    },
  });

  rl.registerAction("issue.createComment", {
    access: "write",
    description: "Create a comment on an issue",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        issueNumber: t.Number({ description: "Issue number" }),
        body: t.String({ description: "Comment body (markdown)" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        issueNumber,
        body: commentBody,
      } = input as Record<string, unknown>;
      return gh(
        ctx,
        "POST",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/issues/${pathSegment(issueNumber)}/comments`,
        { body: commentBody },
      );
    },
  });

  rl.registerAction("issue.lock", {
    access: "write",
    description: "Lock an issue",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        issueNumber: t.Number({ description: "Issue number" }),
        lockReason: t.Optional(t.String({ description: "Reason: off-topic, too heated, resolved, spam" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, issueNumber, lockReason } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (lockReason) body.lock_reason = lockReason;
      await gh(
        ctx,
        "PUT",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/issues/${pathSegment(issueNumber)}/lock`,
        body,
      );
      return { success: true };
    },
  });

  // ── Release ─────────────────────────────────────────

  rl.registerAction("release.create", {
    access: "write",
    description: "Create a release",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        tagName: t.String({ description: "Tag name" }),
        name: t.Optional(t.String({ description: "Release name" })),
        body: t.Optional(t.String({ description: "Release notes (markdown)" })),
        draft: t.Optional(t.Boolean({ description: "Create as draft" })),
        prerelease: t.Optional(t.Boolean({ description: "Mark as pre-release" })),
        targetCommitish: t.Optional(t.String({ description: "Branch or commit SHA for the tag" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        tagName,
        name,
        body: releaseBody,
        draft,
        prerelease,
        targetCommitish,
      } = input as Record<string, unknown>;
      const b: Record<string, unknown> = { tag_name: tagName };
      if (name) b.name = name;
      if (releaseBody) b.body = releaseBody;
      if (draft !== undefined) b.draft = draft;
      if (prerelease !== undefined) b.prerelease = prerelease;
      if (targetCommitish) b.target_commitish = targetCommitish;
      return gh(
        ctx,
        "POST",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/releases`,
        b,
      );
    },
  });

  rl.registerAction("release.get", {
    access: "read",
    description: "Get a release",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        releaseId: t.String({ description: "Release ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, releaseId } = input as Record<string, unknown>;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/releases/${pathSegment(releaseId)}`,
      );
    },
  });

  rl.registerAction("release.list", {
    access: "read",
    description: "List releases",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        perPage: t.Optional(t.Number({ description: "Results per page (max: 100)" })),
        page: t.Optional(t.Number({ description: "Page number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, perPage, page } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (perPage) qs.per_page = perPage;
      if (page) qs.page = page;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/releases`,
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
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        releaseId: t.String({ description: "Release ID" }),
        tagName: t.Optional(t.String({ description: "New tag name" })),
        name: t.Optional(t.String({ description: "New name" })),
        body: t.Optional(t.String({ description: "New release notes" })),
        draft: t.Optional(t.Boolean({ description: "Draft flag" })),
        prerelease: t.Optional(t.Boolean({ description: "Pre-release flag" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        releaseId,
        tagName,
        name,
        body: releaseBody,
        draft,
        prerelease,
      } = input as Record<string, unknown>;
      const b: Record<string, unknown> = {};
      if (tagName) b.tag_name = tagName;
      if (name) b.name = name;
      if (releaseBody !== undefined) b.body = releaseBody;
      if (draft !== undefined) b.draft = draft;
      if (prerelease !== undefined) b.prerelease = prerelease;
      return gh(
        ctx,
        "PATCH",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/releases/${pathSegment(releaseId)}`,
        b,
      );
    },
  });

  rl.registerAction("release.delete", {
    access: "write",
    description: "Delete a release",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        releaseId: t.String({ description: "Release ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, releaseId } = input as Record<string, unknown>;
      await gh(
        ctx,
        "DELETE",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/releases/${pathSegment(releaseId)}`,
      );
      return { success: true };
    },
  });

  // ── Repository ──────────────────────────────────────

  rl.registerAction("commit.list", {
    access: "read",
    description:
      "List repository commits, including latest commits on a branch or path",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        sha: t.Optional(t.String({ description: "SHA or branch to start listing commits from" })),
        path: t.Optional(t.String({ description: "Only commits containing this file path" })),
        author: t.Optional(t.String({ description: "GitHub username or email address" })),
        since: t.Optional(t.String({ description: "Only commits after this ISO 8601 timestamp" })),
        until: t.Optional(t.String({ description: "Only commits before this ISO 8601 timestamp" })),
        perPage: t.Optional(t.Number({ description: "Results per page (max: 100)" })),
        page: t.Optional(t.Number({ description: "Page number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, sha, path, author, since, until, perPage, page } =
        (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (sha) qs.sha = sha;
      if (path) qs.path = path;
      if (author) qs.author = author;
      if (since) qs.since = since;
      if (until) qs.until = until;
      if (perPage) qs.per_page = perPage;
      if (page) qs.page = page;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/commits`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("commit.get", {
    access: "read",
    description: "Get a repository commit by SHA, branch, or tag ref",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        ref: t.String({ description: "Commit SHA, branch name, or tag name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, ref } = input as Record<string, unknown>;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/commits/${pathSegments(ref)}`,
      );
    },
  });

  rl.registerAction("branch.get", {
    access: "read",
    description: "Get a repository branch, including its latest commit",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        branch: t.String({ description: "Branch name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, branch } = input as Record<string, unknown>;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/branches/${pathSegments(branch)}`,
      );
    },
  });

  rl.registerAction("repository.get", {
    access: "read",
    description: "Get repository details",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo } = input as { owner: string; repo: string };
      return gh(ctx, "GET", `repos/${pathSegment(owner)}/${pathSegment(repo)}`);
    },
  });

  rl.registerAction("repository.getLicense", {
    access: "read",
    description: "Get a repository's license",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo } = input as { owner: string; repo: string };
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/license`,
      );
    },
  });

  rl.registerAction("repository.listIssues", {
    access: "read",
    description: "List issues for a repository",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        state: t.Optional(t.String({ description: "open, closed, or all" })),
        labels: t.Optional(t.String({ description: "Comma-separated label names" })),
        sort: t.Optional(t.String({ description: "created, updated, comments" })),
        direction: t.Optional(t.String({ description: "asc or desc" })),
        perPage: t.Optional(t.Number({ description: "Results per page" })),
        page: t.Optional(t.Number({ description: "Page number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, state, labels, sort, direction, perPage, page } =
        (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (state) qs.state = state;
      if (labels) qs.labels = labels;
      if (sort) qs.sort = sort;
      if (direction) qs.direction = direction;
      if (perPage) qs.per_page = perPage;
      if (page) qs.page = page;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/issues`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("repository.listPullRequests", {
    access: "read",
    description: "List pull requests",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        state: t.Optional(t.String({ description: "open, closed, or all" })),
        sort: t.Optional(t.String({ description: "created, updated, popularity, long-running" })),
        direction: t.Optional(t.String({ description: "asc or desc" })),
        perPage: t.Optional(t.Number({ description: "Results per page" })),
        page: t.Optional(t.Number({ description: "Page number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, state, sort, direction, perPage, page } = (input ??
        {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (state) qs.state = state;
      if (sort) qs.sort = sort;
      if (direction) qs.direction = direction;
      if (perPage) qs.per_page = perPage;
      if (page) qs.page = page;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/pulls`,
        undefined,
        qs,
      );
    },
  });

  rl.registerAction("repository.listPopularPaths", {
    access: "read",
    description: "List popular content paths (traffic)",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo } = input as { owner: string; repo: string };
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/traffic/popular/paths`,
      );
    },
  });

  rl.registerAction("repository.listReferrers", {
    access: "read",
    description: "List top referral sources (traffic)",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo } = input as { owner: string; repo: string };
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/traffic/popular/referrers`,
      );
    },
  });

  // ── Review ──────────────────────────────────────────

  rl.registerAction("review.get", {
    access: "read",
    description: "Get a pull request review",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        pullNumber: t.Number({ description: "Pull request number" }),
        reviewId: t.Number({ description: "Review ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, pullNumber, reviewId } = input as Record<
        string,
        unknown
      >;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/pulls/${pathSegment(pullNumber)}/reviews/${pathSegment(reviewId)}`,
      );
    },
  });

  rl.registerAction("review.list", {
    access: "read",
    description: "List reviews on a pull request",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        pullNumber: t.Number({ description: "Pull request number" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, pullNumber } = input as Record<string, unknown>;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/pulls/${pathSegment(pullNumber)}/reviews`,
      );
    },
  });

  rl.registerAction("review.create", {
    access: "write",
    description: "Create a review on a pull request",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        pullNumber: t.Number({ description: "Pull request number" }),
        event: t.String({ description: "APPROVE, REQUEST_CHANGES, or COMMENT" }),
        body: t.Optional(t.String({ description: "Review body" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        pullNumber,
        event,
        body: reviewBody,
      } = input as Record<string, unknown>;
      const b: Record<string, unknown> = { event };
      if (reviewBody) b.body = reviewBody;
      return gh(
        ctx,
        "POST",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/pulls/${pathSegment(pullNumber)}/reviews`,
        b,
      );
    },
  });

  rl.registerAction("review.update", {
    access: "write",
    description: "Update a review",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        pullNumber: t.Number({ description: "Pull request number" }),
        reviewId: t.Number({ description: "Review ID" }),
        body: t.String({ description: "Updated review body" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const {
        owner,
        repo,
        pullNumber,
        reviewId,
        body: reviewBody,
      } = input as Record<string, unknown>;
      return gh(
        ctx,
        "PUT",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/pulls/${pathSegment(pullNumber)}/reviews/${pathSegment(reviewId)}`,
        { body: reviewBody },
      );
    },
  });

  // ── User ────────────────────────────────────────────

  rl.registerAction("user.listRepos", {
    access: "read",
    description: "List repositories for a user",
    inputSchema: t.Object(
      {
        username: t.Optional(t.String({ description: "Username (omit for authenticated user)" })),
        type: t.Optional(t.String({ description: "all, owner, member" })),
        sort: t.Optional(t.String({ description: "created, updated, pushed, full_name" })),
        perPage: t.Optional(t.Number({ description: "Results per page" })),
        page: t.Optional(t.Number({ description: "Page number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { username, type, sort, perPage, page } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (type) qs.type = type;
      if (sort) qs.sort = sort;
      if (perPage) qs.per_page = perPage;
      if (page) qs.page = page;
      const endpoint = username
        ? `users/${pathSegment(username)}/repos`
        : "user/repos";
      return gh(ctx, "GET", endpoint, undefined, qs);
    },
  });

  rl.registerAction("user.listIssues", {
    access: "read",
    description: "List issues assigned to the authenticated user",
    inputSchema: t.Object(
      {
        state: t.Optional(t.String({ description: "open, closed, or all" })),
        sort: t.Optional(t.String({ description: "created, updated, comments" })),
        perPage: t.Optional(t.Number({ description: "Results per page" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { state, sort, perPage } = (input ?? {}) as Record<string, unknown>;
      const qs: Record<string, unknown> = {};
      if (state) qs.state = state;
      if (sort) qs.sort = sort;
      if (perPage) qs.per_page = perPage;
      return gh(ctx, "GET", "user/issues", undefined, qs);
    },
  });

  rl.registerAction("user.invite", {
    access: "write",
    description: "Invite a user to a repository",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        username: t.String({ description: "Username to invite" }),
        permission: t.Optional(t.String({ description: "pull, push, admin, maintain, triage" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, username, permission } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = {};
      if (permission) body.permission = permission;
      return gh(
        ctx,
        "PUT",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/collaborators/${pathSegment(username)}`,
        body,
      );
    },
  });

  // ── Organization ────────────────────────────────────

  rl.registerAction("organization.listRepos", {
    access: "read",
    description: "List repositories for an organization",
    inputSchema: t.Object(
      {
        org: t.String({ description: "Organization name" }),
        type: t.Optional(t.String({ description: "all, public, private, forks, sources, member" })),
        sort: t.Optional(t.String({ description: "created, updated, pushed, full_name" })),
        perPage: t.Optional(t.Number({ description: "Results per page" })),
        page: t.Optional(t.Number({ description: "Page number" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { org, type, sort, perPage, page } = (input ?? {}) as Record<
        string,
        unknown
      >;
      const qs: Record<string, unknown> = {};
      if (type) qs.type = type;
      if (sort) qs.sort = sort;
      if (perPage) qs.per_page = perPage;
      if (page) qs.page = page;
      return gh(ctx, "GET", `orgs/${pathSegment(org)}/repos`, undefined, qs);
    },
  });

  // ── Workflow ────────────────────────────────────────

  rl.registerAction("workflow.list", {
    access: "read",
    description: "List workflows in a repository",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo } = input as { owner: string; repo: string };
      const data = (await gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/actions/workflows`,
      )) as Record<string, unknown>;
      return data.workflows;
    },
  });

  rl.registerAction("workflow.get", {
    access: "read",
    description: "Get a workflow",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        workflowId: t.String({ description: "Workflow ID or filename" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, workflowId } = input as Record<string, unknown>;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/actions/workflows/${pathSegment(workflowId)}`,
      );
    },
  });

  rl.registerAction("workflow.dispatch", {
    access: "write",
    description: "Trigger a workflow dispatch event",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        workflowId: t.String({ description: "Workflow ID or filename" }),
        ref: t.String({ description: "Branch or tag to run on" }),
        inputs: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Workflow input parameters" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, workflowId, ref, inputs } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { ref };
      if (inputs) body.inputs = inputs;
      await gh(
        ctx,
        "POST",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/actions/workflows/${pathSegment(workflowId)}/dispatches`,
        body,
      );
      return { success: true };
    },
  });

  rl.registerAction("workflow.enable", {
    access: "write",
    description: "Enable a workflow",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        workflowId: t.String({ description: "Workflow ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, workflowId } = input as Record<string, unknown>;
      await gh(
        ctx,
        "PUT",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/actions/workflows/${pathSegment(workflowId)}/enable`,
      );
      return { success: true };
    },
  });

  rl.registerAction("workflow.disable", {
    access: "write",
    description: "Disable a workflow",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        workflowId: t.String({ description: "Workflow ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, workflowId } = input as Record<string, unknown>;
      await gh(
        ctx,
        "PUT",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/actions/workflows/${pathSegment(workflowId)}/disable`,
      );
      return { success: true };
    },
  });

  rl.registerAction("workflow.getUsage", {
    access: "read",
    description: "Get workflow usage billing",
    inputSchema: t.Object(
      {
        owner: t.String({ description: "Repository owner" }),
        repo: t.String({ description: "Repository name" }),
        workflowId: t.String({ description: "Workflow ID" }),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { owner, repo, workflowId } = input as Record<string, unknown>;
      return gh(
        ctx,
        "GET",
        `repos/${pathSegment(owner)}/${pathSegment(repo)}/actions/workflows/${pathSegment(workflowId)}/timing`,
      );
    },
  });
}
