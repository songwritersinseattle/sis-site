// Oxlint JS plugin (https://oxc.rs/docs/guide/usage/linter/js-plugins.html).
//
// Routes and lib code ask what a user may do through abilities
// (app/lib/abilities.ts), never by looking at which roles they hold. A role
// check somewhere else would grant access that the ability, and the tests
// that pin it, know nothing about. See agent-docs/authorization.md.

const ROLE_LOOKUPS = new Set(["includes", "some", "indexOf", "find"]);

/** `roles`, `user.roles`, `user?.roles`, and either with a `?? []` fallback. */
function isRoleList(node) {
  if (!node) return false;
  switch (node.type) {
    case "Identifier":
      return node.name === "roles";
    case "MemberExpression":
      return (
        !node.computed &&
        node.property.type === "Identifier" &&
        node.property.name === "roles"
      );
    case "ChainExpression":
      return isRoleList(node.expression);
    case "LogicalExpression":
      return isRoleList(node.left);
    case "ParenthesizedExpression":
    case "TSNonNullExpression":
    case "TSAsExpression":
      return isRoleList(node.expression);
    default:
      return false;
  }
}

const noRoleChecks = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Check abilities (app/lib/abilities.ts), not which roles a user holds.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee =
          node.callee.type === "ChainExpression"
            ? node.callee.expression
            : node.callee;
        if (
          callee.type !== "MemberExpression" ||
          callee.computed ||
          callee.property.type !== "Identifier" ||
          !ROLE_LOOKUPS.has(callee.property.name) ||
          !isRoleList(callee.object)
        ) {
          return;
        }
        context.report({
          node,
          message:
            "Don't check roles outside app/lib/abilities.ts. Ask an ability " +
            '(`ability.canAll("manage", "Banner")`, `ability.canOne(...)`) so the ' +
            "rule lives in one place. See agent-docs/authorization.md.",
        });
      },
    };
  },
};

export default {
  meta: { name: "authorization" },
  rules: { "no-role-checks": noRoleChecks },
};
