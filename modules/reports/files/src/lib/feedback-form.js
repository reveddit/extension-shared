// Synced from the shared source (see shared.json): change it there, not here.
//
// The report page's script, which the page's <script> starts with
// startReportForm(). The extension's "Report a problem" brings details (its
// report.ts): the version, browser, status summary and diagnostic log. The page
// hands them over, or the link carries them after #r=, or the form asks the
// extension for them. The page sends them only when the person does: privately to
// /api/feedback (feedback-handler.js), or in their own public GitHub issue.
//
// The page has the elements PAGE_IDS names, and its form carries what
// formSettings gives (report-settings.js) in its data-settings.
import { askExtension, givenDetails, idHider, readDetails } from './report.js'

// The elements the page has, by id. fb-from-extension is the hint shown when no
// details came: a visit that didn't come from the extension, or a browser that
// kept them back.
export const PAGE_IDS = [
    'fb-from-extension',
    'fb-form',
    'fb-type',
    'fb-message',
    'fb-details',
    'fb-include',
    'fb-details-line',
    'fb-hide-ids',
    'fb-details-text',
    'fb-username',
    'fb-email',
    'fb-website',
    'fb-github',
    'fb-status',
]

/**
 * Starts the form on the page.
 * @param {any} page the window (its document, location, history, navigator, fetch and open), or a stand-in for one
 * @param {() => (text: string) => string} makeHider hides the log's ids, as report.js's idHider hides #123
 * @param {any} given the details, where the page got them from the extension itself and not in its link
 */
export function startReportForm(page = globalThis, makeHider = idHider, given = null) {
    const { document, location, history } = page
    const $ = id => document.getElementById(id)
    const form = $('fb-form')
    const s = JSON.parse(form.dataset.settings)
    const issues = `https://github.com/${s.publicRepo}/issues/new`

    const came = givenDetails(given, s.logChars) || readDetails(location.hash, s.logChars)
    // A copy of the extension loaded from a folder has an id of its own, which its link names
    const extensionId = /^#from=([a-p]{32})$/.exec(location.hash)?.[1] || s.extensionId
    // Out of the address bar and this tab's back and forward. The browser's
    // history still has the link as it was opened, and may be synced.
    if (location.hash) history.replaceState(null, '', location.pathname + location.search)
    // The details, whether the extension hid their ids, and the same details with
    // them hidden: none until fill() has them. The stand-ins are the same for this
    // report wherever its ids are hidden: in a private report the person chose to
    // hide them in, and always in a public one.
    let details = null
    let idsHidden = false
    let hidden = null
    const hide = makeHider()
    const status = $('fb-status')
    const type = $('fb-type')
    const include = $('fb-include')
    const hideIds = $('fb-hide-ids')
    const send = form.querySelector('button[type="submit"]')
    const sendLabel = send.textContent
    const say = (text, kind = '') => {
        status.textContent = text
        status.className = `fb-status ${kind}`.trim()
    }

    // what a private report would send, which the box shows
    const sending = () => (details && include.checked ? (hideIds.checked ? hidden : details) : null)
    const preview = () => {
        const d = hideIds.checked ? hidden : details
        if (d) $('fb-details-text').textContent = [d.s, d.l].filter(Boolean).join('\n\n')
    }
    // the choices the details bring, made again once a send clears the form
    const start = () => {
        // the details come from the extension's "Report a problem"
        if (details) type.value = 'bug'
        // hidden before the page opened: there's nothing left to choose
        if (idsHidden) hideIds.checked = hideIds.disabled = true
        preview()
    }
    const fill = got => {
        if (got) {
            ;({ details, idsHidden } = got)
            hidden = { ...details, s: hide(details.s), l: hide(details.l) }
            $('fb-details').hidden = false
            $('fb-details-line').textContent = `${s.product} ${details.v} · ${details.b}`
        } else {
            // no details: point the person at the extension's own button
            $('fb-from-extension').hidden = false
        }
        start()
    }
    if (came) fill(came)
    else askExtension(page, extensionId, answer => fill(givenDetails(answer, s.logChars)))
    hideIds.addEventListener('change', preview)

    form.addEventListener('submit', async e => {
        e.preventDefault()
        say('')
        const message = $('fb-message').value.trim()
        if (!message) return say(s.messages.empty, 'err')
        send.disabled = true
        send.textContent = 'Sending…'
        try {
            const res = await page.fetch('/api/feedback', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: type.value,
                    message,
                    username: $('fb-username').value,
                    email: $('fb-email').value,
                    details: sending(),
                    website: $('fb-website').value,
                }),
            })
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed')
            say(s.messages.sent, 'ok')
            form.reset()
            start()
        } catch (err) {
            say(err instanceof Error && err.message !== 'Failed' ? err.message : 'Something went wrong. Try again?', 'err')
        } finally {
            send.disabled = false
            send.textContent = sendLabel
        }
    })

    // A public issue, filled in the same way. GitHub turns away very long
    // links, so the log goes by the clipboard (copied first: the new tab takes
    // the focus a copy needs).
    $('fb-github').addEventListener('click', async () => {
        const message = $('fb-message').value.trim()
        const d = details && include.checked ? hidden : null // public: ids always hidden
        const params = new URLSearchParams({ template: 'problem.yml' })
        if (message) params.set('what-happened', message.slice(0, 1500))
        if (d) {
            params.set('version', `${d.v}, ${d.b}`)
            if (d.s) params.set('status', d.s.slice(0, 1500))
        }
        let copied = false
        if (d?.l) {
            try {
                await page.navigator.clipboard.writeText(d.l)
                copied = true
            } catch {
                // no clipboard: show the copy with ids hidden, to copy by hand
                hideIds.checked = true
                preview()
                $('fb-details').querySelector('details').open = true
            }
        }
        page.open(`${issues}?${params}`, '_blank', 'noopener')
        say(
            copied
                ? 'GitHub opened in a new tab. The log is on your clipboard: paste it into the log box there.'
                : d
                  ? `GitHub opened in a new tab. To add the log, copy it from the box above, where ${s.ids} ids are now hidden.`
                  : 'GitHub opened in a new tab.',
            'ok',
        )
    })
}
