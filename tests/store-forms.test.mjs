// The publish module's form filler (store-forms.mjs) in a real Chrome, on local
// copies of the two dashboards' pages: how each names its boxes and buttons, where
// it puts them (Edge in shadow roots), what it shows before its saved text arrives,
// and that a save sends the page's whole draft. The copies' "Publish" and "Submit
// for review" buttons work, so a test fails if the script ever presses one.
// The flow around it is tested in the module's own tests, with a stand-in Chrome.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'

const SCRIPTS = '../modules/publish/files/scripts/publishing'
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'store-forms-test-'))
process.env.PUBLISH_CHROME_PROFILE = path.join(profile, 'profile')
process.env.PUBLISH_FORMS_SPEEDUP = '10'
const { chromeProgram, hasProfile, openPublishingChrome } = await import(`${SCRIPTS}/publishing-chrome.mjs`)
const { FormProblem, SignInNeeded, openDashboard } = await import(`${SCRIPTS}/store-forms.mjs`)

const IDS = { publisher: 'publisher', item: 'item' }
const PERMISSIONS = ['cookies', 'storage']
const SAVED = () => ({
    Description: 'The old description.',
    'Single purpose description': 'The purpose.',
    'Host permission justification': 'Why these sites.',
    ...Object.fromEntries(PERMISSIONS.map(p => [`${p} justification`, `Why ${p}.`])),
})

// The dashboards' side: each store's draft, and what's been asked of it
let drafts, mode, asked
const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const send = (body, status = 200, type = 'text/html; charset=utf-8') => res.writeHead(status, { 'content-type': type }).end(body)
    const [, store, action] = url.pathname.match(/^\/api\/(chrome|edge)\/(\w+)$/) || []
    if (store && req.method === 'GET') return send(JSON.stringify({ draft: drafts[store], mode, saves: asked.length }), 200, 'application/json')
    if (store) {
        let body = ''
        for await (const chunk of req) body += chunk
        asked.push(`${store} ${action}`)
        if (action === 'save' && mode !== 'forgets') drafts[store] = JSON.parse(body)
        // As when another open page of the item saves what it still holds
        if (mode === 'reverts' && asked.length === 2) drafts[store].Description = SAVED().Description
        return send('{}', 200, 'application/json')
    }
    if (url.pathname.startsWith('/sign-in')) return send('<title>Sign in</title><input type="email">')
    const chrome = url.pathname.match(/^\/u\/(\d)\/webstore\/devconsole\/publisher\/item\/edit\/(listing|privacy)$/)
    // The second account signed in there has the item
    if (chrome) return mode === 'signed-out' ? res.writeHead(302, { location: signInPage() }).end() : chrome[1] === '1' ? send(chromePage(chrome[2])) : send('Error 404 (Not Found)!!1', 404)
    if (url.pathname === '/en-us/dashboard/microsoftedge/overview') return send(edgeOverview())
    const edge = url.pathname.match(/^\/en-us\/dashboard\/microsoftedge\/item\/(listings|privacy)$/)
    if (edge) return send(mode === 'signed-out' ? `<script>setTimeout(() => location.replace('${signInPage()}'), 50)</script>` : edgePage(edge[1]))
    send('Not here', 404)
})
// Another origin than the dashboards', as the real sign-in pages are
const signInPage = () => `http://localhost:${server.address().port}/sign-in`

const page = (title, body, script) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body>${body}<div id="toast"></div><script type="module">
    const toast = text => { document.querySelector('#toast').textContent = text }
    const post = (action, body = {}) => fetch('/api/' + STORE + '/' + action, { method: 'POST', body: JSON.stringify(body) })
    ${script}</script>`

// Chrome's: a label around each box, plain buttons in the header, and the saved text
// there from the start. A version in review locks the boxes.
const chromePage = form => page(
    'Edit item',
    `<header><button id="save" disabled>Save draft</button><button id="publish">Publish</button><button id="submit">Submit for review</button></header><main></main>`,
    `const STORE = 'chrome'
    const { draft, mode, saves } = await (await fetch('/api/chrome/draft')).json()
    const names = ${JSON.stringify(form)} === 'listing' ? ['Description'] : Object.keys(draft).filter(name => name !== 'Description')
    if (mode === 'new-question' && ${JSON.stringify(form)} === 'privacy') names.push('tabs justification')
    const main = document.querySelector('main')
    main.innerHTML = names.map(name => \`<label><div>\${name}<span>*</span></div><textarea maxlength="16000" \${mode === 'in-review' ? 'disabled' : ''}></textarea><div>0/1,000</div></label>\`).join('')
        + '<label><input type="checkbox" checked>I certify</label><label>Privacy policy URL<input type="text" value="https://example.com"></label>'
        // Two questions with the same choices. In one mode a save changes the first one's.
        + [mode !== 'moves-ticks' || !saves, false].map((yes, i) => ['Yes', 'No'].map(choice => \`<label><input type="radio" name="q\${i}" \${(choice === 'Yes') === yes ? 'checked' : ''}>\${choice}</label>\`).join('')).join('')
    main.querySelectorAll('textarea').forEach((box, i) => {
        box.value = draft[names[i]] || ''
        // The page knows of a change by its event, not by looking
        box.addEventListener('input', () => { draft[names[i]] = box.value; save.disabled = false })
    })
    const save = document.querySelector('#save')
    save.addEventListener('click', async () => { toast('Saving item...'); await post('save', draft); toast('Item saved.') })
    document.querySelector('#publish').addEventListener('click', () => post('publish'))
    document.querySelector('#submit').addEventListener('click', () => post('submit'))`,
)

