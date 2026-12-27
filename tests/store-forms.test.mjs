// The publish module's form filler (store-forms.mjs) in a real Chrome, on local
// copies of the two dashboards' pages: how each names its boxes and buttons, where
// it puts them (Edge in shadow roots), what it shows before its saved text arrives,
// and that a save sends the page's whole draft. The copies' "Publish" and "Submit
// for review" buttons work, so a test fails if the script ever presses one.
// The flow around it is tested in the module's own tests, with a stand-in Chrome.
// Edge's pictures are copied from Partner Center. Chrome's are drawn from no more than
// the names and the order of its buttons, so how it shows a picture is a guess.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import zlib from 'zlib'
import { VIDEO_BOX, picture, pngOf } from '../modules/publish/files/scripts/publishing/__tests__/publish-harness.mjs'
import { picturesFor, pixelsOf, uploadName } from '../modules/publish/files/scripts/publishing/pictures.mjs'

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

// The same picture written anew, as Google's picture host has it
function writtenAnew(bytes) {
    const chunks = []
    for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) chunks.push([bytes.toString('latin1', at + 4, at + 8), bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at))])
    const data = zlib.deflateSync(zlib.inflateSync(Buffer.concat(chunks.filter(([type]) => type === 'IDAT').map(([, part]) => part))), { level: 1 })
    return pngOf([chunks[0], ['tEXt', Buffer.from('Software\0a store')], ['IDAT', data.subarray(0, 30)], ['IDAT', data.subarray(30)], ['IEND', Buffer.alloc(0)]])
}

// The dashboards' side: each store's draft, the pictures in it ({ kind: [{ name, bytes }] }),
// and what's been asked of it
let drafts, shown, mode, asked, review
const kept = [] // every picture a page has shown, by its place here
const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const send = (body, status = 200, type = 'text/html; charset=utf-8') => res.writeHead(status, { 'content-type': type }).end(body)
    const [, store, action] = url.pathname.match(/^\/api\/(chrome|edge)\/(\w+)$/) || []
    if (store && action === 'draft') return send(JSON.stringify({ draft: drafts[store], mode, saves: asked.length }), 200, 'application/json')
    if (action === 'cancel') {
        // The answer takes a while, and Partner Center hears nothing of a request its page
        // called off by going elsewhere
        await new Promise(resolve => setTimeout(resolve, 400))
        if (res.destroyed) return
        asked.push(`${store} ${action}`)
        if (mode === 'keeps-review') return send('{}', 500, 'application/json')
        review.status = 'canceling'
        setTimeout(() => (review.status = 'draft'), 700)
        return send('{}', 200, 'application/json')
    }
    if (action === 'review') return send(JSON.stringify(review), 200, 'application/json')
    if (action === 'pictures' && req.method === 'GET') {
        const listed = list => list.map(({ name, bytes }) => ({ name, src: `/pictures/${kept.push(writtenAnew(bytes)) - 1}` }))
        return send(JSON.stringify(Object.fromEntries(Object.entries(shown[store]).map(([kind, list]) => [kind, listed(list)]))), 200, 'application/json')
    }
    if (url.pathname.startsWith('/pictures/')) return send(kept[url.pathname.split('/').pop()], 200, 'image/png')
    if (store && action.endsWith('Picture')) {
        const parts = []
        for await (const chunk of req) parts.push(chunk)
        const { kind, name, at } = Object.fromEntries(url.searchParams)
        asked.push(`${store} ${action} ${kind}`)
        await new Promise(resolve => setTimeout(resolve, 200))
        if (mode !== 'forgets') action === 'addPicture' ? (shown[store][kind] ||= []).push({ name, bytes: Buffer.concat(parts) }) : shown[store][kind].splice(at, 1)
        return send('{}', 200, 'application/json')
    }
    if (store) {
        let body = ''
        for await (const chunk of req) body += chunk
        asked.push(`${store} ${action}`)
        // Chrome's page sends the pictures it had by their address, and a new one whole
        if (action === 'pictures') {
            const bytesOf = src => (src.startsWith('data:') ? Buffer.from(src.split(',')[1], 'base64') : kept[src.split('/').pop()])
            if (mode !== 'forgets') shown[store] = Object.fromEntries(Object.entries(JSON.parse(body)).map(([kind, list]) => [kind, list.map(({ name, src }) => ({ name, bytes: bytesOf(src) }))]))
            return send('{}', 200, 'application/json')
        }
        if (action === 'save' && mode !== 'forgets') drafts[store] = JSON.parse(body)
        // As when another open page of the item saves what it still holds
        if (mode === 'reverts' && asked.length === 2) drafts[store].Description = SAVED().Description
        return send('{}', 200, 'application/json')
    }
    if (url.pathname.startsWith('/sign-in')) return send('<title>Sign in</title><input type="email">')
    const chrome = url.pathname.match(/^\/u\/(\d)\/webstore\/devconsole\/publisher\/item\/edit\/(listing|privacy)$/)
    // The second account signed in there has the item
    if (chrome) return mode === 'signed-out' ? res.writeHead(302, { location: signInPage() }).end() : chrome[1] === '1' ? send(chromePage(chrome[2])) : send('Error 404 (Not Found)!!1', 404)
    const edge = url.pathname.match(/^\/en-us\/dashboard\/microsoftedge\/item\/(listings|privacy|packages\/dashboard)$/)
    if (edge) return send(mode === 'signed-out' ? `<script>setTimeout(() => location.replace('${signInPage()}'), 50)</script>` : edge[1] === 'packages/dashboard' ? edgeOverview() : edgePage(edge[1]))
    send('Not here', 404)
})
// Another origin than the dashboards', as the real sign-in pages are
const signInPage = () => `http://localhost:${server.address().port}/sign-in`

