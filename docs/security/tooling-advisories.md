# Tooling advisory register

Owner: repository maintainer **Micha0371**. Last assessed: **2026-12-19, scheduled review** on main `3fc76c7`; the review before it is the 2026-12-14 pre-build reassessment on main `dffbce3` (I-c Task 19b, B6). Current disposition and limits are below; earlier assessments remain dated evidence. Next review: **2027-01-01**, the policy's monthly trigger (proposed; the earlier "at the latest 2026-12-26" was set while I-c Task 20 was still pending), or sooner on any dependency/server-import change, any new, revised or withdrawn advisory affecting the tree, and at sign-off. The deletion Edge graph is also re-checked before any redeploy of the function.

## Scheduled review 2026-12-19

**Why:** the review date set on 2026-12-13 and 2026-12-14 (at the latest 2026-12-26). It covers the app lockfile and the deletion Edge graph (the KAN-276 acceptance).

**Baseline unchanged:** `pantry-flow/package-lock.json` and `package.json` are identical between `dffbce3` and `3fc76c7`. The committed lockfile's SHA-256 is still `37ef48da788a6fe24424f64df0ce41e31946688afd1716083332d388fc2945b7`; the Windows working copy hashes differently because of CRLF line endings. The function folder `pantry-flow/supabase/functions/delete-account/` is also unchanged since `dffbce3`. So the 2026-12-14 bundle check still stands, and no export was run.

**Audit:** `npm audit --package-lock-only --json` (Node 26.10.0, npm 11.18.0, 2026-12-19 00:47Z) on `3fc76c7`: **25 moderate, zero critical/high/low**, the same count and the same five direct advisory objects as on 2026-12-14: glob GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g; minimatch GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4.
- **Revised advisory:** the range of glob GHSA-3g3m-2fjr-6pw4 now reads `>=9.0.0 <13.0.7`, down from `>=9.0.0 <=14.0.1` in the "Scheduled review 2026-12-01" section (run on 2026-11-30). The hoisted glob 13.0.7 is therefore outside that one advisory and is still flagged by the other two. Only the seven nested 10.5.0 copies under Jest stay in its range. This changes no exposure.
- **Installed versions:**
  - glob 13.0.7 (top level), 10.5.0 (seven nested copies under Jest), 7.2.3 (top-level `test-exclude`, out of range);
  - minimatch 10.2.6 (top level), 9.0.9 (seven nested copies), 11.0.13 (four copies under the ESLint tooling, out of range), 3.1.5 (out of range).
- **Tool warning:** npm reports `--use-system-ca` as an unknown npm config (it is a Node option); the audit ran without it.

**Upstream** (registry, 2026-12-19): no fix has been adopted yet.

| Package | Latest | Still requires |
| --- | --- | --- |
| `jest-config`, `@jest/reporters` | 30.5.2 | `glob` `^13.0.6` (same for `test-exclude` 8.0.0, which `c8` uses through `^8.0.0`) |
| `@expo/fingerprint` | 0.22.0 | `minimatch` `^10.2.6` |
| `@sentry/react-native` | 8.40.1 | `@sentry/bundler-plugins` pinned to 10.78.2 |

The standalone `@sentry/bundler-plugins` 11.28.0 requires `glob` `^14.0.6`, outside all three glob ranges, but no SDK release uses it. The latest `glob` is 15.0.8 and `minimatch` 11.0.18; reaching them still needs cross-major overrides.

**Deletion Edge graph:** Deno 2.1.4 ran on a copy of the function folder outside any `package.json` or `node_modules`, with `DENO_DIR` set to a new empty folder:
- the binary was the official Windows zip; its SHA-256 `d85abec3…aa10` equals the published sum and the 2026-12-13 value;
- the command was `deno info --lock=<scratch> --config deno.json index.ts`;
- it resolves the **same 10 packages** as on 2026-12-13: `@supabase/supabase-js` and its five sub-clients (2.119.0), `@supabase/phoenix` 0.4.5, `tslib` 2.8.1, `iceberg-js` 0.8.1 and `jose` 6.2.16;
- all 10 integrity hashes in the lock it wrote (kept outside the repository) equal `pantry-flow/package-lock.json` at `3fc76c7`.

`iceberg-js` `^0.8.1` still matches only 0.8.1 (published: up to 0.8.1, then 1.0.0). An OSV batch query (2026-12-19 01:50 local time) returned **no entries** for any of the 10 versions.

**Disposition (proposed):**
- **Tooling acceptance renewed unchanged:** the glob/minimatch acceptance, with the c8 scope added on 2026-12-14, owner Micha0371, until the next review above. It does not accept a server runtime graph or authorize distribution.
- **KAN-276 graph acceptance stands:** no `deno.lock`, the 10 versions above.
- **Limits:**
  - the hosted bundle was not read, so the hosted versions remain inferred as recorded on 2026-12-13;
  - no hosted Edge qualification is claimed, and no deploy is authorized.

