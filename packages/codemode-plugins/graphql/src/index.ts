import {
  type ActionContext,
  credentialJson,
  graphqlFailed,
  type CodemodePluginAPI,
} from "@shiftlabs/codemode";
import { endpoint, graphqlCredential, publicHeaders } from "./credentials.js";
import * as t from "typebox";

/** One GraphQL request to the configured endpoint; `errors` in the answer is a failure. */
async function gql(
  ctx: ActionContext,
  body: Record<string, unknown>,
): Promise<unknown> {
  const config = ctx.connection.config;
  const answer = await credentialJson<{ data?: unknown; errors?: unknown }>(
    ctx,
    graphqlCredential,
    "graphql",
    {
      target: "api",
      path: endpoint(config).path,
      method: "POST",
      json: body,
      headers: publicHeaders(config),
    },
  );
  if (answer.errors) throw graphqlFailed("graphql", answer.errors);
  return answer.data;
}

export default function graphql(rl: CodemodePluginAPI) {
  rl.setName("graphql");
  rl.setVersion("0.1.0");
  rl.setCredential(graphqlCredential);

  rl.setConnectionSchema({
    endpoint: {
      type: "string",
      required: true,
      description:
        "GraphQL endpoint URL: https, or http on this machine or through a network that secures it",
      env: "GRAPHQL_ENDPOINT",
    },
    headerAuth: {
      type: "string",
      required: false,
      description: "Authorization header value (e.g. 'Bearer xxx')",
      env: "GRAPHQL_AUTH_HEADER",
    },
    headers: {
      type: "object",
      required: false,
      description:
        "Additional public headers as key-value pairs; a secret belongs in headerAuth",
    },
  });

  rl.registerAction("query", {
    access: "write",
    description: "Execute a GraphQL query",
    inputSchema: t.Object(
      {
        query: t.String({ description: "GraphQL query or mutation string" }),
        variables: t.Optional(t.Record(t.String(), t.Unknown(), { description: "Query variables" })),
        operationName: t.Optional(t.String({ description: "Operation name (if query contains multiple)" })),
      },
      { additionalProperties: false },
    ),
    async execute(input, ctx) {
      const { query, variables, operationName } = input as Record<
        string,
        unknown
      >;
      const body: Record<string, unknown> = { query };
      if (variables) body.variables = variables;
      if (operationName) body.operationName = operationName;
      return gql(ctx, body);
    },
  });

  rl.registerAction("introspect", {
    access: "read",
    description: "Run an introspection query to get the schema",
    async execute(_input, ctx) {
      const introspectionQuery = `{
        __schema {
          types { name kind description fields { name type { name kind ofType { name kind } } } }
          queryType { name }
          mutationType { name }
          subscriptionType { name }
        }
      }`;

      return gql(ctx, { query: introspectionQuery });
    },
  });
}
