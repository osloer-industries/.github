# Changelog

## [0.1.21](https://github.com/osloer-industries/.github/compare/v0.1.20...v0.1.21) (2027-01-02)


### Features

* **agents:** add an issue, label, assignment and status standard to the org block ([#102](https://github.com/osloer-industries/.github/issues/102)) ([17d133f](https://github.com/osloer-industries/.github/commit/17d133f1bb1b2ff63f9f58ed38bb2efb46c54163))

## [0.1.20](https://github.com/osloer-industries/.github/compare/v0.1.19...v0.1.20) (2026-12-28)


### Features

* **adr:** add org ADR standard and reusable adr-lint workflow ([#105](https://github.com/osloer-industries/.github/issues/105)) ([81bff01](https://github.com/osloer-industries/.github/commit/81bff011eafab9ddb5b3d7a39b0c357468abbb7f))
* org PR template and ## Why description gate ([#112](https://github.com/osloer-industries/.github/issues/112)) ([9cf633f](https://github.com/osloer-industries/.github/commit/9cf633fc44848982e1a537cba7cbab3c488c568c))

## [0.1.19](https://github.com/osloer-industries/.github/compare/v0.1.18...v0.1.19) (2026-12-24)


### Bug Fixes

* **auto-merge:** allow GitHub-signed web-flow committer for Dependabot commits ([#100](https://github.com/osloer-industries/.github/issues/100)) ([400a851](https://github.com/osloer-industries/.github/commit/400a851de326cd62d45188eea40bdde201e41ec3))

## [0.1.18](https://github.com/osloer-industries/.github/compare/v0.1.17...v0.1.18) (2026-12-23)


### Bug Fixes

* **sonar:** only fail when latest PR compute-engine task failed ([#97](https://github.com/osloer-industries/.github/issues/97)) ([6cdf936](https://github.com/osloer-industries/.github/commit/6cdf93667318a8dff25a85b5cd3bb4312d70eebd))

## [0.1.17](https://github.com/osloer-industries/.github/compare/v0.1.16...v0.1.17) (2026-12-17)


### Bug Fixes

* **ci-passed:** fleet-adoption skip tolerance and release auto-merge approval ([#91](https://github.com/osloer-industries/.github/issues/91)) ([2ddb22f](https://github.com/osloer-industries/.github/commit/2ddb22fa5f3267052060bee206bbd574f9d7ef10))

## [0.1.16](https://github.com/osloer-industries/.github/compare/v0.1.15...v0.1.16) (2026-12-14)


### Bug Fixes

* auto-merge grouped Dependabot PRs via updated-dependencies-json ([#78](https://github.com/osloer-industries/.github/issues/78)) ([4ddfcfd](https://github.com/osloer-industries/.github/commit/4ddfcfdd761dd1c964ec5ade4fd7ffab2368dd5d))
* **auto-merge:** gate osloer-reviewer key behind main-only environment ([#83](https://github.com/osloer-industries/.github/issues/83)) ([1f14dec](https://github.com/osloer-industries/.github/commit/1f14decc8f5c206198031e385001c3cca63618a5))

## [0.1.15](https://github.com/osloer-industries/.github/compare/v0.1.14...v0.1.15) (2026-12-11)


### Features

* add reusable agent file guard (ADR 0010) ([#84](https://github.com/osloer-industries/.github/issues/84)) ([ae3f7c2](https://github.com/osloer-industries/.github/commit/ae3f7c2471a09ad4ae20274d293798af06cb000c))

## [0.1.14](https://github.com/osloer-industries/.github/compare/v0.1.13...v0.1.14) (2026-12-05)


### Features

* **auto-merge:** trusted-human PRs (tn819) after osloer-reviewer + ci-passed ([#76](https://github.com/osloer-industries/.github/issues/76)) ([f69836a](https://github.com/osloer-industries/.github/commit/f69836af8341ade21fb543ba9c9e1ff35924b92d))


### Bug Fixes

* **auto-merge:** preflight reject tampered Dependabot commit signatures ([#75](https://github.com/osloer-industries/.github/issues/75)) ([ecf0d61](https://github.com/osloer-industries/.github/commit/ecf0d61f7c71288f96a86aa90e572299b516cc13))

## [0.1.13](https://github.com/osloer-industries/.github/compare/v0.1.12...v0.1.13) (2026-12-02)


### Features

* add merge queue (merge_group) support for ci-passed ([#65](https://github.com/osloer-industries/.github/issues/65)) ([0a62aae](https://github.com/osloer-industries/.github/commit/0a62aaef97a4cc9023f88d44adb5b3aa031f8727))
* **auto-merge:** fleet safety preflight, disable-auto, and release gates ([#58](https://github.com/osloer-industries/.github/issues/58)) ([4060658](https://github.com/osloer-industries/.github/commit/40606588d6e7bfc7900fdc884da42151d760d545))

## [0.1.12](https://github.com/osloer-industries/.github/compare/v0.1.11...v0.1.12) (2026-12-01)


### Bug Fixes

* **auto-merge:** stop prepending invalid global gh -R flag ([#70](https://github.com/osloer-industries/.github/issues/70)) ([24565c9](https://github.com/osloer-industries/.github/commit/24565c972aff96e353a55570a4be8c14bf65e54b))

## [0.1.11](https://github.com/osloer-industries/.github/compare/v0.1.10...v0.1.11) (2026-11-26)


### Bug Fixes

* **auto-merge:** pass explicit repo to gh pr review/merge ([#64](https://github.com/osloer-industries/.github/issues/64)) ([667ad75](https://github.com/osloer-industries/.github/commit/667ad758d3b6826ea30ce99cbbc160c32082a061))

## [0.1.10](https://github.com/osloer-industries/.github/compare/v0.1.9...v0.1.10) (2026-11-24)


### Features

* add SonarCloud zero open issues reusable workflow ([#11](https://github.com/osloer-industries/.github/issues/11)) ([b62b079](https://github.com/osloer-industries/.github/commit/b62b0798a56e1fe7d5fd5535d59567f3d2974644))
* allow pull-request-only jobs skipped off pull_request in ci-passed gate ([b82b7c4](https://github.com/osloer-industries/.github/commit/b82b7c49cf6154802d337dba00f19335f943a666))
* **auto-merge:** low-risk auto-merge and ci-passed aggregate gate ([#25](https://github.com/osloer-industries/.github/issues/25)) ([2a0ad81](https://github.com/osloer-industries/.github/commit/2a0ad814f5322e4f13727a8fe11b4083e60b44eb))
* **codeql:** add SARIF artifact mode for repos without Code Scanning ([71790d5](https://github.com/osloer-industries/.github/commit/71790d5d6dfef5bf7caccc63678c09d3bae9097d))
* cut Actions minutes — ci-paths-scope, composite ci-passed gate ([#61](https://github.com/osloer-industries/.github/issues/61)) ([cfc57f3](https://github.com/osloer-industries/.github/commit/cfc57f3f7bacd42b9d716956794c24a6323935f1))
* **dependency-review:** OSV-Scanner PR gate for private repos ([#47](https://github.com/osloer-industries/.github/issues/47)) ([3ea4c4b](https://github.com/osloer-industries/.github/commit/3ea4c4bc69c0cb9c251e87aaca17faf469aa4968))
* mutation-changed reusable and fleet migration gaps ([7fc4e6c](https://github.com/osloer-industries/.github/commit/7fc4e6c38f0a7822bebd1c498bdc0df24c6d892d)), closes [#12](https://github.com/osloer-industries/.github/issues/12) [#13](https://github.com/osloer-industries/.github/issues/13)
* org reusable workflow-security (actionlint + zizmor, no Python) ([#6](https://github.com/osloer-industries/.github/issues/6)) ([43cd5bb](https://github.com/osloer-industries/.github/commit/43cd5bb5596d8f80c73537bd3dab29b4d8a95ade))
* org reusable workflows for TypeScript CI and governance ([#2](https://github.com/osloer-industries/.github/issues/2)) ([3c84a70](https://github.com/osloer-industries/.github/commit/3c84a702b48ef8e88b0c696e1621d4e040d3a7bb))
* package-manager input (npm | bun) for Node reusables ([#40](https://github.com/osloer-industries/.github/issues/40)) ([26a5aaf](https://github.com/osloer-industries/.github/commit/26a5aaf85ee06da907388f069befd2e32cc40e60))
* **release:** semver tags from v0.1.0 with Release Please ([1567c69](https://github.com/osloer-industries/.github/commit/1567c69b13037b3370e6b583e6d6f220182495db))
* reusable AGENTS.md lint gate for fleet desloppify ([#44](https://github.com/osloer-industries/.github/issues/44)) ([ef88323](https://github.com/osloer-industries/.github/commit/ef88323a9f2a72a17de8d5245239758610b575b1))


### Bug Fixes

* **codeql:** correct SARIF gate resolution and add CI coverage ([fa4c246](https://github.com/osloer-industries/.github/commit/fa4c2460f92ddd78184950546c0742abeb93d149))
* **codeql:** inline SARIF gate for external reusable callers ([e3961f1](https://github.com/osloer-industries/.github/commit/e3961f13d7c2d28ad5306f200c21374274c6dd36))
* **codeql:** set persist-credentials false on standards checkout ([0a8ce50](https://github.com/osloer-industries/.github/commit/0a8ce500c7da88afd0f1b8678e5555b8206f1efc))
* **codeql:** use source-root instead of invalid init paths input ([a13ca88](https://github.com/osloer-industries/.github/commit/a13ca8823048050f77a149ee48ba335efac809af))
* **dependency-review:** grant security-events for nested OSV reusable ([#51](https://github.com/osloer-industries/.github/issues/51)) ([d8eb55c](https://github.com/osloer-industries/.github/commit/d8eb55c7e4ff6f7828ff671448b70fb86deb1cd1))
* **dependency-review:** one gate check name on caller PRs ([#53](https://github.com/osloer-industries/.github/issues/53)) ([fcf9249](https://github.com/osloer-industries/.github/commit/fcf92492f6201525e419d6080180c215372cd0ea))
* forward JOB_WORKFLOW_SHA via step output for checkout ([3cf442f](https://github.com/osloer-industries/.github/commit/3cf442fa4c53594b1e71627a1c3104ef8ddbfe49))
* inline zizmor threshold validator for cross-repo reusables ([d4865a4](https://github.com/osloer-industries/.github/commit/d4865a4b2c70c8433188f5200beac104b1c7fe86))
* limit ci-passed push skip tolerance to single Sonar job id ([02c1f9e](https://github.com/osloer-industries/.github/commit/02c1f9ec20994bb4ef9a7b8433ffd5e818c12654))
* **release-please:** request workflows write on release app tokens ([baa194a](https://github.com/osloer-industries/.github/commit/baa194a49de2e72e9fb485a0bd260fcfdd39a2f7))
* **release-please:** request workflows write on release app tokens ([1361abd](https://github.com/osloer-industries/.github/commit/1361abd4d5ceb6b9f108459e6021b49a28b08385))
* **release:** branch reusable release job without caller event_name ([154575e](https://github.com/osloer-industries/.github/commit/154575ef82d94c6b86e30a9b2f02a0048c21bade))
* **release:** mint osloer-reviewer app token for Release Please ([577c384](https://github.com/osloer-industries/.github/commit/577c3842a2855769aa82ec36f9698876374e0758))
* **release:** pass actionlint and zizmor for org release automation ([c8d6d10](https://github.com/osloer-industries/.github/commit/c8d6d107d57271a11dabaa0761022f5d0c09296b))
* resolve vendored script pin via job.workflow_sha ([87d0a87](https://github.com/osloer-industries/.github/commit/87d0a87256339e4bc7da71ce86913442f00f11b1))
* **reusables:** checkout scripts at job.workflow_sha ([1faeb05](https://github.com/osloer-industries/.github/commit/1faeb059834494bd9d4d22ff9b7240e95ad77172))
* same-repo relative path for reusables smoke caller ([7b102de](https://github.com/osloer-industries/.github/commit/7b102de125379bfae2771052569ea8a88f271c87))
* **smoke:** avoid zizmor template injection in error message ([65dc7ba](https://github.com/osloer-industries/.github/commit/65dc7ba5e001dc552cada5a8d2aa88be7f425638))
* **sonar:** HTTPS actionlint download and materialize CodeQL vulnerable fixture ([#43](https://github.com/osloer-industries/.github/issues/43)) ([4add839](https://github.com/osloer-industries/.github/commit/4add839ab564c6f62a86f768cf127732f0bf8e45))
* use fully qualified reusable smoke caller ref ([0a551a1](https://github.com/osloer-industries/.github/commit/0a551a11747dece5fa785f2f681ffe8b93ff9c80))
* use JOB_WORKFLOW_SHA for script sparse-checkout ([e74ba09](https://github.com/osloer-industries/.github/commit/e74ba09ee8a9f6e99e1e538c06b21b2bd96136ab))

## [0.1.8](https://github.com/osloer-industries/.github/compare/v0.1.7...v0.1.8) (2026-11-20)


### Bug Fixes

* **sonar:** HTTPS actionlint download and materialize CodeQL vulnerable fixture ([#43](https://github.com/osloer-industries/.github/issues/43)) ([4add839](https://github.com/osloer-industries/.github/commit/4add839ab564c6f62a86f768cf127732f0bf8e45))

## [0.1.7](https://github.com/osloer-industries/.github/compare/v0.1.6...v0.1.7) (2026-11-18)


### Bug Fixes

* **dependency-review:** one gate check name on caller PRs ([#53](https://github.com/osloer-industries/.github/issues/53)) ([fcf9249](https://github.com/osloer-industries/.github/commit/fcf92492f6201525e419d6080180c215372cd0ea))

## [0.1.6](https://github.com/osloer-industries/.github/compare/v0.1.5...v0.1.6) (2026-11-18)


### Bug Fixes

* **dependency-review:** grant security-events for nested OSV reusable ([#51](https://github.com/osloer-industries/.github/issues/51)) ([d8eb55c](https://github.com/osloer-industries/.github/commit/d8eb55c7e4ff6f7828ff671448b70fb86deb1cd1))

## [0.1.5](https://github.com/osloer-industries/.github/compare/v0.1.4...v0.1.5) (2026-11-17)


### Features

* **dependency-review:** OSV-Scanner PR gate for private repos ([#47](https://github.com/osloer-industries/.github/issues/47)) ([3ea4c4b](https://github.com/osloer-industries/.github/commit/3ea4c4bc69c0cb9c251e87aaca17faf469aa4968))

## [0.1.4](https://github.com/osloer-industries/.github/compare/v0.1.3...v0.1.4) (2026-11-16)


### Features

* reusable AGENTS.md lint gate for fleet desloppify ([#44](https://github.com/osloer-industries/.github/issues/44)) ([ef88323](https://github.com/osloer-industries/.github/commit/ef88323a9f2a72a17de8d5245239758610b575b1))

## [0.1.3](https://github.com/osloer-industries/.github/compare/v0.1.2...v0.1.3) (2026-11-16)


### Features

* allow pull-request-only jobs skipped off pull_request in ci-passed gate ([b82b7c4](https://github.com/osloer-industries/.github/commit/b82b7c49cf6154802d337dba00f19335f943a666))
* package-manager input (npm | bun) for Node reusables ([#40](https://github.com/osloer-industries/.github/issues/40)) ([26a5aaf](https://github.com/osloer-industries/.github/commit/26a5aaf85ee06da907388f069befd2e32cc40e60))


### Bug Fixes

* limit ci-passed push skip tolerance to single Sonar job id ([02c1f9e](https://github.com/osloer-industries/.github/commit/02c1f9ec20994bb4ef9a7b8433ffd5e818c12654))

## [0.1.2](https://github.com/osloer-industries/.github/compare/v0.1.1...v0.1.2) (2026-11-14)


### Features

* **auto-merge:** low-risk auto-merge and ci-passed aggregate gate ([#25](https://github.com/osloer-industries/.github/issues/25)) ([2a0ad81](https://github.com/osloer-industries/.github/commit/2a0ad814f5322e4f13727a8fe11b4083e60b44eb))

## [0.1.1](https://github.com/osloer-industries/.github/compare/v0.1.0...v0.1.1) (2026-11-14)


### Bug Fixes

* **release-please:** request workflows write on release app tokens ([baa194a](https://github.com/osloer-industries/.github/commit/baa194a49de2e72e9fb485a0bd260fcfdd39a2f7))
* **release-please:** request workflows write on release app tokens ([1361abd](https://github.com/osloer-industries/.github/commit/1361abd4d5ceb6b9f108459e6021b49a28b08385))

## 0.1.0 (2026-11-14)


### Features

* add SonarCloud zero open issues reusable workflow ([#11](https://github.com/osloer-industries/.github/issues/11)) ([b62b079](https://github.com/osloer-industries/.github/commit/b62b0798a56e1fe7d5fd5535d59567f3d2974644))
* **codeql:** add SARIF artifact mode for repos without Code Scanning ([71790d5](https://github.com/osloer-industries/.github/commit/71790d5d6dfef5bf7caccc63678c09d3bae9097d))
* mutation-changed reusable and fleet migration gaps ([7fc4e6c](https://github.com/osloer-industries/.github/commit/7fc4e6c38f0a7822bebd1c498bdc0df24c6d892d)), closes [#12](https://github.com/osloer-industries/.github/issues/12) [#13](https://github.com/osloer-industries/.github/issues/13)
* org reusable workflow-security (actionlint + zizmor, no Python) ([#6](https://github.com/osloer-industries/.github/issues/6)) ([43cd5bb](https://github.com/osloer-industries/.github/commit/43cd5bb5596d8f80c73537bd3dab29b4d8a95ade))
* org reusable workflows for TypeScript CI and governance ([#2](https://github.com/osloer-industries/.github/issues/2)) ([3c84a70](https://github.com/osloer-industries/.github/commit/3c84a702b48ef8e88b0c696e1621d4e040d3a7bb))
* **release:** semver tags from v0.1.0 with Release Please ([1567c69](https://github.com/osloer-industries/.github/commit/1567c69b13037b3370e6b583e6d6f220182495db))


### Bug Fixes

* **codeql:** correct SARIF gate resolution and add CI coverage ([fa4c246](https://github.com/osloer-industries/.github/commit/fa4c2460f92ddd78184950546c0742abeb93d149))
* **codeql:** inline SARIF gate for external reusable callers ([e3961f1](https://github.com/osloer-industries/.github/commit/e3961f13d7c2d28ad5306f200c21374274c6dd36))
* **codeql:** set persist-credentials false on standards checkout ([0a8ce50](https://github.com/osloer-industries/.github/commit/0a8ce500c7da88afd0f1b8678e5555b8206f1efc))
* **codeql:** use source-root instead of invalid init paths input ([a13ca88](https://github.com/osloer-industries/.github/commit/a13ca8823048050f77a149ee48ba335efac809af))
* forward JOB_WORKFLOW_SHA via step output for checkout ([3cf442f](https://github.com/osloer-industries/.github/commit/3cf442fa4c53594b1e71627a1c3104ef8ddbfe49))
* inline zizmor threshold validator for cross-repo reusables ([d4865a4](https://github.com/osloer-industries/.github/commit/d4865a4b2c70c8433188f5200beac104b1c7fe86))
* **release:** branch reusable release job without caller event_name ([154575e](https://github.com/osloer-industries/.github/commit/154575ef82d94c6b86e30a9b2f02a0048c21bade))
* **release:** mint osloer-reviewer app token for Release Please ([577c384](https://github.com/osloer-industries/.github/commit/577c3842a2855769aa82ec36f9698876374e0758))
* **release:** pass actionlint and zizmor for org release automation ([c8d6d10](https://github.com/osloer-industries/.github/commit/c8d6d107d57271a11dabaa0761022f5d0c09296b))
* resolve vendored script pin via job.workflow_sha ([87d0a87](https://github.com/osloer-industries/.github/commit/87d0a87256339e4bc7da71ce86913442f00f11b1))
* **reusables:** checkout scripts at job.workflow_sha ([1faeb05](https://github.com/osloer-industries/.github/commit/1faeb059834494bd9d4d22ff9b7240e95ad77172))
* same-repo relative path for reusables smoke caller ([7b102de](https://github.com/osloer-industries/.github/commit/7b102de125379bfae2771052569ea8a88f271c87))
* **smoke:** avoid zizmor template injection in error message ([65dc7ba](https://github.com/osloer-industries/.github/commit/65dc7ba5e001dc552cada5a8d2aa88be7f425638))
* use fully qualified reusable smoke caller ref ([0a551a1](https://github.com/osloer-industries/.github/commit/0a551a11747dece5fa785f2f681ffe8b93ff9c80))
* use JOB_WORKFLOW_SHA for script sparse-checkout ([e74ba09](https://github.com/osloer-industries/.github/commit/e74ba09ee8a9f6e99e1e538c06b21b2bd96136ab))
