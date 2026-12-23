import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const config = [
  ...coreWebVitals,
  ...typescript,
  { ignores: [".next/**", "public/**", "drizzle/**", "next-env.d.ts", "test-results/**", "playwright-report/**"] },
  { rules: { "@next/next/no-img-element": "off", "@next/next/no-html-link-for-pages": "off", "@typescript-eslint/no-unused-vars": ["error", { varsIgnorePattern: "^_" }] } },
];

export default config;
