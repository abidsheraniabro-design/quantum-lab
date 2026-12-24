Fix v1.5.6 "latest version not shown" for quantum-lab — DONE (2026-12-23)

Part A — Published proper v1.5.6 GitHub release (non-draft, non-prerelease) on repo abidsheraniabro-design/quantum-lab:
- tag: v1.5.6, name: "Quantum Lab v1.5.6", assets: quantum-lab-release.apk + SHA256SUMS.txt (signed with pinned key 109bba... cert)
- Existing apk-latest release left as-is (rolling), the v1.5.6 semver release now exists

Part B — web/updater.js fixes:
- pickLatestRelease(): considers apk-latest by extracting semver from release.name via new extractSemver() helper when tag_name is not semver. Chooses highest version among all candidates; an older semver tag (v1.5.4) no longer hides a newer apk-latest (v1.5.6). Drafts excluded except apk-latest.
- checkForUpdates(): always sets latestVersion to chosen highest version; UI shows "Latest version: X" even when up_to_date. If latestVersion < currentVersion reports installed newer than latest.
- Exposed extractSemver for tests.

Part C — Tests (tests/updater.test.mjs):
- apk-latest v1.5.6 + semver v1.5.4 -> picks 1.5.6 ✔
- semver v1.5.7 + apk-latest v1.5.6 -> picks 1.5.7 ✔
- current 1.5.6 vs latest 1.5.6 -> up_to_date with latestVersion 1.5.6 ✔
- current 1.5.4 vs latest 1.5.6 -> available ✔
- Plus: latestVersion always set on up_to_date, older latest -> reports installed newer
Full suite: 59 tests pass (updater + all other test files). web/settings.js already wired probe to show "Latest version: ${s.latestVersion}."

Working tree has unstaged changes to web/updater.js, tests/updater.test.mjs (and pre-existing web/settings.js). tmp_assets/ untracked (local copy of APK + SHA256SUMS used for upload). Changes not yet committed.
