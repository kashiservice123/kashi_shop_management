// Next 16 ships flat configs, so no compatibility layer is needed
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // API payloads are typed at the server boundary; short-circuit actions are used in handlers
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-expressions": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true }],
      "@next/next/no-img-element": "off",
      // React Compiler checks that came with Next 16. The app does not use the compiler, and the
      // flagged patterns (three.js objects changed in useFrame, "now" read while drawing a list,
      // loading saved choices in an effect) behave correctly, so they stay visible as warnings.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/refs": "warn",
    },
  },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
