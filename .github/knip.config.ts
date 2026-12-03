import type { KnipConfig } from "knip";

const config: KnipConfig = {
  "dependency-cruiser": true,
  ignoreDependencies: ["markdownlint-cli2", "lefthook"],
  entry: ["scripts/**/*.ts", "actions/**/*.ts"],
  project: ["scripts/**/*.ts", "actions/**/*.ts"],
};

export default config;