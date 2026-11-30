import {
  type ActionContext,
  credentialJson,
  type HttpMethod,
  pathSegment,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { wekanCredential } from "./credentials.js";
import * as t from "typebox";

function api(
  ctx: ActionContext,
  method: HttpMethod,
  endpoint: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  return credentialJson(ctx, wekanCredential, "wekan", {
    target: "api",
    path: endpoint,
    method,
    ...(body && Object.keys(body).length > 0 ? { json: body } : {}),
  });
}

export default function wekan(rl: CodemodePluginAPI) {
  rl.setName("wekan");
  rl.setVersion("0.1.0");
  rl.setCredential(wekanCredential);
  rl.setConnectionSchema({
    url: {
      type: "string",
      required: true,
      description: "Wekan server URL",
      env: "WEKAN_URL",
    },
    token: {
      type: "string",
      required: true,
      description: "Wekan API token",
      env: "WEKAN_TOKEN",
    },
  });

  // ── Board ───────────────────────────────────────────

  rl.registerAction("board.create", {
    access: "write",
    description: "Create a board",
    inputSchema: t.Object(
      {
        title: t.String(),
        owner: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(ctx, "POST", "boards", input as Record<string, unknown>);
    },
  });

  rl.registerAction("board.get", {
    access: "read",
    description: "Get a board",
    inputSchema: t.Object(
      {
        boardId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "GET",
        `boards/${pathSegment((input as Record<string, unknown>).boardId)}`,
      );
    },
  });

  rl.registerAction("board.list", {
    access: "read",
    description: "List boards for a user",
    inputSchema: t.Object(
      {
        userId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await api(
        ctx,
        "GET",
        `users/${pathSegment(p.userId)}/boards`,
      )) as unknown[];
      return p.limit ? data.slice(0, p.limit as number) : data;
    },
  });

  rl.registerAction("board.delete", {
    access: "write",
    description: "Delete a board",
    inputSchema: t.Object(
      {
        boardId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      return api(
        ctx,
        "DELETE",
        `boards/${pathSegment((input as Record<string, unknown>).boardId)}`,
      );
    },
  });

  // ── List ────────────────────────────────────────────

  rl.registerAction("list.create", {
    access: "write",
    description: "Create a list on a board",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        title: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(ctx, "POST", `boards/${pathSegment(p.boardId)}/lists`, {
        title: p.title,
      });
    },
  });

  rl.registerAction("list.get", {
    access: "read",
    description: "Get a list",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        listId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "GET",
        `boards/${pathSegment(p.boardId)}/lists/${pathSegment(p.listId)}`,
      );
    },
  });

  rl.registerAction("list.listAll", {
    access: "read",
    description: "List all lists on a board",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await api(
        ctx,
        "GET",
        `boards/${pathSegment(p.boardId)}/lists`,
      )) as unknown[];
      return p.limit ? data.slice(0, p.limit as number) : data;
    },
  });

  rl.registerAction("list.delete", {
    access: "write",
    description: "Delete a list",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        listId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "DELETE",
        `boards/${pathSegment(p.boardId)}/lists/${pathSegment(p.listId)}`,
      );
    },
  });

  // ── Card ────────────────────────────────────────────

  rl.registerAction("card.create", {
    access: "write",
    description: "Create a card",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        listId: t.String(),
        title: t.String(),
        swimlaneId: t.String(),
        authorId: t.String(),
        description: t.Optional(t.String()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { boardId, listId, ...body } = input as Record<string, unknown>;
      return api(
        ctx,
        "POST",
        `boards/${pathSegment(boardId)}/lists/${pathSegment(listId)}/cards`,
        body,
      );
    },
  });

  rl.registerAction("card.get", {
    access: "read",
    description: "Get a card",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        listId: t.String(),
        cardId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "GET",
        `boards/${pathSegment(p.boardId)}/lists/${pathSegment(p.listId)}/cards/${pathSegment(p.cardId)}`,
      );
    },
  });

  rl.registerAction("card.list", {
    access: "read",
    description: "List cards in a list",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        listId: t.String(),
        limit: t.Optional(t.Number()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      const data = (await api(
        ctx,
        "GET",
        `boards/${pathSegment(p.boardId)}/lists/${pathSegment(p.listId)}/cards`,
      )) as unknown[];
      return p.limit ? data.slice(0, p.limit as number) : data;
    },
  });

  rl.registerAction("card.update", {
    access: "write",
    description: "Update a card",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        listId: t.String(),
        cardId: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "PUT",
        `boards/${pathSegment(p.boardId)}/lists/${pathSegment(p.listId)}/cards/${pathSegment(p.cardId)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("card.delete", {
    access: "write",
    description: "Delete a card",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        listId: t.String(),
        cardId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "DELETE",
        `boards/${pathSegment(p.boardId)}/lists/${pathSegment(p.listId)}/cards/${pathSegment(p.cardId)}`,
      );
    },
  });

  // ── Card Comment ────────────────────────────────────

  rl.registerAction("cardComment.create", {
    access: "write",
    description: "Add a comment to a card",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
        authorId: t.String(),
        comment: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "POST",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/comments`,
        { authorId: p.authorId, comment: p.comment },
      );
    },
  });

  rl.registerAction("cardComment.get", {
    access: "read",
    description: "Get a comment",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
        commentId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "GET",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/comments/${pathSegment(p.commentId)}`,
      );
    },
  });

  rl.registerAction("cardComment.list", {
    access: "read",
    description: "List comments on a card",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "GET",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/comments`,
      );
    },
  });

  rl.registerAction("cardComment.delete", {
    access: "write",
    description: "Delete a comment",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
        commentId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "DELETE",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/comments/${pathSegment(p.commentId)}`,
      );
    },
  });

  // ── Checklist ───────────────────────────────────────

  rl.registerAction("checklist.create", {
    access: "write",
    description: "Create a checklist on a card",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
        title: t.String(),
        items: t.Optional(t.Array(t.Unknown(), { description: "Array of item titles" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "POST",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/checklists`,
        { title: p.title, items: p.items },
      );
    },
  });

  rl.registerAction("checklist.get", {
    access: "read",
    description: "Get a checklist",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
        checklistId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "GET",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/checklists/${pathSegment(p.checklistId)}`,
      );
    },
  });

  rl.registerAction("checklist.list", {
    access: "read",
    description: "List checklists on a card",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "GET",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/checklists`,
      );
    },
  });

  rl.registerAction("checklist.delete", {
    access: "write",
    description: "Delete a checklist",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
        checklistId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "DELETE",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/checklists/${pathSegment(p.checklistId)}`,
      );
    },
  });

  // ── Checklist Item ──────────────────────────────────

  rl.registerAction("checklistItem.get", {
    access: "read",
    description: "Get a checklist item",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
        checklistId: t.String(),
        itemId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "GET",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/checklists/${pathSegment(p.checklistId)}/items/${pathSegment(p.itemId)}`,
      );
    },
  });

  rl.registerAction("checklistItem.update", {
    access: "write",
    description: "Update a checklist item",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
        checklistId: t.String(),
        itemId: t.String(),
        data: t.Record(t.String(), t.Unknown()),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "PUT",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/checklists/${pathSegment(p.checklistId)}/items/${pathSegment(p.itemId)}`,
        p.data as Record<string, unknown>,
      );
    },
  });

  rl.registerAction("checklistItem.delete", {
    access: "write",
    description: "Delete a checklist item",
    inputSchema: t.Object(
      {
        boardId: t.String(),
        cardId: t.String(),
        checklistId: t.String(),
        itemId: t.String(),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const p = input as Record<string, unknown>;
      return api(
        ctx,
        "DELETE",
        `boards/${pathSegment(p.boardId)}/cards/${pathSegment(p.cardId)}/checklists/${pathSegment(p.checklistId)}/items/${pathSegment(p.itemId)}`,
      );
    },
  });
}
