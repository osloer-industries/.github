import type { KnipConfig } from "knip";

const config: KnipConfig = {
  "dependency-cruiser": true,
  markdownlint: true,
  entry: ["scripts/**/*.ts", "actions/**/*.ts"],
  project: ["scripts/**/*.ts", "actions/**/*.ts"],
};

export default config;