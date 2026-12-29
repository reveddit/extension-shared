# publish

The store publish scripts, synced into `scripts/publishing/` and `scripts/lib/env.mjs`, and the install page the GitHub releases point to, synced as `INSTALL.md`:

- `publish-all.mjs` (`yarn publish:all`): the checks, then each store in order, then the version's GitHub release. What needs you is found before all that, and stops the run before any store gets the version: a setting missing from `.env`, a description, privacy answer or picture a store won't take, or a login that ran out (to a store's dashboard, or the one Google's API uses). At a terminal it offers to sign in or renew it. A store that has another version in review is left out, or that review is canceled (below). From then on, a store that fails doesn't stop the others. Each store that takes the version is recorded in `.publish-status.json`, so a rerun publishes only to the stores still missing it, and skips the checks that passed (or were skipped with their flag) for this code. Once every store has the version, it makes the GitHub release, on a rerun too if it isn't made yet. A stuck Chrome or Edge doesn't hold the release up (`publish-release.mjs`).
- `publish-all.mjs --dry-run` (`yarn publish:dry`): a rehearsal of that. It goes to the stores a publish would, or to all of them once every store has the version, with the same checks, sign-ins and builds, then looks at whether each store takes its keys, how its forms and pictures compare with the files, whether it has a version in review, and whether `gh` can make the release. It stops before each upload, so nothing at a store changes, and it makes no GitHub release. It says where a publish would stop or wait for you, and exits 1 if it would. A check that passes counts for the publish after it. Each publish script stops on a word it doesn't know, since a mistyped `--dry-run` would publish.
- `publish-chrome.mjs`, `publish-edge.mjs`, `publish-firefox.mjs`: one store each. Each builds a fresh production artifact right before it uploads. Chrome's and Edge's steps then fill in the store's forms and its listing's pictures (below), submit, and keep the package the store took in `release-files/<version>/`. Firefox's submits, then sets the description and the pictures through AMO's API.
- `publish-forms.mjs` (`yarn publish:login`, `yarn publish:forms [--save]`): the stores' forms and pictures on their own, outside a publish (below). It never submits anything.
- `publish-release.mjs` (`yarn publish:release`): the version's GitHub release, in the repo `githubRelease` names, so people can install it from outside the stores. It holds the packages Chrome and Edge took (`chrome.zip`, `edge.zip`), and `firefox.xpi`, the package Mozilla signed, downloaded from AMO and checked against AMO's hash (it waits up to 10 minutes for the signature). It waits until every store has the version, unless Chrome or Edge is stuck: the store still has another version in review, or it isn't done with this version's package or submission after 5 minutes. `publish:all` then makes the release without that store, and builds the store's package from the same code. `yarn publish:release --without-edge` does the same by hand, whatever keeps the version from Edge. When the store takes the version later, the release stays as it is. A store that fails any other way holds the release up, and Firefox always does, since its file is the one Mozilla signed. The release tags the commit the stores got (`v<version>`) on GitHub's default branch. When that commit isn't there yet, it pushes it there first (`git push origin <commit>:refs/heads/<branch>`): that commit alone, never a branch's tip and never forced, and only when `origin` is the `githubRelease` repo, your own branch of that name has the commit, and the push is a fast-forward of GitHub's branch. It says which commit it pushes and how many commits GitHub doesn't have yet, and the publish log records the push. Otherwise it stops and says why, and the push is yours: push it, then run `yarn publish:release`. It also pushes this repository's commits, up to the one the version's synced files match and no further, when this repository is in a folder beside the extension's and its `targets.json` lists the extension. That push never holds the release up: when it fails, the run says why, and the next release tries again. When no copy of a store's package is kept, it builds one, while the extension's code is still the commit the stores got. It makes the release as a draft, checks the files GitHub holds against these, then publishes it, Latest unless a newer version has a release (a pre-release doesn't count); a rerun finishes a draft a run left. It's the latest at once, while a store may still be reviewing the version. If a store refuses it, pull it back on GitHub: make its release a pre-release (`gh release edit v<version> --prerelease`), which GitHub never makes the latest, or delete it. A tag already on GitHub at that commit is used as it is. That's the way to release a commit whose workflow files differ from the default branch's (an older version, say): GitHub won't let gh tag it without gh's `workflow` permission, so the release says to push the tag by hand (`git push origin <commit>:refs/tags/v<version>`). `--dry-run` makes every check and prints the release and the push, but changes nothing on GitHub. It runs `gh`, which has to be signed in to an account that can write to the repo, and `git push`, which has to be able to push to `origin`.
- `publish-log.mjs` (`yarn publish:log [N] [--json]`): prints `.publish-log.jsonl`, the record of every run (started, review canceled, forms saved, pictures saved, published, pushed, released, failed, aborted, unconfirmed, or stopped before any store).
- `refresh-chrome-token.mjs` (`yarn refresh:chrome`): mints a new `CHROME_REFRESH_TOKEN` into `.env`.
- `common.mjs` and `settings.mjs`: the guards and settings they share. `chrome-api.mjs`: the Chrome Web Store API, version 2. `listing.mjs`: the step that fills in a store's forms, with `store-forms.mjs` (what each dashboard's forms are) and `publishing-chrome.mjs` (the Chrome it does it in). `pictures.mjs`: the listing's pictures, and whether a store shows them. `reviews.mjs`: what to do about a version a store is still reviewing. `lib/env.mjs`: `.env` without a dependency.
- `INSTALL.md`: installing from the latest release, in every browser, and updating a copy loaded from a folder. It names no extension: its links (`../../releases/latest`) lead to the repo it's in.
- `__tests__/publish.test.mjs`, `__tests__/publish-forms.test.mjs`, `__tests__/publish-pictures.test.mjs`, `__tests__/publish-reviews.test.mjs` and `__tests__/publish-release.test.mjs`: the flow end to end in scratch git repos, with a fake yarn, pbcopy, open, gh, web-ext and Chrome, and a fetch stub. The tests of the forms, the pictures, the reviews and the GitHub release are apart so vitest runs the five files side by side, and `publish-harness.mjs` has the scratch repo and the fakes they share. In a repo they run with that repo's settings and `.gitignore`, and also check that `package.json` has the scripts the settings name, that the stores can take its description, privacy answers and pictures, that the README links to `INSTALL.md` and the latest release, and that `.gitignore` covers `release-files/`. Here, `tests/store-forms.test.mjs` runs the form filler, the pictures' uploads and the cancel in Edge's dashboard in a real Chrome, on copies of the two dashboards' pages.