// Edge's: boxes, ticks and buttons in custom elements with shadow roots, empty until
// its data arrives. A language's listing is a click further in, with a plain box.
const edgePage = form => page(
    'Partner Center',
    '<main></main>',
    `const STORE = 'edge'
    const define = (tag, inner, set) => customElements.define(tag, class extends HTMLElement {
        constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = inner }
        connectedCallback() { set?.(this, this.shadowRoot.firstElementChild) }
    })
    define('v6_he-text-area', '<textarea part="textarea" id="input"></textarea>', (host, box) => {
        box.disabled = host.hasAttribute('disabled')
        box.readOnly = host.hasAttribute('readonly')
        Object.defineProperty(host, 'value', { get: () => box.value, set: v => { box.value = v } })
    })
    define('v6_he-button', '<button><slot></slot></button>', host => {
        Object.defineProperty(host, 'disabled', { get: () => host.hasAttribute('disabled') })
    })
    define('v6_he-checkbox', '<input type="checkbox" checked><slot></slot>')
    const main = document.querySelector('main')
    const box = (name, extra = '') => \`<label><b>\${name}</b><b> *</b></label><v6_he-text-area aria-label="\${name}" \${extra}></v6_he-text-area>\`
    const button = (id, text, extra = '') => \`<v6_he-button id="\${id}" \${extra}>\${text}</v6_he-button>\`
    const radio = (text, on) => \`<v6_he-radio role="radio" aria-checked="\${on}">\${text}</v6_he-radio>\`
    const publish = () => document.querySelector('#publish').addEventListener('click', () => post('publish'))
    let draft
    const load = async () => { draft = (await (await fetch('/api/edge/draft')).json()).draft; await new Promise(r => setTimeout(r, 300)) }
    const onClick = (id, fn) => document.querySelector(id).addEventListener('click', event => { if (!event.currentTarget.disabled) fn() })
    const save = async () => { await post('save', draft); toast('Draft saved successfully.') }

    async function listings() {
        history.replaceState(null, '', location.pathname.replace('privacy', 'listings'))
        const { mode } = await (await fetch('/api/edge/draft')).json()
        const languages = mode === 'two-languages' ? ['English (United States)', 'German'] : ['English (United States)']
        main.innerHTML = languages.map(l => \`<button id="edit-button" aria-label="Edit \${l} language details page">Edit details</button>\`).join('') + button('publish', 'Publish')
        publish()
        // A press before this is lost
        setTimeout(() => document.querySelector('#edit-button').addEventListener('click', details), 200)
    }
    async function details() {
        main.innerHTML = '<h1>Details for English (United States)</h1><textarea aria-label="Description" title="Description"></textarea>'
            + '<v6_he-text-area label="Provide inputs to generate description (optional)"></v6_he-text-area>'
            + button('save', 'Save draft', 'disabled') + button('close', 'Close') + button('publish', 'Publish')
        publish()
        await load()
        const box = document.querySelector('textarea')
        box.value = draft.Description
        box.addEventListener('input', () => { draft.Description = box.value; document.querySelector('#save').removeAttribute('disabled') })
        onClick('#save', save)
    }
    async function privacy() {
        const names = ${JSON.stringify(Object.keys(SAVED()).filter(name => name !== 'Description'))}
        main.innerHTML = names.map(name => box(name)).join('') + radio('Yes, I am using remote code', true) + radio('No, I am not using remote code', false)
            + box('Justification', 'readonly') + '<div hidden>' + box('Message AI Assistant', 'disabled') + '</div>'
            + '<v6_he-checkbox>I certify</v6_he-checkbox>' + button('save', 'Save &amp; Continue') + button('publish', 'Publish')
        publish()
        await load()
        const [yes, no] = document.querySelectorAll('[role=radio]')
        yes.setAttribute('aria-checked', 'false')
        no.setAttribute('aria-checked', 'true')
        for (const host of document.querySelectorAll('v6_he-text-area')) {
            const name = host.getAttribute('aria-label')
            // Trailing blank lines are kept as they were pasted
            if (names.includes(name)) host.value = (draft[name] || '') + '\\n\\n'
            // Outside the shadow root, so only an event that leaves it is heard
            host.addEventListener('input', () => { draft[name] = host.value })
        }
        onClick('#save', async () => { await save(); setTimeout(listings, 100) })
    }
    await (${JSON.stringify(form)} === 'privacy' ? privacy() : listings())`,
)

