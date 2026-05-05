module.exports = {
  root: true,
  env: {
    node: true,
    es2021: true,
  },
  parser: "@typescript-eslint/parser",
  parserOptions: {
    ecmaVersion: "latest",
    sourceType: "module",
  },
  rules: {
    camelcase: [
      "error",
      {
        properties: "never",
        ignoreDestructuring: true,
        ignoreImports: true,
      },
    ],
    eqeqeq: ["error", "always"],
    "no-var": "error",
  },
};