Every publish refuses to start when the version has no VERSION HISTORY entry, when the extension's files have uncommitted or untracked changes, or when Node isn't the version `.nvmrc` names. It refuses other code under a version a store already has. It runs `yarn install --immutable` before each build and stops if the extension's files change while it builds. Firefox's source zip is a `git archive` of the commit built.

## The stores' forms

No store API sets a listing's description on Chrome or Edge, or the privacy answers. The scripts fill them in through the stores' dashboards, in the publishing Chrome: the Chrome on this computer, with a profile of its own that's signed in to nothing but those dashboards.

1. Once, `yarn publish:login` opens it. Sign in to the store dashboards there, with the developer accounts and no others, and come back to the terminal. All the extensions published from the computer share it. When a login runs out, the publish says so, and offers to open it again if you're at a terminal.
2. From then on, a publish puts `STORE_DESCRIPTION.txt` and the privacy file's answers in after each upload, saves them as a draft, opens every form again and compares it with the files, and only then submits, through the store's API. It fills in only what differs, presses only the buttons that open a form, change a picture or save a draft, and leaves the ticks alone. What you edit in the files meanwhile goes in too.

It stops before the submit when anything isn't as expected: a login that ran out, a question with no answer in the file or an answer with no box, a form that's locked or changed, a save the store didn't keep, or a tick that moved with it. It looks at every form before it saves any, so most of these leave the draft as it was. At a terminal it says why, then waits while you paste the text yourself, as it does when there's no publishing Chrome. `publish:all` checks the sign-ins before its other checks, so a login that ran out is found at once.

`yarn publish:forms` compares the forms with the files, says what in them would stop a publish, and changes nothing. `yarn publish:forms --save` fills them in and saves the draft. Both take store names (`yarn publish:forms edge`).

The privacy file has a section per question: a line in capitals, an empty line, the answer. `SINGLE PURPOSE`, `HOST PERMISSIONS`, then each permission by its name in the manifest (`ALARMS`). Text before the first section is left out. Every permission needs a section, a section needs its permission, and an answer has at most 1,000 characters. Edge takes a description of up to 10,000 characters, so a longer one is cut after the last version entry that fits whole.

The profile is in `~/Library/Application Support/Extension publishing/Chrome` on a Mac (`~/.local/share/Extension publishing/Chrome` on Linux), readable only by you. Whoever can open it can publish as you, so keep it out of shared folders and backups others can read. To sign it out for good, delete it. A script talks to that Chrome over a pipe no other program can reach, not over a port, and the Chrome gets nothing `.env` holds. Its window opens behind yours, since Partner Center refuses a hidden one.

## The listing's pictures

The stores keep the pictures on an extension's page apart from its packages. A new icon in the package changes the browser's toolbar, and leaves the store's page as it was. So `listingPictures` names the files for that page, and a publish puts them there:

