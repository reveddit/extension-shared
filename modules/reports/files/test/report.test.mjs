// Synced from the shared source (see shared.json): change it there, not here.
//
// The report page's reading of the extension's link (src/lib/report.js): the
// details after #r=, and the stand-ins that hide ids.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cutDetails, idHider, readDetails } from '../src/lib/report.js'

// as the extension's report.ts builds the link
const link = d => `#r=${Buffer.from(JSON.stringify(d)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`

test('reads the details the extension put after #r=', () => {
    const d = { v: '0.0.6', b: 'Chrome 142, macOS', s: 'Checks every 1 min ✓', l: '11-14 10:05 check · #1000000000000000005 missing 😀', t: 1 }
    const details = { v: d.v, b: d.b, s: d.s, l: d.l }
    assert.deepEqual(readDetails(link(d), 20000), { details, idsHidden: false })
    // h says the extension hid the ids: nothing but true does
    assert.deepEqual(readDetails(link({ ...d, h: true }), 20000), { details, idsHidden: true })
    for (const h of [false, 1, 'true', null]) assert.equal(readDetails(link({ ...d, h }), 20000).idsHidden, false, String(h))
})

test('caps each field, and drops anything that is not text', () => {
    const sent = { v: 'v'.repeat(100), b: 7, s: 's'.repeat(5000), l: 'l'.repeat(60000), extra: 'x' }
    for (const logChars of [20000, 50000]) {
        const d = readDetails(link(sent), logChars).details
        // as the handler cuts what it's sent
        assert.deepEqual(d, cutDetails(sent, logChars))
        assert.deepEqual(Object.keys(d), ['v', 'b', 's', 'l'])
        assert.deepEqual([d.v.length, d.b, d.s.length, d.l.length], [40, '', 3000, logChars])
    }
})

test('anything else in the address is no details', () => {
    const notJson = `#r=${Buffer.from('not json').toString('base64url')}`
    for (const hash of ['', '#', '#r=', '#r=***', '#r=not json!', '#x=abc', notJson, link('just a string'), link(null), link(7)]) {
        assert.equal(readDetails(hash, 20000), null, hash)
    }
})

test('hides each id behind one stand-in, the same throughout a report', () => {
    let n = 0
    const hide = idHider(() => `#x${n++}`)
    assert.equal(hide('#123 seen · #456 gone · #123 gone'), '#x0 seen · #x1 gone · #x0 gone')
    // and in the next text from the same report
    assert.equal(hide('then #456'), 'then #x1')
})

test('a stand-in starts with a letter, so it is never read as an id again', () => {
    const hide = idHider()
    const once = hide('#1000000000000000005 and #1000000000000000006 and #1000000000000000005')
    assert.match(once, /^#[a-z][a-z0-9]{5} and #[a-z][a-z0-9]{5} and #[a-z][a-z0-9]{5}$/)
    const [a, b, c] = once.match(/#[a-z][a-z0-9]{5}/g)
    assert.equal(a, c)
    assert.notEqual(a, b)
    assert.equal(hide(once), once)
})

test('two ids never share a stand-in, and stand-ins differ between reports', () => {
    const picks = ['#aaaaaa', '#aaaaaa', '#bbbbbb']
    const hide = idHider(() => picks.shift())
    assert.equal(hide('#1 #2'), '#aaaaaa #bbbbbb')
    assert.notEqual(idHider()('#1'), idHider()('#1'))
})