## Pre-build reassessment 2026-12-14 (I-c Task 19b, B6)

**Why:** the app lockfile changed after the 2026-12-12 review, through the KAN-284 Sonar check (`f421310`) and the KAN-283 coverage tooling (`af5de7d`). The register and the beta checklist (B6) ask for a reassessment on any lockfile change before the release-candidate build. This section is that pre-build reassessment; a further lockfile change before the build needs another.

**Dependency diff `423f2b0` to `dffbce3`** (`packages` of `pantry-flow/package-lock.json`): **98 entries added, none removed, no version changed.** All 98 carry `dev: true`, so none reaches the release bundle, and none has an install script. The direct additions are five exact-pinned dev dependencies: `eslint` 10.17.0, `eslint-plugin-sonarjs` 4.2.3, `@typescript-eslint/parser` 8.75.0, `globals` 17.15.0 and `c8` 12.0.0. `package.json` otherwise changed only in npm script entries. Lockfile SHA-256 of the committed file at `dffbce3`: `37ef48da788a6fe24424f64df0ce41e31946688afd1716083332d388fc2945b7`.

**Audit:** `npm audit --package-lock-only` (Node 26.10.0, `--use-system-ca`, 2026-12-14 05:05Z) on `dffbce3`: **25 moderate, zero critical/high/low**. These are the 24 entries of 2026-12-12 (the same audit re-run today on the `423f2b0` lockfile gives those 24) plus one: `c8`, a direct dev dependency, through its own `test-exclude` 8.0.0, which resolves the hoisted `glob` 13.0.7. The five direct advisory objects are unchanged: glob GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g; minimatch GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4. The `minimatch` 11.0.13 copies that `eslint`, `@eslint/config-array`, `@typescript-eslint/typescript-estree` and `eslint-plugin-sonarjs` bring in are outside both minimatch ranges and are not flagged. npm offers only semver-major changes as fixes (for example `c8` 9.1.0), which this review does not take.

**Disposition (proposed):** the glob/minimatch tooling acceptance of 2026-12-12 is renewed, with its scope extended to the c8 coverage tool (`npm run test:coverage`): c8 reads local coverage output and repository-supplied include/exclude configuration, with no app- or network-controlled patterns, the same exposure as Jest's `test-exclude`. Owner Micha0371, until the next review above. It does not accept a server runtime graph or authorize distribution. The deletion Edge graph is not part of this review (unchanged since the 2026-12-13 qualification; its re-check before Task 20 stands).

## Deletion Edge graph qualification 2026-12-13 (KAN-276, Q27-01)

**Deno's own resolution:** Deno 2.1.4 (the version of the CI `fast` job; official Windows build, SHA-256 equal to the published sum) ran `deno info --lock=<scratch>/deno.lock --config deno.json index.ts` on a copy of `pantry-flow/supabase/functions/delete-account/` outside any `package.json` or `node_modules`, with `DENO_DIR` set to a new empty folder, so every `npm:` package came from the registry. It resolves the same **10 packages** as the 2026-12-12 npm stand-in: `@supabase/supabase-js` and its five sub-clients `auth-js`, `functions-js`, `postgrest-js`, `realtime-js` and `storage-js` (all 2.119.0), `@supabase/phoenix` 0.4.5, `tslib` 2.8.1, `iceberg-js` 0.8.1 and `jose` 6.2.16. `@opentelemetry/api` is an optional peer of `@supabase/supabase-js`; Deno read its registry entry but did not resolve or lock it. The lock it wrote (outside the repository) has, for every package, the same integrity hash as `pantry-flow/package-lock.json` at `3cd992e`.

**Advisories:** an OSV batch query on 2026-12-13 (22:46 local time) returned no entries for any of the 10 package versions.

**Drift:** the only range that is not exact is `iceberg-js` `^0.8.1` (from `storage-js`). Its published versions at or above 0.8.0 are 0.8.0, 0.8.1 and 1.0.0, so it matches only 0.8.1 today. Supabase's documentation says the CLI bundles the function and its dependencies into an ESZip file that is loaded when the isolate starts ([architecture](https://supabase.com/docs/guides/functions/architecture)), so the graph is fixed at each deploy, not at boot; this supersedes the boot-time wording in the limits of the 2026-12-06 and 2026-12-12 entries. **Inferred, not read:** the hosted function deployed in I-c Task 16 (before 2026-12-11) most likely holds the same versions. The pins have been unchanged since `1e5ae32` (2026-12-05), every package of the graph was published before that deploy, and no other version matches any range. The hosted bundle was not read, and the inference assumes that deploy was built from a commit carrying these pins. Supabase's documentation does not say whether a deploy honours a `deno.lock`; it was not tested.