```json
"listingPictures": {
    "icon": "src/icons/128.png",
    "logo": "graphics/logo-300.png",
    "smallTile": "graphics/promo-440x280.png",
    "largeTile": "graphics/promo-1400x560.png",
    "screenshots": ["graphics/screenshot-1.png", "graphics/screenshot-2.png"]
}
```

| Picture | Shown by | PNG of |
| --- | --- | --- |
| `icon` | Chrome, Firefox | 128×128 |
| `logo` | Edge | 300×300, or any square of at least 128×128 |
| `smallTile` | Chrome, Edge | 440×280 |
| `largeTile` | Chrome, Edge | 1400×560 |
| `screenshots` | Chrome, Edge, Firefox | 1280×800 or 640×400 each, 1 to 5, in the order to show them |

A kind that isn't named stays as the store has it. One that's named takes the place of what's there, so a screenshot that isn't in the list goes. A missing file, or one of another size, stops a publish before anything runs. Only what a store doesn't show yet goes in.

- Chrome's and Edge's APIs take no pictures, so these go in through their dashboards after the text, and they're submitted with the version. It opens the listing again and compares before it submits. Both dashboards ask before they remove a picture, which can't be undone there, and keep each change in the draft at once, so a trial by hand changes the draft too. When something isn't as expected it stops there, or at a terminal lists the files and waits while you put them in.
- AMO's API takes Firefox's. They go in once the version is submitted, and show at once.
- Without a new version, `yarn publish:forms --save` puts them in Chrome's and Edge's drafts, which go in with the next submission, and `yarn publish:firefox:text` puts them on Firefox's page.

Chrome's and Firefox's pictures are compared by their pixels, since the stores write the files anew. Partner Center shows only the name of a file, so it gets a name with a hash of what's in it (`logo-300.3f2a9c1b.png`), and what was put in by hand is replaced the first time.

## The listing's video

Chrome's and Edge's listings can show a YouTube video, which their APIs don't set either. `listingVideo` has its link, and the one version it goes in with:

```json
"listingVideo": { "version": "1.2.3", "url": "https://www.youtube.com/watch?v=1234567890A" }
```

The publish of that version puts the link in with the description, and checks that the store kept it. Once a store has that version, the setting does nothing there anymore: later publishes leave the listing's video as the store has it, so one you change or take out in the dashboard stays that way. You can leave the old setting in `shared.json` or delete it. For another video, name it with the version it should go in with. AMO's listing has no place for one.

## A version still in review

Chrome and Edge take no other version while they review one, which can take days. Firefox does. So when an older version is in review at Chrome or Edge:

- `yarn publish:all` says so before its checks, and asks whether to cancel that review. No, or nobody at the terminal, leaves that store out and publishes to the others. Run it again once the review is over, and it finishes the ones it left out.
- `yarn publish:all --cancel-review` cancels it without asking. `yarn publish:chrome` and `yarn publish:edge` ask and take the flag too, and stop when the review stays. `yarn publish:dry` says which review a publish would stop at, and `yarn publish:dry --cancel-review` which it would cancel.

A review is canceled only once this version's checks have passed and its package is built, right before the upload. Only an older version's is: never this one's or a newer one's. The older version stays unpublished, and the one that's live stays live. This one's review starts from the beginning. If the store keeps the review, nothing is uploaded there.

- Chrome's is canceled through Google's API, at once. Google allows six cancels a day for each publisher.
- Edge's API can neither tell of a review nor cancel one, so both go through Partner Center, in the publishing Chrome. Microsoft takes 5 to 10 minutes over it, and the script waits for up to 20.

When a store fails after its cancel (its upload is refused, say), the run says that it has nothing in review, and a rerun goes on from there.

## Settings

In the repo's `shared.json`, under `modules.publish`. An unknown setting stops every script.

