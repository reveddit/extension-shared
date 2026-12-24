// Synced from the shared source (see shared.json): change it there, not here.
//
// The details the extension's "Report a problem" brings (its report.ts), and
// hiding the ids in them. Plain JS, so the report page, the form's handler and
// node's test runner share it.

/**
 * @typedef {{ v: string, b: string, s: string, l: string }} Details
 * version, browser and system, status summary, diagnostic log
 */

/**
 * Each field as text, cut to the size the page and the handler both take.
 * @param {any} d
 * @param {number} logChars the longest log (report-settings.js)
 * @returns {Details}
 */
export function cutDetails(d, logChars) {
    const text = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '')
    return { v: text(d.v, 40), b: text(d.b, 80), s: text(d.s, 3000), l: text(d.l, logChars) }
}

/**
 * The details as the form uses them, null when they're none. `h` in them says
 * the extension hid the ids before opening the form.
 * @param {any} d
 * @param {number} logChars
 * @returns {{ details: Details, idsHidden: boolean } | null}
 */
export const givenDetails = (d, logChars) =>
    d && typeof d === 'object' ? { details: cutDetails(d, logChars), idsHidden: d.h === true } : null

/**
 * The details after `#r=` in the link: base64url JSON, null when malformed.
 * @param {string} hash location.hash
 * @param {number} logChars
 * @returns {{ details: Details, idsHidden: boolean } | null}
 */
export function readDetails(hash, logChars) {
    const m = /^#r=([A-Za-z0-9_-]+)$/.exec(hash)
    if (!m) return null
    try {
        const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))
        return givenDetails(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))), logChars)
    } catch {
        return null
    }
}

/**
 * Asks the extension with this id for the details its "Report a problem" left,
 * and gives them to `done`, or nothing when there are none. Only Chrome and Edge
 * let a page ask, and only an installed extension whose manifest names the page
 * (externally_connectable): elsewhere the page has no chrome.runtime.
 * @param {any} page the window
 * @param {string | undefined} id
 * @param {(details?: any) => void} done
 */
export function askExtension(page, id, done) {
    const runtime = page.chrome?.runtime
    if (!id || !runtime?.sendMessage) return done()
    runtime.sendMessage(id, { action: 'report-details' }, details => {
        void runtime.lastError // not installed, or a version from before pages could ask
        done(details)
    })
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'
const randomStandIn = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(6))
    // a letter first, so a stand-in can never be read as an id (#123) again
    return `#${LETTERS[bytes[0] % 26]}${Array.from(bytes.slice(1), b => (b % 36).toString(36)).join('')}`
}

/**
 * An id (#123) leads to whoever wrote what it names, and for your own posts
 * that's you. This swaps each for a random stand-in that stays the same
 * throughout one report, so the log still shows the same one coming up again
 * (seen at 10:05, gone at 14:00) without saying which it is.
 * @returns {(text: string) => string}
 */
export function idHider(makeStandIn = randomStandIn) {
    /** @type {Map<string, string>} */
    const standIns = new Map()
    const taken = new Set()
    return text =>
        text.replace(/#\d+/g, id => {
            let s = standIns.get(id)
            if (!s) {
                do s = makeStandIn()
                while (taken.has(s))
                standIns.set(id, s)
                taken.add(s)
            }
            return s
        })
}
