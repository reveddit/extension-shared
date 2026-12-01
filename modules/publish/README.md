# publish

The store publish scripts, synced into `scripts/publishing/` and `scripts/lib/env.mjs`, and the install page the GitHub releases point to, synced as `INSTALL.md`:

- `publish-all.mjs` (`yarn publish:all`): the checks, then each store in order, then the version's GitHub release. A store that fails doesn't stop the others. Each store that takes the version is recorded in `.publish-status.json`, so a rerun publishes only to the stores still missing it, and skips the checks that passed (or were skipped with their flag) for this code. Once every store has the version, a rerun makes the GitHub release if it isn't made yet, or makes its pre-release a release once every store serves the version. While the release is a pre-release, its last line says which stores it waits for.
- `publish-chrome.mjs`, `publish-edge.mjs`, `publish-firefox.mjs`: one store each. Each builds a fresh production artifact right before it uploads. Chrome's and Edge's steps keep the package the store took in `release-files/<version>/`.
- `publish-release.mjs` (`yarn publish:release`): the version's GitHub release, in the repo `githubRelease` names, so people can install it from outside the stores. It holds the packages Chrome and Edge took (`chrome.zip`, `edge.zip`), and `firefox.xpi`, the package Mozilla signed, downloaded from AMO and checked against AMO's hash (it waits up to 10 minutes for the signature). It runs once every store has the version, and tags the commit they got (`v<version>`) once that commit is on GitHub's default branch: it never pushes. When no package is kept (a version published before they were), it rebuilds it while the extension's code is still the commit the stores got. It makes the release as a draft, checks the files GitHub holds against these, then publishes it; a rerun finishes a draft a run left. A store that has the version may still be reviewing it, and may refuse it, so the release is a pre-release, which GitHub never makes Latest, until every store serves the version: it asks Chrome's update check, Edge Add-ons and AMO which version each serves (a newer one counts). So `releases/latest`, which `INSTALL.md` and the READMEs link to, is always a version every store serves. Once they all serve it, a rerun makes the pre-release a release, Latest unless a newer version has a release. A version a store refuses stays a pre-release: delete it on GitHub if you like. A tag already on GitHub at that commit is used as it is. That's the way to release a commit whose workflow files differ from the default branch's (an older version, say): GitHub won't let gh tag it without gh's `workflow` permission, so the release says to push the tag by hand (`git push origin <commit>:refs/tags/v<version>`). `--dry-run` makes every check and prints the release, but changes nothing on GitHub. It runs `gh`, which has to be signed in to an account that can write to the repo.
- `publish-log.mjs` (`yarn publish:log [N] [--json]`): prints `.publish-log.jsonl`, the record of every run (started, published, failed, aborted, unconfirmed, and the GitHub release's prereleased, waiting and released).
- `refresh-chrome-token.mjs` (`yarn refresh:chrome`): mints a new `CHROME_REFRESH_TOKEN` into `.env`.
- `common.mjs` and `settings.mjs`: the guards and settings they share. `lib/env.mjs`: `.env` without a dependency.
- `INSTALL.md`: installing from the latest release, in every browser, and updating a copy loaded from a folder. It names no extension: its links (`../../releases/latest`) lead to the repo it's in.
- `__tests__/publish.test.mjs`: the flow end to end in scratch git repos, with a fake yarn, pbcopy, open, gh and web-ext, and a fetch stub. In a repo it runs with that repo's settings and `.gitignore`, and also checks that `package.json` has the scripts the settings name, that the README links to `INSTALL.md` and the latest release, and that `.gitignore` covers `release-files/`.

Every publish refuses to start when the version has no VERSION HISTORY entry, when the extension's files have uncommitted or untracked changes, or when Node isn't the version `.nvmrc` names. It refuses other code under a version a store already has. It runs `yarn install --immutable` before each build and stops if the extension's files change while it builds. Firefox's source zip is a `git archive` of the commit built.

## Settings

In the repo's `shared.json`, under `modules.publish`. An unknown setting stops every script.

| Setting | Required | What |
| --- | --- | --- |
| `stores` | yes | Some of `chrome`, `edge`, `firefox`, in the order `publish:all` goes through them. Put Firefox last: its step only waits on AMO. |
| `showsReleaseNotes` | yes | Whether the extension shows its release notes (a popup card, say). When `false`, a reworded description isn't new code, so a store still missing the version can get it. When `true`, it is: a reworded note needs a new version, and the listing step stops before submitting if the description changes while it waits, since the uploaded package has the old note. |
| `notesGlobal` | when `showsReleaseNotes` is false | The build-time global the notes would reach the code by (`__CHANGELOG__`). A test checks nothing in `src` reads it. |
| `githubRelease` | yes | The GitHub repo, `owner/name`, that gets a release of each version with the files the stores got. |
| `edgeCrxId` | when Edge is a store | The extension's id in Edge Add-ons: the 32 letters that end its listing's address, which Partner Center calls the CRX ID (not `EDGE_PRODUCT_ID`). The GitHub release asks Edge which version it serves. |
| `versionLine` | yes | How the build finds a version's VERSION HISTORY line: `version` (`0.0.7`), `date - version` (`2026/11/16 - 0.0.1`) or `either`. The note is the next line. |
| `notBuildInputs` | yes | Git pathspecs for the tracked files that aren't the extension's code (tests, scripts, docs, repo config). Everything else, the dependencies included, is what a version is made from. Include `shared.json` and `shared.lock.json` unless the build reads them. |
| `privacyFile` | no | The store privacy answers (`STORE_PRIVACY.txt`). When set, Chrome's listing step asks for the Privacy tab too and points to this file. |
| `build` | no | The yarn script that makes each store's production build. Defaults: `build-chrome`, `build-edge`, `build-firefox`. They make `chrome.zip`, `edge.zip` and `dist-firefox/`. |
| `checks` | no | What `publish:all` runs before any store, each `{ "script", "label"?, "skipFlag"?, "remember"? }`. Default: `[{ "script": "preflight" }]`. A pass is remembered for the code it passed on, so a rerun skips it; `"remember": false` runs it every time, for a check that caches itself. A check with a `skipFlag` (`--skip-signin`) can be skipped with it. |
| `clearEnv` | no | Variables that make test builds, left out of the checks' and builds' environment (`STAGING`, `DIST_DIR`). |
| `sourceZip` | no | The Firefox source zip's name. Default `source.zip`. |
| `sourceZipExcludes` | no | Pathspecs left out of the source zip (`dist-*`, `*.env*`). |
| `chromeDashboardUser` | no | The `/u/<n>/` in Chrome dashboard links, when the publisher isn't the browser's first Google account. |
| `storeCheck` | no | A command `publish:log` suggests for what each store serves now. |

## Environment (`.env`)

- Chrome: `CHROME_EXTENSION_ID` (which the GitHub release also asks Chrome's update check about), `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`; optional `CHROME_DASHBOARD_ID` (the publisher id in dashboard links) and `OAUTH_PORT` (the token refresh's port, 3000).
- Edge: `EDGE_PRODUCT_ID`, `EDGE_CLIENT_ID`, `EDGE_API_KEY`; optional `EDGE_API_KEY_EXPIRY`, which warns two weeks ahead and stops once it's passed.
- Firefox: `FIREFOX_JWT_ISSUER`, `FIREFOX_JWT_SECRET`; optional `FIREFOX_EXTENSION_ID` (else the built manifest's gecko id). `PUBLISH_FIREFOX_ACCEPT_EXISTING=1` records a version AMO already has when nothing here shows it was this code. The GitHub release reads AMO with the same keys, which also show a version still in review; without them it sees only public versions. Asking which version the listing serves needs no keys.
- GitHub release: no keys here. It runs `gh`, signed in (`gh auth login`) to an account that can write to the repo.

The repo's `.gitignore` should cover `.publish-status.json`, `.publish-log.jsonl`, the zips, `web-ext-artifacts/`, `release-files/` and `.env`. The scripts never count their own files as the extension's.

## package.json scripts a repo needs

`publish:all`, `publish:chrome`, `publish:firefox`, `publish:firefox:text` (`publish-firefox.mjs --text-only`), `publish:release` (`publish-release.mjs`), `publish:log`, `refresh:chrome`, plus `publish:edge` when Edge is a store; the build scripts; and the checks.

The repo's README links to `INSTALL.md` and to `https://github.com/<githubRelease>/releases/latest`.