| Setting | Required | What |
| --- | --- | --- |
| `stores` | yes | Some of `chrome`, `edge`, `firefox`, in the order `publish:all` goes through them. Put Firefox last: its step only waits on AMO. |
| `showsReleaseNotes` | yes | Whether the extension shows its release notes (a popup card, say). When `false`, a reworded description isn't new code, so a store still missing the version can get it. When `true`, it is: a reworded note needs a new version, and the listing step stops before submitting if the description changes while it waits, since the uploaded package has the old note. |
| `notesGlobal` | when `showsReleaseNotes` is false | The build-time global the notes would reach the code by (`__CHANGELOG__`). A test checks nothing in `src` reads it. |
| `githubRelease` | yes | The GitHub repo, `owner/name`, that gets a release of each version with the files the stores got. |
| `versionLine` | yes | How the build finds a version's VERSION HISTORY line: `version` (`0.0.7`), `date - version` (`2026/11/16 - 0.0.1`) or `either`. The note is the next line. |
| `notBuildInputs` | yes | Git pathspecs for the tracked files that aren't the extension's code (tests, scripts, docs, repo config). Everything else, the dependencies included, is what a version is made from. Include `shared.json` and `shared.lock.json` unless the build reads them. |
| `privacyFile` | no | The store privacy answers (`STORE_PRIVACY.txt`), which go in the stores' privacy forms. Without it, those forms are left alone. |
| `listingPictures` | no | The PNG files for the pictures in the stores' listings (above). Give them a folder `notBuildInputs` lists, except an icon the extension has itself, so a new screenshot isn't new code. Without it, those pictures are left alone. |
| `listingVideo` | no | `{ "version", "url" }`: a YouTube video for Chrome's and Edge's listings, and the one version it goes in with (above). With any other version the listing's video is left alone. |
| `firefoxSummary` | no | The short text under the add-on's name at Firefox's store, one line of up to 250 characters with no link, which AMO refuses. It goes in with the description. Without it, the summary is left as AMO has it. Chrome and Edge show the manifest's description there, which comes with a version. |
| `build` | no | The yarn script that makes each store's production build. Defaults: `build-chrome`, `build-edge`, `build-firefox`. They make `chrome.zip`, `edge.zip` and `dist-firefox/`. |
| `checks` | no | What `publish:all` runs before any store, each `{ "script", "label"?, "skipFlag"?, "remember"? }`. Default: `[{ "script": "preflight" }]`. A pass is remembered for the code it passed on, so a rerun skips it; `"remember": false` runs it every time, for a check that caches itself. A check with a `skipFlag` (`--skip-signin`) can be skipped with it. |
| `clearEnv` | no | Variables that make test builds, left out of the checks' and builds' environment (`STAGING`, `DIST_DIR`). |
| `sourceZip` | no | The Firefox source zip's name. Default `source.zip`. |
| `sourceZipExcludes` | no | Pathspecs left out of the source zip (`dist-*`, `*.env*`). |
| `chromeDashboardUser` | no | The `/u/<n>/` in the Chrome dashboard link that opens in your own browser, when the publisher isn't its first Google account. The publishing Chrome finds the account itself. |
| `storeCheck` | no | A command `publish:log` suggests for what each store serves now. |

## Environment (`.env`)

- Chrome: `CHROME_EXTENSION_ID`, `CHROME_DASHBOARD_ID` (the publisher id, in the address of each dashboard page and on the dashboard's Account page), `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`; optional `OAUTH_PORT` (the token refresh's port, 3000). Google ends a refresh token after 7 days while the publishing status of the OAuth client's app is Testing. "Publish app" on the app's Audience page in Google Cloud Console lifts that for the tokens made after it.
- Edge: `EDGE_PRODUCT_ID`, `EDGE_CLIENT_ID`, `EDGE_API_KEY`; optional `EDGE_API_KEY_EXPIRY`, which warns two weeks ahead and stops once it's passed.
- Firefox: `FIREFOX_JWT_ISSUER`, `FIREFOX_JWT_SECRET`; optional `FIREFOX_EXTENSION_ID` (else the built manifest's gecko id). `PUBLISH_FIREFOX_ACCEPT_EXISTING=1` records a version AMO already has when nothing here shows it was this code. The GitHub release reads AMO with the same keys, which also show a version still in review; without them it sees only public versions.
- The publishing Chrome: optional `PUBLISH_CHROME` (Chrome's program, when it isn't where it usually is) and `PUBLISH_CHROME_PROFILE` (its profile folder).
- GitHub release: no keys here. It runs `gh`, signed in (`gh auth login`) to an account that can write to the repo, and pushes the stores' commit, and the shared source's, with `git push origin`, so git needs to be able to push to both.

The repo's `.gitignore` should cover `.publish-status.json`, `.publish-log.jsonl`, the zips, `web-ext-artifacts/`, `release-files/` and `.env`. The scripts never count their own files as the extension's.

## package.json scripts a repo needs

`publish:all`, `publish:dry` (`publish-all.mjs --dry-run`), `publish:chrome`, `publish:firefox`, `publish:firefox:text` (`publish-firefox.mjs --text-only`), `publish:release` (`publish-release.mjs`), `publish:log`, `refresh:chrome`, `publish:login` (`publish-forms.mjs --login`) and `publish:forms` (`publish-forms.mjs`) when Chrome or Edge is a store, plus `publish:edge` when Edge is; the build scripts; and the checks.

The repo's README links to `INSTALL.md` and to `https://github.com/<githubRelease>/releases/latest`.
