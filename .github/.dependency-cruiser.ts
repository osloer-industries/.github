// Module graph gate for org CI scripts (TypeScript >=7.1 native parser).
import type { IConfiguration } from "dependency-cruiser";

const config: IConfiguration = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "Break the import cycle by extracting shared types or depending inward.",
      from: {},
      to: { circular: true },
    },
    {
      name: "not-to-unresolvable",
      severity: "error",
      comment: "Fix the import path or add the dependency; unresolvable edges hide broken builds.",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-orphans",
      severity: "warn",
      comment: "Remove unused modules or wire them into the graph from an entrypoint or test.",
      from: { orphan: true, pathNot: ["\\.test\\.ts$", "\\.d\\.m?ts$"] },
      to: {},
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
    doNotFollow: { path: "node_modules" },
  },
};

export default config;