const page = (title, body, script) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body>${body}<div id="toast"></div><script type="module">
    const toast = text => { document.querySelector('#toast').textContent = text }
    const post = (action, body = {}) => fetch('/api/' + STORE + '/' + action, { method: 'POST', body: JSON.stringify(body) })
    ${script}</script>`

// The pictures in Chrome's listing. This runs in the page. Each has a button that removes
// it, once a dialog that's there all along, hidden, has asked about it, and each kind a
// box that takes a file, hidden once there's no more room. Each change goes in at once and
// leaves the save off, or in one mode waits for the save.
async function chromePictures(mode, changed) {
    const pictures = await (await fetch('/api/chrome/pictures')).json()
    if (mode === 'no-pictures') return pictures
    const add = (parent, tag, set) => {
        const element = Object.assign(document.createElement(tag), set)
        parent.append(element)
        return element
    }
    const button = (parent, set) => add(parent, 'div', set).setAttribute('role', 'button')
    const dialog = add(document.body, 'div', { hidden: true, innerHTML: '<h2>Remove Image</h2><p>Are you sure you want to remove this image? This cannot be undone.</p><button>Cancel</button><button>Remove</button>' })
    dialog.setAttribute('role', 'dialog')
    const [cancel, remove] = dialog.querySelectorAll('button')
    cancel.onclick = () => { dialog.hidden = true }
    const ask = then => {
        remove.onclick = () => { dialog.hidden = true; then() }
        dialog.hidden = false
    }
    const keep = (action, about, body) => (mode === 'waits-for-save' ? changed() : fetch('/api/chrome/' + action + 'Picture?' + new URLSearchParams(about), { method: 'POST', body }))
    const main = document.querySelector('main')
    const KINDS = [['icon', 'Store icon', 'Drop icon here', 1], ['screenshots', 'Screenshot', 'Drop image here', 5], ['smallTile', 'Small promo tile', 'Drop image here', 1], ['largeTile', 'Marquee promo tile', 'Drop image here', 1]]
    for (const [kind, title, drop, most] of KINDS) {
        const section = add(main, 'section')
        const list = (pictures[kind] ||= [])
        const draw = () => {
            section.replaceChildren()
            list.forEach((picture, i) => {
                const one = add(section, 'div')
                add(add(one, 'div'), 'img', { src: picture.src, width: 80 })
                const name = title + (most > 1 ? ' ' + (i + 1) : '')
                button(one, { ariaLabel: 'Remove image ' + name, textContent: 'close', onclick: () => ask(async () => { await keep('remove', { kind, at: i }); list.splice(i, 1); draw() }) })
                if (most > 1) for (const way of ['left', 'right']) button(one, { ariaLabel: 'Reorder image move ' + way + ': ' + name })
            })
            const input = add(section, 'input', { type: 'file', accept: 'image/*', hidden: true })
            button(section, { textContent: drop, hidden: list.length >= most, onclick: () => mode === 'no-chooser' || input.click() })
            button(section, { ariaLabel: 'Close image upload status', hidden: true })
            input.onchange = () => {
                const reader = new FileReader()
                reader.onload = async () => {
                    const [file] = input.files
                    await keep('add', { kind, name: file.name }, file)
                    list.push({ name: file.name, src: reader.result })
                    draw()
                }
                reader.readAsDataURL(input.files[0])
            }
        }
        draw()
    }
    return pictures
}

// The pictures in Partner Center's, in the page too. A section is empty until the list has
// come, a removal is asked about in a dialog, and each change goes in at once.
async function edgePictures(mode) {
    const pictures = await (await fetch('/api/edge/pictures')).json()
    if (mode === 'no-pictures') return
    const KINDS = [['logo', 'app-logos', 'Extension Store logo', 1], ['smallTile', 'promo-tiles[size=Small]', 'Promotile', 1], ['screenshots', 'screenshots', 'Screenshot', 6], ['largeTile', 'promo-tiles[size=Large]', 'Promotile', 1]]
    const send = async (action, about, body) => {
        await fetch('/api/edge/' + action + 'Picture?' + new URLSearchParams(about), { method: 'POST', body })
        await edgePictures(mode)
    }
    for (const [kind, within, what, most] of KINDS) {
        const list = pictures[kind] || []
        const section = document.querySelector(within)
        const icon = (does, name) => '<button class="icon-button" type="button" aria-label="' + does + (most > 1 ? ' screenshot ' + name : '') + '"><span class="win-icon">.</span></button>'
        section.innerHTML = '<section><form><input class="fileuploader" type="file" accept=".png" hidden>'
            + list.map(({ name, src }) => '<div class="image-box"><img class="listingImage" width="80" alt="' + what + ' ' + name + '" src="' + src + '"><div class="asset-action-icons">' + icon('Magnify', name) + (most > 1 ? icon('Edit', name) : '') + icon('Delete', name) + '</div></div>').join('')
            + '<div class="image-box upload-placeholder" hidden><img></div>'
            + (list.length < most ? '<v6_he-button aria-label="Add image for ' + what + '">Add Image</v6_he-button>' : '') + '</form></section>'
        const input = section.querySelector('input')
        section.querySelector('v6_he-button')?.addEventListener('click', () => mode === 'no-chooser' || input.click())
        input.onchange = () => {
            section.querySelector('.upload-placeholder').hidden = false
            section.querySelector('v6_he-button').remove()
            send('add', { kind, name: input.files[0].name }, input.files[0])
        }
        section.querySelectorAll('[aria-label^=Delete]').forEach((button, at) => {
            button.onclick = () => {
                const dialog = document.createElement('mat-dialog-container')
                dialog.setAttribute('role', 'dialog')
                dialog.innerHTML = '<p>Delete this image?</p><v6_he-button>Confirm</v6_he-button><v6_he-button>Cancel</v6_he-button>'
                document.body.append(dialog)
                const [confirm, cancel] = dialog.querySelectorAll('v6_he-button')
                cancel.onclick = () => dialog.remove()
                confirm.onclick = () => { dialog.remove(); send('remove', { kind, at }) }
            }
        })
    }
}

// Chrome's: a label around each box, plain buttons in the header, and the saved text
// there from the start. A version in review locks the boxes. The privacy policy's box,
// for a single line like the video's, isn't one the script fills in.
const chromePage = form => page(
    'Edit item',
    `<header><button id="save" disabled>Save draft</button><button id="publish">Publish</button><button id="submit">Submit for review</button></header><main></main>`,
    `const STORE = 'chrome'
    const { draft, mode, saves } = await (await fetch('/api/chrome/draft')).json()
    const VIDEO = ${JSON.stringify(VIDEO_BOX.chrome)}
    const names = ${JSON.stringify(form)} === 'listing' ? ['Description'] : Object.keys(draft).filter(name => !['Description', VIDEO].includes(name))
    if (mode === 'new-question' && ${JSON.stringify(form)} === 'privacy') names.push('tabs justification')
    const main = document.querySelector('main')
    main.innerHTML = names.map(name => \`<label><div>\${name}<span>*</span></div><textarea maxlength="16000" \${mode === 'in-review' ? 'disabled' : ''}></textarea><div>0/1,000</div></label>\`).join('')
        + (${JSON.stringify(form)} === 'listing' ? \`<label><div>\${VIDEO}</div><span><input type="text" id="video" placeholder="Youtube URL" \${mode === 'in-review' ? 'disabled' : ''}></span><div>Enter a YouTube video URL.</div></label>\` : '')
        + '<label><input type="checkbox" checked>I certify</label><label>Privacy policy URL<input type="text" value="https://example.com"></label>'
        // Two questions with the same choices. In one mode a save changes the first one's.
        + [mode !== 'moves-ticks' || !saves, false].map((yes, i) => ['Yes', 'No'].map(choice => \`<label><input type="radio" name="q\${i}" \${(choice === 'Yes') === yes ? 'checked' : ''}>\${choice}</label>\`).join('')).join('')
    main.querySelectorAll('textarea, #video').forEach((box, i) => {
        const name = box.id === 'video' ? VIDEO : names[i]
        box.value = draft[name] || ''
        // The page knows of a change by its event, not by looking
        box.addEventListener('input', () => { draft[name] = box.value; save.disabled = false })
    })
    const save = document.querySelector('#save')
    let hasNewPictures = false
    const pictures = ${JSON.stringify(form)} === 'listing' && await (${chromePictures})(mode, () => { hasNewPictures = true; save.disabled = false })
    save.addEventListener('click', async () => { toast('Saving item...'); await (hasNewPictures ? post('pictures', pictures) : post('save', draft)); toast('Item saved.') })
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
    ${edgePictures}
    async function details() {
        const line = name => \`<df-pix-input><div class="input-counter"><input class="form-control" type="text" name="\${name}" title="\${name}" aria-label="\${name}"></div></df-pix-input>\`
        main.innerHTML = '<h1>Details for English (United States)</h1>' + line('Extension name') + '<textarea aria-label="Description" title="Description"></textarea>' + line(${JSON.stringify(VIDEO_BOX.edge)})
            + '<v6_he-text-area label="Provide inputs to generate description (optional)"></v6_he-text-area>'
            + '<app-logos></app-logos><promo-tiles size="Small"></promo-tiles><screenshots></screenshots><promo-tiles size="Large"></promo-tiles>'
            + button('save', 'Save draft', 'disabled') + button('close', 'Close') + button('publish', 'Publish')
        publish()
        await load()
        const VIDEO = ${JSON.stringify(VIDEO_BOX.edge)}
        const box = document.querySelector('textarea')
        const video = document.querySelector(\`[aria-label="\${VIDEO}"]\`)
        box.value = draft.Description
        video.value = draft[VIDEO] || ''
        box.addEventListener('input', () => { draft.Description = box.value; document.querySelector('#save').removeAttribute('disabled') })
        // Taken in only as you leave the box
        video.addEventListener('blur', () => { draft[VIDEO] = video.value; document.querySelector('#save').removeAttribute('disabled') })
        onClick('#save', save)
        setTimeout(() => edgePictures(${JSON.stringify(mode)}), 300)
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

// Edge's overview of the item, with a card for each of its submissions, as Partner
// Center builds it: the cards first, then their versions, then whether a review may be
// canceled, and with it that one's status. "Cancel submission" asks in a dialog, whose
// buttons are slotted into its shadow root, the first one of the same name. Once it's
// taken, the cards go and come back, and only a page opened again shows that it's over.
const edgeOverview = () => page(
    'Partner Center',
    `<app-extension-overview><ul></ul><v6_he-dialog><p></p><div slot="footer"><v6_he-button id="confirm"></v6_he-button><v6_he-button id="close">Close</v6_he-button></div></v6_he-dialog></app-extension-overview>`,
    `const STORE = 'edge'
    const later = ms => new Promise(r => setTimeout(r, ms))
    customElements.define('v6_he-button', class extends HTMLElement {
        constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<button type="button"><span><slot></slot></span></button>' }
        get disabled() { return this.hasAttribute('disabled') }
    })
    customElements.define('v6_he-dialog', class extends HTMLElement {
        static observedAttributes = ['open']
        constructor() {
            super()
            this.attachShadow({ mode: 'open' }).innerHTML = '<div class="dialog" hidden><div class="dialog__panel" role="dialog"><h2>Cancel submission?</h2><v6_he-button aria-label="Close"></v6_he-button><slot></slot><footer><slot name="footer"></slot></footer></div></div>'
        }
        attributeChangedCallback() { this.shadowRoot.firstElementChild.hidden = !this.hasAttribute('open') }
    })
    const ul = document.querySelector('ul')
    const dialog = document.querySelector('v6_he-dialog')
    const confirm = document.querySelector('#confirm')
    const LABELS = { live: 'Live', 'in review': 'In review\\u200b', draft: 'In draft', canceling: "We're cancelling the submission. Cancellation may take 5–10 minutes to complete. Please refresh this page after that time to see the updated status." }
    let asks
    const ask = what => { asks = what; confirm.textContent = ' ' + what + ' '; dialog.setAttribute('open', 'true') }
    const button = (text, extra = '') => \`<v6_he-button \${extra}>\${text}</v6_he-button>\`
    async function show() {
        ul.innerHTML = ''
        await later(100)
        const review = await (await fetch('/api/edge/review')).json()
        const cards = [{ version: '1.0.1', status: 'live' }, ...(review.version ? [review] : []), ...(review.draft ? [{ version: review.draft, status: 'draft' }] : [])]
        ul.innerHTML = cards.map(({ status }) => \`<li><app-extension-overview-card><div class="overview-card"><div id="overview-card-header">
            <div class="extension-name"><span><span style="text-transform: uppercase"><span>Update</span><span> - </span></span><span>In review 2.0 </span></span><span>Version</span><span> undefined</span></div>
            <div><div id="extension-status"><div class="review-title">\${['in review', 'canceling'].includes(status) ? '' : LABELS[status]}</div></div>
            <div class="action-button">\${{ live: button('Unpublish'), draft: button('Discard draft') + button('Publish') }[status] || ''}</div></div>
            </div></div></app-extension-overview-card></li>\`).join('')
        for (const b of ul.querySelectorAll('v6_he-button')) b.addEventListener('click', () => post(b.textContent.replace(' ', '-').toLowerCase()))
        await later(100)
        ul.querySelectorAll('.extension-name > span:last-child').forEach((span, i) => { span.textContent = ' ' + cards[i].version })
        const at = cards.indexOf(review)
        if (at < 0) return
        await later(200)
        const card = ul.querySelectorAll('app-extension-overview-card')[at]
        card.querySelector('.review-title').textContent = LABELS[review.status]
        const isAllowed = review.status === 'in review' && ${JSON.stringify(mode)} !== 'no-cancel'
        card.querySelector('.action-button').innerHTML = button('Update') + button('Cancel submission', isAllowed ? '' : 'disabled')
        const cancel = card.querySelector('.action-button').lastElementChild
        cancel.addEventListener('click', () => { if (!cancel.disabled) ask('Cancel submission') })
    }
    confirm.addEventListener('click', async () => {
        dialog.removeAttribute('open')
        if (asks !== 'Cancel submission') return
        for (const b of ul.querySelectorAll('v6_he-button')) b.setAttribute('disabled', '')
        const { ok } = await post('cancel')
        if (ok) await show()
        else ul.innerHTML = ''
    })
    document.querySelector('#close').addEventListener('click', () => dialog.removeAttribute('open'))
    if (${JSON.stringify(mode)} !== 'no-cards') await show()`,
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
        shown = { chrome: {}, edge: {} }
        mode = ''
        asked = []
        review = {}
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

        it("puts a video's address in the listing's box for one, and leaves that alone without one", async () => {
            const box = VIDEO_BOX[store]
            const link = 'https://www.youtube.com/watch?v=1234567890A'
            const withVideo = (changes, text = link) => {
                const { description, privacy } = answers(changes)
                return { description: [...description, { box, text }], privacy }
            }
            expect(await dashboard(store).differences(withVideo())).toEqual({ boxes: [box], stops: [] })
            expect(await dashboard(store).fill(withVideo())).toEqual([box])
            expect(asked).toEqual([`${store} save`])
            expect(drafts[store]).toEqual({ ...SAVED(), [box]: link })
            expect(await dashboard(store).fill(withVideo())).toEqual([])
            // Text without one leaves it there, and another one goes in beside the text
            expect(await dashboard(store).fill(answers(CHANGES))).toEqual(Object.keys(CHANGES))
            expect(drafts[store][box]).toBe(link)
            const other = link.replace('A', 'B')
            expect(await dashboard(store).fill(withVideo({}, other))).toEqual(['Description', box, 'storage justification'])
            expect(drafts[store][box]).toBe(other)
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

    describe.each(['chrome', 'edge'])("%s's pictures", store => {
        const root = path.join(profile, 'files')
        const FILES = { icon: 'icon.png', logo: 'logo.png', smallTile: 'small.png', largeTile: 'large.png', screenshots: ['one.png', 'two.png', 'three.png'] }
        const NAMES = [store === 'chrome' ? 'icon' : 'logo', 'small promo tile', 'large promo tile', 'screenshots']
        const [mark] = NAMES
        let wanted, right
        beforeAll(() => {
            fs.mkdirSync(root, { recursive: true })
            for (const [kind, files] of Object.entries(FILES)) for (const file of [files].flat()) fs.writeFileSync(path.join(root, file), picture(kind, file))
            wanted = picturesFor(store, FILES, root)
            right = Object.fromEntries(wanted.map(({ kind, files }) => [kind, files.map(file => ({ name: uploadName(file), bytes: file.bytes }))]))
        })
        const other = (kind, name) => ({ name, bytes: picture(kind, name) })
        // What the store shows, each by its pixels, whatever became of the file on the way
        const pixels = pictures => Object.fromEntries(Object.entries(pictures).map(([kind, list]) => [kind, list.map(({ bytes }) => pixelsOf(bytes))]))
        // Only the large tile and the first screenshot are right
        const outdated = () => ({
            [mark]: [other(mark, 'old.png')],
            smallTile: [],
            largeTile: right.largeTile,
            screenshots: [right.screenshots[0], other('screenshots', 'old.png'), other('screenshots', 'older.png'), other('screenshots', 'oldest.png')],
        })

        it('go in where they differ, in order, and the rest stays', async () => {
            shown[store] = outdated()
            const changed = NAMES.filter(name => name !== 'large promo tile')
            expect(await dashboard(store).setPictures(wanted)).toEqual(changed)
            expect(pixels(shown[store])).toEqual(pixels(right))
            // Edge knows them by their names
            if (store === 'edge') expect(Object.values(shown.edge).flat().map(({ name }) => name).toSorted()).toEqual(Object.values(right).flat().map(({ name }) => name).toSorted())
            const changes = (action, kind, times) => Array(times).fill(`${store} ${action}Picture ${kind}`)
            expect(asked).toEqual([...changes('remove', mark, 1), ...changes('add', mark, 1), ...changes('add', 'smallTile', 1), ...changes('remove', 'screenshots', 3), ...changes('add', 'screenshots', 2)])

            asked = []
            expect(await dashboard(store).setPictures(wanted)).toEqual([])
            expect(await dashboard(store).pictureDifferences(wanted)).toEqual([])
            expect(asked).toEqual([])
        })

        it.runIf(store === 'chrome')('go in with a save, should its page wait for one', async () => {
            mode = 'waits-for-save'
            shown[store] = outdated()
            expect(await dashboard(store).setPictures(wanted)).toEqual(NAMES.filter(name => name !== 'large promo tile'))
            expect(pixels(shown[store])).toEqual(pixels(right))
            expect(asked).toEqual(['chrome pictures'])
        })

        it('are named where they differ, changing nothing, and only the kinds asked about', async () => {
            shown[store] = outdated()
            expect(await dashboard(store).pictureDifferences(wanted)).toEqual(NAMES.filter(name => name !== 'large promo tile'))
            expect(await dashboard(store).pictureDifferences(wanted.filter(({ kind }) => kind === 'smallTile'))).toEqual(['small promo tile'])
            expect(await dashboard(store).pictureDifferences([])).toEqual([])
            expect(pixels(shown[store])).toEqual(pixels(outdated()))
            expect(asked).toEqual([])
        })

        it("stop it when the store doesn't keep them", async () => {
            mode = 'forgets'
            // Edge's page shows what the store has after each change, and Chrome's what you did
            await expect(dashboard(store).setPictures(wanted.slice(0, 1))).rejects.toThrow(store === 'edge' ? "didn't take the change to the listing's logo" : "didn't keep the pictures: icon")
        })

        it("stop it when the page doesn't show where they go, or asks for no file", async () => {
            mode = 'no-chooser'
            await expect(dashboard(store).setPictures(wanted)).rejects.toThrow(`didn't ask for a file for the listing's ${mark}`)
            mode = 'no-pictures'
            const problem = dashboard(store).setPictures(wanted)
            await expect(problem).rejects.toThrow(FormProblem)
            await expect(problem).rejects.toThrow("didn't show its listing's pictures")
            expect(asked).toEqual([])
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

    it("reads the version in review from Edge's overview, since the forms don't show it", async () => {
        expect(await dashboard('edge').versionInReview()).toBe('')
        review = { version: '1.0.2', status: 'in review' }
        expect(await dashboard('edge').versionInReview()).toBe('1.0.2')
        // Beside a draft of the next one
        review.draft = '1.0.3'
        expect(await dashboard('edge').versionInReview()).toBe('1.0.2')
        review.status = 'canceling'
        expect(await dashboard('edge').versionInReview()).toBe('1.0.2')
        // Chrome's API tells
        expect(await dashboard('chrome').versionInReview()).toBe('')
        mode = 'no-cards'
        await expect(dashboard('edge').versionInReview()).rejects.toThrow("didn't show its overview")
        mode = 'signed-out'
        await expect(dashboard('edge').versionInReview()).rejects.toThrow(SignInNeeded)
        expect(asked).toEqual([])
    })

    it("cancels a review at Edge, and returns once it's over", async () => {
        await dashboard('edge').cancelReview()
        expect(asked).toEqual([])
        review = { version: '1.0.2', status: 'in review', draft: '1.0.3' }
        await dashboard('edge').cancelReview()
        expect(review.status).toBe('draft')
        expect(await dashboard('edge').versionInReview()).toBe('')
        // One that's being canceled already is waited for
        review = { version: '1.0.2', status: 'canceling' }
        setTimeout(() => (review.status = 'draft'), 1500)
        await dashboard('edge').cancelReview()
        expect(review.status).toBe('draft')
        // Nothing but the one cancel was asked of it: no publish, no discarded draft
        expect(asked).toEqual(['edge cancel'])
    })

    it("says so when Edge doesn't cancel a review", async () => {
        review = { version: '1.0.2', status: 'in review' }
        mode = 'no-cancel'
        await expect(dashboard('edge').cancelReview()).rejects.toThrow('"Cancel submission" button is off')
        expect(asked).toEqual([])
        mode = 'keeps-review'
        await expect(dashboard('edge').cancelReview()).rejects.toThrow("as if it hadn't been asked")
        expect(asked).toEqual(['edge cancel'])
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
