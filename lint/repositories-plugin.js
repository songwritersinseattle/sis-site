// Oxlint JS plugin (https://oxc.rs/docs/guide/usage/linter/js-plugins.html).
//
// Queries and writes live in app/lib/repositories/, one file per table. A query
// built anywhere else is one the next change to that table won't find. See
// agent-docs/drizzle.md ("Repositories").
//
// A lint rule sees names, not types, so this goes by what a database handle is
// called: `db`, `dbOrTx` or `tx`.

const HANDLES = new Set(["db", "dbOrTx", "tx"]);
const BUILDERS = new Set([
  "$count",
  "$with",
  "delete",
  "execute",
  "insert",
  "query",
  "select",
  "selectDistinct",
  "selectDistinctOn",
  "update",
  "with",
]);

const noQueriesOutsideRepositories = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Query the database from app/lib/repositories/, not elsewhere.",
    },
  },
  create(context) {
    return {
      // The member access rather than the call, so `db.query.user.findFirst`
      // is caught too.
      MemberExpression(node) {
        if (
          node.computed ||
          node.object.type !== "Identifier" ||
          !HANDLES.has(node.object.name) ||
          node.property.type !== "Identifier" ||
          !BUILDERS.has(node.property.name)
        ) {
          return;
        }
        context.report({
          node,
          message:
            "Don't query the database outside app/lib/repositories/. Call a " +
            "repository function, adding one to the table's file if needed. " +
            "See agent-docs/drizzle.md.",
        });
      },
    };
  },
};

export default {
  meta: { name: "repositories" },
  rules: { "no-queries-outside": noQueriesOutsideRepositories },
};
