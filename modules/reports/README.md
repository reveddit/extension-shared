# reports

A site's problem reports: the form the extension's "Report a problem" opens, its handler at `/api/feedback`, and the inbox the developer reads them in. A site made of static files also takes [site-worker](../site-worker/README.md), the Worker that runs the handler. One with a Worker of its own calls the handler from there. Synced into `src/lib/` and `test/`:

- `report.js`: reads the details the extension brings: version (`v`), browser (`b`), status summary (`s`, may be empty) and diagnostic log (`l`). It also hides the ids in them (`#123`) behind stand-ins. `h: true` says the extension hid them already. How they come is under [The details](#the-details).
- `feedback-form.js`: the report page's script. With details, it shows them and lets the person hide ids or leave the details out; with none, it shows the page's hint about the extension's button. When the extension hid the ids, the box to hide them is ticked and greyed out. It sends a report privately, or opens a public GitHub issue with ids always hidden and the log on the clipboard.
- `feedback-handler.js`: the handler's core and the inbox. A report must come from the site's own page (or a local preview), be at most 128 KB, and have a message. A filled-in hidden field is thanked and dropped. The site's counter decides whether to keep it and whether to file it. It's kept in KV as `fb_*` and filed as an issue by the private repository's `file-report.yml` workflow, with the person's words fenced and their username and email as inline code, so nothing turns into a mention or a link. The inbox lists, marks and deletes only `fb_*` keys. Its key comes once, as `?key=<FEEDBACK_KEY>`: that page sets a cookie holding a hash of the key (30 days, the inbox's path only, `SameSite=Strict`) and takes the key out of the address, and any action in that address is left undone. Both secrets are compared in constant time.
- `report-counts.js`: the hourly counting, `admitCounts`, for the site's one counter (a Durable Object, in its Worker).
- `report-settings.js`: the settings' checks and defaults, and `formSettings`, the part the page gets.
- `test/*.test.mjs` (node's test runner): run with the repo's own settings, and here once per case in `test-cases.json`. In a repo with `src/pages/feedback.astro`, one also checks that the page has every element the script uses. A site whose page is made another way checks that in a test of its own.

## The details

**A link stays in the browser's history, and Chrome uploads it with a synced history, before the person presses Send.** So the extension keeps the details out of the form's address where it can. The form takes the first of these it finds:

1. What the page passes it: `startReportForm(window, idHider, details)`. An extension whose content script runs on the site can hand them over there, as reveddit's does.
2. The link: base64url JSON after `#r=`. Firefox keeps no address over 2,000 characters in its history, so an extension with no other way there makes its link longer than that. Older versions of the extensions open a link like this in Chrome too.
3. The extension, which the form asks for them (`askExtension`), in Chrome and Edge. The extension's manifest lets the form's page ask: `"externally_connectable": { "matches": ["https://example.com/feedback"] }`. Its background answers the message `{ action: 'report-details' }` with the details, or null (`runtime.onMessageExternal`). The form asks the store's copy, by the `extensionId` setting. A copy loaded from a folder has an id of its own, so it opens the form at `#from=<its id>`.

With none of these, the page shows its hint.

## What each site keeps

**Its page**: the markup, with the ids in `PAGE_IDS` (`feedback-form.js`), the hint (`fb-from-extension`) and the details box (`fb-details`) starting `hidden`, and the settings on the form. In an Astro site it's `src/pages/feedback.astro`:

```astro
---
import shared from '../../shared.json'
import { formSettings } from '../lib/report-settings.js'
---
<form id="fb-form" class="fb-form" novalidate data-settings={JSON.stringify(formSettings(shared.modules.reports))}>
...
<script>
  import { startReportForm } from '../lib/feedback-form.js'
  startReportForm()
</script>
```

When its log's ids aren't written `#123`, it passes its own way to hide them, as `startReportForm(window, idHider)` does with the `reddit-ids` module's.

Wrong settings stop the page from being made (`formSettings`), and the Worker before it takes a report (`reportsHandler`).

## Settings

In the site's `shared.json`, under `modules.reports`. An unknown setting is an error.

| Setting | Required | What |
| --- | --- | --- |
| `origin` | yes | The site's address (`https://example.com`), which is also its deploy config's domain. Reports from any other page get a 403, except from a local preview (`http://localhost`, `http://127.0.0.1`, any port). |
| `product` | yes | The extension's name: in each issue, the inbox, and the form's details line. |
| `userLabel` | yes | Whose username the form asks for, as each issue names it (`forum user`). |
| `publicRepo` | yes | The public repository, `owner/name`, whose `problem.yml` issue form "Post publicly on GitHub" opens. |
| `privateRepo` | yes | The private repository, `owner/name`, whose `file-report.yml` workflow files each report as an issue, and which the inbox links to. |
| `ids` | yes | The word for what the log's ids name: "where post ids are now hidden". Or words: `post and comment`. |
| `caps` | yes | The hourly caps: `perSender` (from one sender), `keptPerHour` (from everyone together; past it, a report is turned away) and `filedPerHour` (filed as issues from everyone together; past it, a report is kept but not filed). Whole numbers above 0. |
| `typeNames` | no | The names issue titles start with, for `bug`, `feature`, `question` and `other`. Defaults: Problem, Idea, Question, Feedback. |
| `messages` | no | The form's `empty` (no message) and `sent` texts. Defaults: "Please say what happened." and "Sent. Thank you!" |
| `logChars` | no | The longest diagnostic log a report carries, in characters: 20000 by default, 50000 at most, since GitHub takes an issue's text only up to 65,535. |
| `accent` | no | The inbox's badge color, like `#1d9bf0`. |
| `extensionId` | no | The extension's id in the Chrome Web Store. The form asks that extension for a report's details. |

## Environment (the bindings and secrets the handler is given)

- `FEEDBACK`: a KV namespace, the reports (`fb_*`).
- `FEEDBACK_KEY` (secret): the inbox's key, and the salt for the senders' hashes. With none set there's no inbox.
- `GITHUB_TOKEN` (secret): a fine-grained token with Actions read and write on `privateRepo` only. Without it a report is only kept.

Set the secrets with `cf workers secrets update <NAME> --worker <worker>`, never in a file. The private repository's workflow takes `title`, `body` and `labels` (comma-separated), on `main`.