**Disposition (accepted by the owner, Micha0371, 2026-12-13):** no `deno.lock`; the graph above is accepted. This replaces the "Lock file decision (proposed)" of 2026-12-12. Mitigations:

1. The two direct imports stay exact `npm:` pins, and `pantry-flow/tests/deletion-edge-pins.test.cjs` keeps the inline versions in `adapter.ts` equal to `deno.json`.
2. The CI `fast` job keeps type-checking `index.ts` and `adapter.ts` with Deno 2.1.4.
3. Before the pause is lifted (I-c Task 20) and before every redeploy of the function, the graph is resolved again and checked against the 10 versions above, with a fresh advisory lookup; the deploy-gate checklist of the [operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md) carries this step. A changed version or a new advisory stops the deploy until this register records a new disposition.

Review: at I-c Task 20, and at the latest at the next review of this register (2026-12-26). The acceptance covers the dependency graph only; it does not qualify the hosted Edge runtime and authorizes no deploy or activation.

## Scheduled review 2026-12-12 (Q27-01, Q27-02)

**App lockfile:** unchanged in dependencies since the KAN-211 patches (#184, `21862ed`): the only lockfile/package difference on main `423f2b0` is the package's own version (0.1.3 to 0.1.4) and npm script entries. Lockfile SHA-256 of the committed file: `f5d1fadb4914b62c7aa4fa64d5ef83f731f751a35a4945e142fd7f5fa4ab89d0` (at `21862ed`: `18548d6ab9263708…`; the 2026-12-05 value `0d855386…` is that same file with CRLF line endings, as checked out on Windows). Fresh `npm audit` (Node 26.10.0, `--use-system-ca`): **24 moderate, zero critical/high/low**, the same 24 entries as after the 2026-12-05 patches (the 28 entries of that day's first audit minus the four patched packages cross-spawn, node-forge, terser and ws) and the same five direct advisory objects: glob GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g; minimatch GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4. The fix still needs `@sentry/react-native` 8.20.0, a major change outside this review.

**Disposition (proposed):** the 2026-12-05 tooling acceptance for glob/minimatch is renewed unchanged in scope (Expo fingerprint/CLI, Jest/test-exclude, Sentry bundler tooling; no app- or network-controlled patterns), owner Micha0371, until the next review above. It does not accept a server runtime graph or authorize distribution. A Sentry major upgrade is a separate, owner-approved dependency change.

**Deletion Edge graph (closes the "open for I-c" item of 2026-12-06):** the function's two imports, `@supabase/supabase-js` 2.119.0 and `jose` 6.2.16, were resolved into a throwaway npm lockfile (`npm install --package-lock-only --ignore-scripts`, 2026-12-12 19:19Z) and audited: **10 packages, 0 advisories**. The graph is `@supabase/supabase-js`, its five sub-clients (`auth-js`, `functions-js`, `postgrest-js`, `realtime-js`, `storage-js`, each pinned to exactly 2.119.0), `@supabase/phoenix` 0.4.5 and `tslib` 2.8.1 (both pinned exactly), `jose` 6.2.16 (no dependencies), and `iceberg-js` 0.8.1. The **only floating range** is `iceberg-js` `^0.8.1` (from `storage-js`; 0.8.x at boot). **Lock file decision (proposed):** no `deno.lock` for now: the graph is exact apart from one 0.x patch range in a sub-client the function does not call, and adding a lock changes the deployed function and needs its own deploy decision. Limits: Deno resolves the graph at deploy/boot time, possibly later than this lookup; an npm lockfile is a stand-in for Deno's npm resolution, not the hosted function's own graph; no hosted Edge qualification is claimed.

## Implementation reassessment 2026-12-05 (KAN-211)

**Baseline and remediation:** initial npm audit reported 28 affected package entries (one critical, one high, one low, 25 moderate). Compatible lockfile-only updates changed cross-spawn 7.0.6 to 7.1.2, all ws 7.5.13 to 7.5.14 and 8.22.2 to 8.23.1, terser 5.51.2 to 5.51.4, and node-forge 1.4.3 to 1.4.4. No root dependency range, SDK/native version, major override or forced downgrade changed. Separate clean `npm ci` completed (Node 26.10.0, npm 11.18.0). Updated lockfile SHA-256: `0d85538697fd462a3cea831f591e51f1594c65d56226bee8b0b46483d0b70260`.

**Fresh audit:** 24 moderate, zero critical/high/low. This is not the same advisory set as November despite the matching count. Current direct advisory objects are:

- glob: [cancellation bypass](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), [ignore brace expansion](https://github.com/advisories/GHSA-qxr8-q827-836c), and [absolute-ignore braces mismatch](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g).
- minimatch: [globparts amplification](https://github.com/advisories/GHSA-g3hv-75wg-m249) and [escape mismatch](https://github.com/advisories/GHSA-c859-jr93-m5j4).

**Patched exposure:** cross-spawn is reached through Expo spawn/image/package-manager tooling, React Native debugger tooling and Jest/execa/foreground-child. Its [Windows batch argument injection](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) is material on a Windows build/signing host; it was not dismissed because it is tooling. ws is used by Metro, React Native developer middleware/devtools, Expo CLI/tunnel and Jest/jsdom; the [unbounded automatic pong response](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) affects these Node peers. Neither package is an app data endpoint. [Terser source-map leakage](https://github.com/advisories/GHSA-6jpm-p5cq-9q44) affected Metro's minifier, and [forge multi-prime RSA parsing/signing](https://github.com/advisories/GHSA-w73w-hhm4-q25p) affected Expo CLI/certificate tooling; the advisory is not evidence that the Android upload key was exposed. All locked occurrences of these four packages are now patched.

**Remaining reachability and proposed disposition:** glob/minimatch remain in Expo fingerprint/CLI, Jest/test-exclude and Sentry bundler tooling. The repository supplies local source paths/configuration; no app/network-controlled glob or ignore patterns enter those tools. These findings still concern availability and file selection, so ignored paths are not a security or secret-exclusion boundary. Continue source/secret scanning and artifact checks; use trusted source/configuration on the signing host and keep development services local. No compatible patched version for every affected installed glob/minimatch major is established; do not use `audit fix --force`. Proposed time-bounded acceptance is limited to this tooling graph, owner Micha0371, until 2026-12-12 and subject to review/merge. It does not accept a future server runtime graph or authorize distribution.

**Current bundle check:** local `expo export --platform android --dump-sourcemap`, with dotenv disabled, succeeded on the updated lockfile. All 2,336 source-map sources have source contents. None belong to cross-spawn, ws, node-forge, terser, glob or minimatch. This is current production JavaScript export evidence, not an installed APK, signed AAB, hosted Edge graph, proof of general secret absence, or proof about an earlier uploaded build. No source map or artifact was published. KAN-211 remains open for final deletion server-graph and native qualification. Ignored local evidence: `pantry-flow/.verification/ib-{audit-after.json,dependency-paths.log,clean-install.log,export.log}` and `ib-export/`.


**Deletion server import graph 2026-12-06 (KAN-211 (dependency and server-import disposition), final for I-b):** the Edge function `pantry-flow/supabase/functions/delete-account/` runs on Deno and is not covered by the npm audit above. Its only external imports, pinned in its `deno.json` and written as the same exact `npm:` specifiers in `adapter.ts`, are `@supabase/supabase-js` 2.119.0 (service client) and `jose` 6.2.16 (JWKS verification). The other files (`auth.ts`, `handler.ts`, `ledger.ts`, `protocol.ts`) import only each other; the ledger calls Resend over `fetch`. The app's own `@supabase/supabase-js` is a separate range (`^2.45.4` in `package.json`). Limits: there is no `deno.lock`, so the transitive dependencies of these two packages are resolved at boot and are not pinned or audited here; the `deno.json` map is documentation, because the code uses the inline specifiers; Deno is not installed locally, so the graph was exercised only through the local Edge runtime of the integration tests, and no advisory lookup for the two versions or their transitive packages is claimed. Disposition: **open for I-c**: re-check advisories for both versions and decide on a lock file before the function is deployed to hosted; this is not a hosted Edge graph qualification.

## Scheduled review 2026-12-01 (B6)

**When:** run on 2026-11-30 (UTC 00:24), one day before the scheduled date, at the owner's request. It checks the final baseline of 2026-11-29 for new advisories and upstream fixes.

**Baseline unchanged:**
- The lockfile is the same: blob `a0eb52d` at main `86d1f1f`, as at `a546416`.
- `package.json` is unchanged, and no lockfile commit came after `a546416`.

**Audit:**
- **Environment:** Node 26.10.0, npm 11.18.0, run against the same lockfile.
- **Result: 24 moderate, zero low, high or critical.** It comes from the same two root advisories: glob GHSA-3g3m-2fjr-6pw4 (`>=9.0.0 <=14.0.1`) and minimatch GHSA-g3hv-75wg-m249 (`>=7.0.0 <11.0.1`).
- **Compared entry by entry** (name, severity, range) with the final audit of 2026-11-29: **no difference**.
- **Evidence:** ignored local files in `pantry-flow/.verification/sec01-20261130-review/` (`env.txt`, `audit.json`, `upstream.txt`).

**Upstream** (registry, 2026-11-30):
- **No change since 2026-11-29.**
- `@sentry/react-native` 8.37.0 still pins `@sentry/bundler-plugins` 10.78.0. The standalone `@sentry/bundler-plugins` 11.20.0 requires the fixed `glob` `^14.0.3`, but no SDK release uses it yet.
- `jest-config` 30.5.2, `@jest/reporters` and `test-exclude` 8.0.0 still require `glob` `^13.0.6`.
- `@expo/fingerprint` 0.22.0 still requires `minimatch` `^10.2.6`.
- The latest `glob` is 14.0.7, and the latest `minimatch` is 11.0.9. Reaching them needs cross-major overrides, which this register doesn't apply without an owner-approved dependency change.

**picomatch** GHSA-fc5q-39xc-vjpf: still withdrawn (withdrawn 2026-11-18, record updated 2026-11-19).

**Exposure:** unchanged. The paths are build time and test tooling only. The production bundle of the final reassessment contains none of the affected code, and the lockfile hasn't changed since.

**Decision (proposed; takes effect when the owner merges):** the dispositions stand unchanged. glob and minimatch stay accepted for tooling exposure, owner Micha0371.
- **Next review:** 2027-01-01, the first day of the month.
- **Earlier reassessment:** on any lockfile change before the final release-candidate build, and again at sign-off.
- **Remediation:** when `@sentry/react-native` ships with `@sentry/bundler-plugins` 11 or later, its two entries drop out with the SDK update. That update is a dependency change with its own approval.

## Final reassessment 2026-11-29 (B6)

**Why now:** the crash-reporting integration (B2, KAN-104; PRs #109 and #110) added the dependencies the interim reassessment below waited for. No further dependency change is planned before the final release-candidate build. Any later lockfile change is a trigger again.

**Audit facts:**
- **Date and commit:** 2026-11-29 (UTC 17:29), main `a546416`.
- **Lockfile:** `pantry-flow/package-lock.json`, blob `a0eb52d`.
- **Environment:** Windows, Node 26.10.0, npm 11.18.0, a fresh `npm ci --ignore-scripts` in a separate worktree, then the Expo Windows patch for the export. No certificate workaround.
- **Evidence:** ignored local files in `pantry-flow/.verification/sec01-20261129-final/` (`audit.json`, `npm-ls-all.txt`, `npm-ls-glob-minimatch.txt`, `env.txt`, `npm-ci.log`, `export.log`, `bundle-check.txt`). No tokens, DSN or registry credentials: the worktree had no `.env`.

**Lockfile change since the interim baseline `2ef4d51`** (compared package by package):
- **added: 42 packages, all from `@sentry/react-native` ~8.28.1** (the root's only new dependency). They are the SDK (`@sentry/react-native`, `core`, `react`, `browser`, `browser-utils`, `replay`, `replay-canvas`, `feedback`, `conventions`), the build-time upload tooling (`@sentry/bundler-plugins` 10.75.2, `@sentry/expo-upload-sourcemaps`, `@sentry/cli` 3.8.0 and a nested 2.58.6, each with its platform binaries) and their helpers (`dotenv`, `magic-string`, `node-fetch` with `tr46`, `webidl-conversions` and `whatwg-url`, `undici` 6.29.1, `proxy-from-env`, and nested `agent-base`, `https-proxy-agent`, `find-up`, `locate-path` and `p-locate`);
- nothing removed, and no other version changed.

**Locked audit: 24 moderate, zero low, high or critical**, from the **same two root advisories**: glob GHSA-3g3m-2fjr-6pw4 and minimatch GHSA-g3hv-75wg-m249.
- **The two new entries** are `@sentry/react-native` and `@sentry/bundler-plugins`. They are reported only because `@sentry/bundler-plugins` depends on the already installed `glob` 13.0.7, which uses `minimatch` 10.2.6 (deduped). No new installed version is affected.
- **No advisory** is reported for any other added package, including `undici`, `node-fetch` and the Sentry CLI binaries.
- **picomatch** GHSA-fc5q-39xc-vjpf is still withdrawn (GitHub, record updated 2026-11-19). picomatch 4.0.7 and 2.3.2 are still installed.
- **Upstream** (registry, 2026-11-29): `jest-config` and `@jest/reporters` 30.5.2 and `test-exclude` 8.0.0 still require `glob` `^13.0.6`, and `@expo/fingerprint` 0.22.0 still requires `minimatch` `^10.2.6`. The latest `@sentry/bundler-plugins` (11.20.0) requires the fixed `glob` `^14.0.3`. But even the newest `@sentry/react-native` (8.37.0) pins `@sentry/bundler-plugins` 10.78.0, which still requires `^13.0.6`. So no Sentry SDK update removes the entry yet.

**Exposure of the new path:** build time only, and the vulnerable code isn't loaded. The SDK's Metro configuration loads only the package's Babel plugin (`@sentry/bundler-plugins/babel-plugin`, from `@sentry/react-native/dist/js/tools/sentryBabelTransformerUtils.js`). Within `@sentry/bundler-plugins` 10.75.2, `glob` is required only by its `core/glob.js` helper, which only the Rollup integration (`rollup/index.js`) imports. The app's uploads run in the Gradle build, through the Sentry CLI and the Sentry Android Gradle plugin. So the path falls under the same disposition as the existing Expo and Jest paths.

**Production bundle** (`expo export --platform android --dump-sourcemap`, 2,309 sources):
- **No tooling code:** no picomatch, micromatch, anymatch, glob, minimatch, fdir, tinyglobby or watcher code.
- **No Sentry build tooling:** no `@sentry/bundler-plugins`, `@sentry/cli` or `@sentry/expo-upload-sourcemaps`.
- **No helpers:** no `undici`, `node-fetch`, `dotenv`, `https-proxy-agent` or `magic-string`.
- **What ships:** the SDK, as expected: `@sentry/react-native` with 142 sources and `@sentry/core` with 236. The code of `@sentry/replay`, `replay-canvas` and `feedback` is part of the SDK's bundle, although the app turns their integrations off (`lib/crash-reporting.ts`).
- **As in the interim:** the only `@expo/cli` file is Metro's module loader, and the two "jest" paths are react-native-reanimated's own `jestUtils`.

**Decision (proposed, final for this baseline):** the 2026-11-18 dispositions stand unchanged for glob and minimatch, now including the `@sentry/bundler-plugins` path: accepted for tooling exposure, owner Micha0371, review on **2026-12-01**. No remediation is available without a cross-major override, which needs a separate, owner-approved dependency change. The picomatch acceptance needs no action while the advisory stays withdrawn. Re-check at sign-off, and reassess on any lockfile change before it.

## Interim reassessment 2026-11-29 (B6)

**Why interim:** the dependency baseline is not final. The crash-reporting SDK (B2, KAN-104), if the owner selects one, adds dependencies, and that is a trigger in its own right. Repeat this procedure against the final baseline, before the final release-candidate build.

**Trigger:** the lockfile changed after the 2026-11-18 assessment (`f082e67` KAN-61, `c8d0c5d` and `bc3b00b` KAN-121, `36f2188` the Supabase CLI 3.2.0 pin).

**Audit facts:**
- **Date and commit:** 2026-11-29 (UTC 2026-11-28 23:42), main `2ef4d51`.
- **Lockfile:** `pantry-flow/package-lock.json`, blob `b3c62d7`.
- **Environment:** Windows, Node 26.10.0, npm 11.18.0, a fresh `npm ci --ignore-scripts` in a separate worktree, then the Expo Windows patch for the export. No certificate workaround.
- **Evidence:** ignored local files in `pantry-flow/.verification/sec01-20261129/` (`audit.json`, `npm-ls-all.txt`, `env.txt`, `npm-ci.log`, `export.log`, `bundle-check.txt`). No tokens or registry credentials.

**Lockfile change since 2026-11-18** (compared package by package):
- **added:** `expo-localization` 58.0.5 and `rtl-detect` 1.1.2 (production dependencies);
- **changed:** `supabase` and its eight platform binaries, 2.122.1 → 3.2.0 (development CLI);
- **changed:** the root `engines` entry (Node `^24.16.0 || ^26.1.0 || >=27.0.0`);
- nothing removed, and no other version changed.

**Locked audit: 22 moderate, zero low, high or critical**, from **two root advisories**: glob GHSA-3g3m-2fjr-6pw4 and minimatch GHSA-g3hv-75wg-m249.
- **picomatch** GHSA-fc5q-39xc-vjpf is no longer reported. GitHub still lists it as withdrawn (2026-11-18 15:38 UTC; record updated 2026-11-19). picomatch 4.0.7 and 2.3.2 are still installed, so the entry returns if the advisory is reinstated.
- **glob and minimatch:** the same installed versions and paths as on 2026-11-18 (glob 13.0.7, 10.5.0 and the out-of-range 7.2.3; minimatch 10.2.6, 9.0.9 and the out-of-range 3.1.5). Upstream still has not adopted the fixes: the latest `jest-config` and `@jest/reporters` (30.5.2) and `test-exclude` (8.0.0) require `glob` `^13.0.6`, and the latest `@expo/fingerprint` (0.22.0) requires `minimatch` `^10.2.6` (registry, 2026-11-29).
- **New packages:** no advisory reported for `expo-localization`, `rtl-detect` or the Supabase CLI 3.2.0 binaries.

**Production bundle** (`expo export --platform android --dump-sourcemap`, 1,804 sources): no picomatch, micromatch, anymatch, glob, minimatch, fdir, tinyglobby or watcher code. The only `@expo/cli` file is again Metro's module loader `metro-require/require.js`. The two sources whose path contains "jest" are react-native-reanimated's own `jestUtils` files, not Jest. `expo-localization` ships, as expected; `rtl-detect` and the Supabase CLI do not.

**Decision (proposed, interim):** the 2026-11-18 dispositions stand unchanged for glob and minimatch: accepted for tooling exposure, owner Micha0371, review on 2026-12-01. No remediation is available without a cross-major override, which needs a separate, owner-approved dependency change. The picomatch acceptance needs no action while the advisory stays withdrawn. **This interim result does not replace the final reassessment** against the final dependency baseline.

## Audit 2026-11-18 (SEC-01)

Audit facts:
- **Date and commit:** 2026-11-18, commit `ed6b1b5` (main after PR #41).
- **Lockfile:** `pantry-flow/package-lock.json`, blob `70949b7`. It is unchanged since `0bc0bf2` (PF-EMAIL-001).
- **Environment:** Windows, Node 26.10.0, npm 11.18.0. A fresh `npm ci` was run. The audit needed no certificate workaround. CI uses Node 22; audit counts come from the registry's advisory database at query time.
- **Evidence:** kept as ignored local files in `pantry-flow/.verification/sec01-20261118/`. They are `audit.json`, `npm-ls-all.txt`, `npm-ls-picomatch.txt`, `npm-ls-glob-minimatch.txt`, `env.txt`, `export.log` and `bundle-check.txt`. They contain no tokens or registry credentials.

Locked audit: **67 high, 6 moderate, zero low/critical**.
- These are 73 affected package entries, including transitive propagation, from **three root advisories**. They are not 73 independent vulnerabilities.
- The 2026-11-09 counts (23 moderate, one low, zero high) changed without any lockfile change. The difference comes from the advisory database:
  - a new picomatch advisory was published on 2026-10-19;
  - the deepmerge advisory was withdrawn on 2026-11-16.

| Root advisory | Installed versions and paths | Exposure | Decision and remediation |
| --- | --- | --- | --- |
| [picomatch GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf), high (CVSS 7.5, availability only): ReDoS through crafted single-branch repeated extglob **patterns**. GitHub marked it **withdrawn on 2026-11-18 15:38 UTC**. The withdrawal note reads "withdrawn because it is a security issue", which gives no usable reason. `npm audit` still reported it at 16:27 UTC. | **4.0.7**, the latest published release, reached through: `@expo/cli`, `@expo/metro-config`, `@parcel/watcher`, `fdir`, `tinyglobby`, `jest-haste-map`, `jest-util`, `jest-message-util`. **2.3.2**, the latest 2.x, reached through: `anymatch`, `micromatch`, `jest-util@29`. All of these are development, build and test tooling (Expo CLI, Metro, file watchers, Jest). | **Production app:** none shipped. The Android production export of `ed6b1b5` was checked through its source map: its 1,784 sources contain no picomatch, micromatch, anymatch, glob, minimatch, fdir, tinyglobby, watcher or Jest code. The only `@expo/cli` file in it is Metro's module loader `metro-require/require.js`. App code imports no glob matcher, so in the shipped app, pantry and shopping names or remote data have no path into pattern evaluation. **Build and CI:** patterns come from repository-owned Metro, Jest and watcher configuration. PR code already executes in the isolated CI runner, so a crafted pattern there adds no capability beyond what that code already has. **Local development:** I found no path where Metro dev-server request input becomes a glob pattern, but this was not exhaustively traced. Run the dev server only on trusted networks. | **Proposed:** accept, time-bounded until **2026-12-01**. Owner: Micha0371. The acceptance takes effect when the owner merges this register change. **Remediation available:** none. No patched release exists, the advisory lists no fixed version, and the installed versions are the newest of each line, so an override cannot help. **Rejected:** `npm audit`'s suggested downgrades (see "Rejected audit fixes" below). **Reassess at once** if a patched picomatch is released, if the advisory is reinstated or revised, or if exposure changes. |
| [glob GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), moderate: an AbortSignal cancellation bypass that allows traversal after a timeout. | **13.0.7**, top-level, reached through: `@expo/cli`, `@expo/fingerprint`, `@jest/reporters`, `jest-config`, `jest-runtime`. **10.5.0**, seven copies nested under Jest: `@jest/core`, `jest-runner`, `jest-snapshot`, `jest-expo`, and `test-exclude` under `@jest/reporters`, `jest-config` and `jest-runtime`. The 7.2.3 copy under the top-level `test-exclude` is outside the range. | Expo CLI and fingerprint scans, and Jest scans, of repository paths they own. Nothing relies on aborting a traversal of untrusted directories. The production bundle contains no glob code. | Remains accepted for this exposure. Owner: Micha0371. Review on 2026-12-01. The fix is 14.0.2; the latest release is 14.0.6. That is one major above 13.x and four above 10.x. Upstream has not adopted it as of 2026-11-18: the latest `jest-config` (Jest 30.5.2) and `test-exclude` (8.0.0) still require `glob` `^13.0.6`. Do not force a cross-major override without a compatibility analysis. A tested `glob` 14 override would be a separate, owner-approved dependency change, validated with the full fast, database and Android suites. Otherwise, track Expo and Jest releases that adopt it. |
| [minimatch GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), moderate: denial of service via globparts amplification. | **10.2.6**, top-level, reached through: `@expo/fingerprint`, `glob@13.0.7`, `test-exclude@7.0.2`. **9.0.9**, nested under the glob 10.5.0 copies above. The 3.1.5 copy under the top-level `test-exclude` is outside the range. | Pattern processing in Expo and test tooling, with repository-owned patterns. Pantry names and remote application data are not passed into pattern evaluation. The production bundle contains no minimatch code. | Remains accepted for this exposure. Owner: Micha0371. Review on 2026-12-01. The fix is 11.0.1; the latest release is 11.0.9. Moving to it is a cross-major change, and the same tracking rule as glob applies. Upstream has not adopted it as of 2026-11-18: the latest `@expo/fingerprint` (0.21.10) still requires `minimatch` `^10.2.6`. Validate the fast, database and Android suites after any dependency change. |

**Rejected audit fixes.** For the three advisories, `npm audit` suggests only downgrades, which npm flags as semver-major. They would undo the SDK 58 baseline:

| Package | Suggested | Installed |
| --- | --- | --- |
| `expo` | 54.0.33 | 58.0.23 |
| `react-native` | 0.83.10 | 0.88.1 |
| `babel-preset-expo` | 55.0.25 | 58.0.24 |
| `jest-expo` | 58.0.6 | 58.0.14 |
| `@types/jest` | 28.1.8 | 30.0.0 |
| `jest` | 29.7.0 | 30.5.2 |

**No longer reported:** deepmerge [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) (low). GitHub withdrew it on 2026-11-16. deepmerge 4.3.1 is still installed; the entry would return if the advisory were reinstated.

**Escalation applied:** the register's rule ("escalate when severity becomes high") was triggered by the picomatch advisory. This reassessment is that escalation. Before any external beta invitation or distribution, BETA-01 needs a reviewed disposition. The merged register above is that disposition; no external beta has been authorized.

**Not related:** KAN-27 (Sonar cleanup, Fertig) changed no dependencies, and its Sonar findings are not advisories.

## Policy

The risk assessment concerns how packages are used, not npm's prod/dev dependency labels. Expo CLI can be a transitive production dependency in npm while still being build tooling. Do not assume a finding is harmless just because a package is tooling; check the exposure and the shipped bundle.

Keep CI read-only and without hosted Supabase management or mail credentials. PR code already executes in the isolated test runner; do not reuse that runner as an authenticated production service.

**Reassessment triggers.** Reassess on any of these:
- any lockfile change;
- a new, revised, withdrawn or reinstated advisory affecting the tree;
- a patched release for an accepted advisory;
- an exposure change, such as a feature that evaluates user-supplied patterns, or a development server exposed beyond a trusted network;
- the first day of each month;
- before any external beta invitation or distribution.

**Reassessment procedure:**
1. From `pantry-flow`, run `npm ci`, `npm audit --json` and `npm ls --all`.
2. Separate root advisories from propagated counts and trace their dependency paths.
3. Check the primary advisory and the upstream release notes, including withdrawal status.
4. Check whether flagged code ships in the production bundle: export with `--dump-sourcemap` and inspect the sources.
5. Record the audit date, environment, commit and decisions here, and keep the full output as an ignored verification artifact.

A nonzero audit exit status does not by itself establish a release blocker. Escalate before release if a finding becomes reachable from production input, if a severity becomes high or critical, or if a practical exploit affects the build or release environment. Record the decision and run the appropriate regressions. Do not silence the audit, and never run `npm audit fix --force`: here it proposes major downgrades.

## History

- **2026-11-09:** 23 moderate and one low. Root advisories: glob, minimatch and deepmerge. All accepted for tooling exposure.
- **Resolved in the SDK baseline:** the unused direct query-string dependency was removed, and the old CLI tar dependency was scoped to the patched 7.5.22.
  - Email acceptance was validated on CLI 2.122.1, the previous baseline: its local Auth 2.197.0 matched the hosted server at the time and supports PKCE resend. CLI 3.2.0 superseded it on 2026-11-28.
  - **2026-11-28:** the pin moved to CLI 3.2.0. Its local Auth v2.198.0 matches the hosted server again (hosted read 2026-11-21) and counts the password minimum in code points (password spec §2.2, FV-A2); the local email integration passes on it.
  - That CLI distributes platform binaries and no longer uses the JavaScript tar path, so the obsolete override was removed.
  - Reassess these decisions if dependency paths change.
