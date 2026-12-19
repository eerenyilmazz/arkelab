import js from "@eslint/js";
import globals from "globals";
import react from "eslint-plugin-react";

export default [
  { ignores: ["dist/**", "vendor/**", "native/**", "apps/**", "node_modules/**", ".test-artifacts/**", "release/**", "out/**", "tests/legacy-smoke/**"] },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs,jsx}"],
    plugins: { react },
    languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } }, globals: { ...globals.browser, ...globals.node } },
    rules: { "react/jsx-uses-vars": "error", "react/jsx-uses-react": "error" },
  },
  {
    rules: {
      // `catch {}` is used on purpose for optional reads.
      "no-empty": ["error", { allowEmptyCatch: true }],
      // Terminal output handling matches ANSI control characters on purpose.
      "no-control-regex": "off",
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none", ignoreRestSiblings: true }],
    },
  },
  {
    files: ["**/*.cjs"],
    languageOptions: { ecmaVersion: "latest", sourceType: "commonjs", globals: { ...globals.node } },
  },
];