// Edge's list of extensions, whose rows arrive late, with each one's status
const edgeOverview = () => page(
    'Partner Center',
    '<table role="grid"><thead><tr><th>Name</th><th>Status</th><th>Ratings</th></tr></thead><tbody></tbody></table>',
    `await new Promise(r => setTimeout(r, 200))
    const row = (id, status) => \`<tr role="row"><td><a href="/en-us/dashboard/microsoftedge/\${id}/packages/dashboard">In review: \${id}</a></td><td>\${status}</td><td><a href="/en-us/dashboard/microsoftedge/\${id}/reviews">(0)</a></td></tr>\`
    document.querySelector('tbody').innerHTML = row('another', 'In review') + (${JSON.stringify(mode)} === 'unlisted' ? '' : row('item', ${JSON.stringify(mode === 'in-review' ? 'In review' : 'In the Store')}))`,
)

// CI has to run these. Elsewhere they need Google Chrome, and a sandbox that lets it start.
let chrome
let whyNot = chromeProgram() ? '' : 'no Google Chrome here'
if (!whyNot) {
    try {
        chrome = await openPublishingChrome({ flags: ['--headless=new'] })
    } catch (error) {
        whyNot = error.message
    }
}
if (whyNot && process.env.CI) throw new Error(`The form tests need Google Chrome: ${whyNot}`)

