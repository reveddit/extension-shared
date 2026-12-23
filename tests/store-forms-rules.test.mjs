// The form filler's rules for what a page can do at the wrong moment: change while
// it's looked at, lose a box or a tick, or go away. The page here is a stand-in that
// does it on cue. tests/store-forms.test.mjs has the rest, in a real Chrome.
import { describe, expect, it } from 'vitest'

process.env.PUBLISH_FORMS_SPEEDUP = '50'
const { openDashboard } = await import('../modules/publish/files/scripts/publishing/store-forms.mjs')

const FORMS = {
    listing: { boxes: [{ name: 'Description', value: 'The text.', open: true }], ticks: [] },
    privacy: { boxes: [{ name: 'Single purpose description', value: 'The purpose.', open: true }], ticks: ['on: I certify', 'on: Yes', 'off: No'] },
}
const ANSWERS = { description: [{ box: 'Description', text: 'New text.' }], privacy: [{ box: 'Single purpose description', text: 'The purpose.' }] }

// Chrome's dashboard, holding FORMS and keeping what's saved. `look` changes what a form
// shows: it gets the form's name, what it holds, how often it's been opened and how often
// it's been looked at since. Any other job can be replaced. `did` lists what was done.
function standIn({ look = (_, form) => form, ...jobs } = {}) {
    const held = structuredClone(FORMS)
    const opened = { listing: 0, privacy: 0 }
    const did = []
    let form, path, looks
    const page = {
        closed: () => false,
        async goto(url) {
            path = new URL(url).pathname
            form = path.split('/').pop()
            opened[form] += 1
            looks = 0
        },
        async run(_, job, options) {
            did.push(job)
            if (job === 'read') return { origin: 'https://chrome.google.com', path, status: 200, buttons: [], ...look(form, structuredClone(held[form]), opened[form], ++looks) }
            if (jobs[job]) return jobs[job](options, page)
            if (job === 'fill') held[form].boxes[0].value = options.text
            return job === 'press' ? 'pressed' : true
        },
    }
    const dashboard = openDashboard(page, 'chrome', { publisher: 'publisher', item: 'item' })
    return { did, dashboard, done: job => did.filter(d => d === job).length }
}

describe('the form filler', () => {
    it('fills in what differs, as a page that behaves shows it', async () => {
        const { dashboard, done } = standIn()
        expect(await dashboard.fill(ANSWERS)).toEqual(['Description'])
        expect([done('fill'), done('press')]).toEqual([1, 1])
    })

    it('takes a form as loaded once it has stayed the same for a while', async () => {
        // Half its text and no ticks for less than it takes to settle. That goes by the
        // clock, as the rule does: a slow timer can't make the half last long enough.
        let since
        const late = (_, form, times, looks) => {
            if (looks === 1) since = Date.now()
            return Date.now() - since < 15 ? { boxes: form.boxes.map(box => ({ ...box, value: box.value.slice(0, 5) })), ticks: [] } : form
        }
        const { dashboard } = standIn({ look: late })
        expect(await dashboard.differences({ ...ANSWERS, description: [{ box: 'Description', text: 'The text.' }] })).toEqual({ boxes: [], stops: [] })
        expect(await dashboard.fill(ANSWERS)).toEqual(['Description'])
    })

    it('stops when a save takes a tick away, or adds one', async () => {
        const after = change => standIn({ look: (_, form, times) => (times < 2 ? form : { ...form, ticks: change(form.ticks) }) }).dashboard.fill(ANSWERS)
        await expect(after(ticks => ticks.slice(0, -1))).rejects.toThrow('"off: No" is now "nothing"')
        await expect(after(ticks => [...ticks, 'on: Another'])).rejects.toThrow('"nothing" is now "on: Another"')
    })

    it("doesn't save when a box goes away while it's being filled in", async () => {
        const { dashboard, done } = standIn({ fill: () => false })
        await expect(dashboard.fill(ANSWERS)).rejects.toThrow("changed while it was being filled in, so it wasn't saved")
        expect(done('press')).toBe(0)
    })

    it('stops on two boxes of one name, which could take its answer either way', async () => {
        const { dashboard, done } = standIn({ look: (name, form) => ({ ...form, boxes: [...form.boxes, ...(name === 'listing' ? form.boxes : [])] }) })
        await expect(dashboard.fill(ANSWERS)).rejects.toThrow('2 boxes for "Description"')
        expect((await dashboard.differences(ANSWERS)).stops).toEqual([expect.stringContaining('2 boxes for "Description"')])
        expect(done('fill')).toBe(0)
    })

    it("stops at the question about remote code, which an upload doesn't settle, once it's open", async () => {
        const asking = open => standIn({ look: (name, form) => (name === 'privacy' ? { ...form, boxes: [...form.boxes, { name: 'Justification', value: '', open }] } : form) })
        expect(await asking(false).dashboard.fill(ANSWERS)).toEqual(['Description'])
        const why = 'no answer for "Justification"'
        await expect(asking(true).dashboard.fill(ANSWERS)).rejects.toThrow(why)
        expect(await asking(true).dashboard.differences(ANSWERS)).toEqual({ boxes: ['Description'], stops: [expect.stringContaining(why)] })
    })

    it('looks at a form again right before it fills it in', async () => {
        const question = { name: 'tabs justification', value: '', open: true }
        const { dashboard, done } = standIn({ look: (name, form, times) => (name === 'listing' && times > 1 ? { ...form, boxes: [...form.boxes, question] } : form) })
        await expect(dashboard.fill(ANSWERS)).rejects.toThrow('no answer for "tabs justification"')
        expect(done('fill')).toBe(0)
    })

    it('stops waiting for the word that it saved once Chrome is gone', async () => {
        const gone = (_, page) => {
            page.closed = () => true
            page.goto = async () => {
                throw new Error('The publishing Chrome quit.')
            }
            throw new Error('The publishing Chrome quit.')
        }
        const { dashboard, done } = standIn({ says: gone })
        await expect(dashboard.fill(ANSWERS)).rejects.toThrow('The publishing Chrome quit.')
        expect(done('says')).toBe(1)
    })

    it('says which HTTP status a page came with instead of its form', async () => {
        const { dashboard } = standIn({ look: () => ({ status: 503, boxes: [], ticks: [] }) })
        await expect(dashboard.signedIn()).rejects.toThrow('answered with HTTP 503 instead of its listing')
    })
})