describe.skipIf(whyNot)('the form filler, in Chrome', { timeout: 30_000 }, () => {
    let origin
    beforeAll(async () => {
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
        origin = `http://127.0.0.1:${server.address().port}`
    })
    afterAll(async () => {
        await chrome.close()
        server.close()
        // Chrome can be writing its last files still
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
    })
    beforeEach(() => {
        drafts = { chrome: SAVED(), edge: SAVED() }
        mode = ''
        asked = []
    })

    const dashboard = store => openDashboard(chrome.page, store, IDS, origin)
    const answers = (changes = {}) => {
        const { Description, ...privacy } = { ...SAVED(), ...changes }
        const list = o => Object.entries(o).map(([box, text]) => ({ box, text }))
        return { description: list({ Description }), privacy: list(privacy) }
    }
    const CHANGES = { Description: 'A new description.\n\nWith "quotes", <b>tags</b> and 💡.', 'storage justification': 'A new reason.' }

    it('keeps one Chrome to a profile', async () => {
        expect(hasProfile()).toBe(true)
        await expect(openPublishingChrome({ flags: ['--headless=new'] })).rejects.toThrow('If a window of it is open, quit that one first')
    })

    describe.each(['chrome', 'edge'])('%s', store => {
        it('finds the forms as the files have them, and saves nothing', async () => {
            expect(await dashboard(store).differences(answers())).toEqual({ boxes: [], stops: [] })
            expect(await dashboard(store).fill(answers())).toEqual([])
            expect(asked).toEqual([])
        })

        it("names the boxes that differ, changing nothing", async () => {
            expect(await dashboard(store).differences(answers(CHANGES))).toEqual({ boxes: Object.keys(CHANGES), stops: [] })
            expect(asked).toEqual([])
            expect(drafts[store]).toEqual(SAVED())
        })

        it('puts the new text in and saves it, leaving the rest and never publishing', async () => {
            expect(await dashboard(store).fill(answers(CHANGES))).toEqual(Object.keys(CHANGES))
            expect(asked).toEqual([`${store} save`, `${store} save`])
            for (const [name, text] of Object.entries({ ...SAVED(), ...CHANGES })) expect(drafts[store][name].trim()).toBe(text)
            expect(await dashboard(store).differences(answers(CHANGES))).toEqual({ boxes: [], stops: [] })
        })

        it("says so when the store doesn't keep what was saved", async () => {
            mode = 'forgets'
            await expect(dashboard(store).fill(answers(CHANGES))).rejects.toThrow("didn't keep what was saved: Description")
        })

        it('says when it asks for a sign-in', async () => {
            mode = 'signed-out'
            await expect(dashboard(store).signedIn()).rejects.toThrow(SignInNeeded)
            await expect(dashboard(store).signedIn()).rejects.toThrow('asks you to sign in')
        })

        it('stops on an answer with no box, before saving', async () => {
            const more = answers(CHANGES)
            more.privacy.push({ box: 'tabs justification', text: 'Why tabs.' })
            // A new permission's comes with the upload
            expect(await dashboard(store).differences(more)).toEqual({ boxes: [...Object.keys(CHANGES), 'no box for "tabs justification"'], stops: [] })
            await expect(dashboard(store).fill(more)).rejects.toThrow('no box for "tabs justification"')
            // The listing, which comes first, would have been saved by then
            expect(asked).toEqual([])
        })

        it('looks at every form again once all are saved', async () => {
            mode = 'reverts'
            await expect(dashboard(store).fill(answers(CHANGES))).rejects.toThrow("didn't keep what was saved: Description")
        })
    })

    it("names an account that can't open the extension", async () => {
        await expect(openDashboard(chrome.page, 'chrome', { ...IDS, item: 'other' }, origin).signedIn()).rejects.toThrow("can't open this extension")
    })

    it('stops on a question the files have no answer to', async () => {
        mode = 'new-question'
        await expect(dashboard('chrome').fill(answers())).rejects.toThrow('no answer for "tabs justification"')
        // One about a permission can go away with the upload
        expect(await dashboard('chrome').differences(answers())).toEqual({ boxes: ['no answer for "tabs justification"'], stops: [] })
        // One of another kind counts until it's answered there
        mode = ''
        drafts.chrome['Describe the other user data'] = ''
        const why = 'no answer for "Describe the other user data"'
        await expect(dashboard('chrome').fill(answers())).rejects.toThrow(why)
        expect(await dashboard('chrome').differences(answers())).toEqual({ boxes: [], stops: [expect.stringContaining(why)] })
        drafts.chrome['Describe the other user data'] = 'None.'
        expect(await dashboard('chrome').fill(answers())).toEqual([])
        expect(asked).toEqual([])
    })

    it('stops when a save changes a tick, even to what another question has', async () => {
        mode = 'moves-ticks'
        await expect(dashboard('chrome').fill(answers(CHANGES))).rejects.toThrow('"on: Yes" is now "off: Yes"; "off: No" is now "on: No"')
    })

    it('says so when a form has no text yet', async () => {
        drafts.chrome['Single purpose description'] = ''
        await expect(dashboard('chrome').fill(answers(CHANGES))).rejects.toThrow('"Single purpose description" box stayed empty')
        expect(asked).toEqual([])
    })

    it('reads the forms of a version in review, and says they are locked when they differ', async () => {
        mode = 'in-review'
        expect(await dashboard('chrome').fill(answers())).toEqual([])
        expect(await dashboard('chrome').differences(answers())).toEqual({ boxes: [], stops: [] })
        await expect(dashboard('chrome').fill(answers(CHANGES))).rejects.toThrow('is locked')
        const { stops } = await dashboard('chrome').differences(answers(CHANGES))
        expect(stops).toEqual([expect.stringMatching(/is locked.* its listing /), expect.stringMatching(/is locked.* its privacy form /)])
        expect(asked).toEqual([])
    })

    it("reads a review at Edge from its list of extensions, since the forms don't show it", async () => {
        expect(await dashboard('edge').inReview()).toBe(false)
        mode = 'in-review'
        expect(await dashboard('edge').inReview()).toBe(true)
        mode = 'unlisted'
        expect(await dashboard('edge').inReview()).toBe(null)
        // Chrome's API tells
        mode = 'in-review'
        expect(await dashboard('chrome').inReview()).toBe(false)
    })

    it("doesn't choose between two languages' listings", async () => {
        mode = 'two-languages'
        const problem = dashboard('edge').fill(answers(CHANGES))
        await expect(problem).rejects.toThrow(FormProblem)
        await expect(problem).rejects.toThrow('more than one "Edit" button')
        expect(asked).toEqual([])
    })

    it('keeps a sign-in meant for one session', async () => {
        const url = `${origin}/sign-in`
        await chrome.page.goto(url)
        await chrome.page.run(() => void (document.cookie = 'session=kept'))
        await chrome.close()
        chrome = await openPublishingChrome({ flags: ['--headless=new'] })
        await chrome.page.goto(url)
        expect(await chrome.page.run(() => document.cookie)).toBe('session=kept')
    })
})
