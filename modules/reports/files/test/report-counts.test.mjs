// Synced from the shared source (see shared.json): change it there, not here.
//
// The hour's counts of reports (src/lib/report-counts.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { admitCounts } from '../src/lib/report-counts.js'

test('the counts start over each hour, and a count is never changed in place', () => {
    const caps = { perSender: 2, keptPerHour: 3, filedPerHour: 1 }
    let counts = null
    for (let i = 0; i < 2; i++) counts = admitCounts(counts, 'a', 7, caps).counts
    assert.equal(admitCounts(counts, 'a', 7, caps).ok, false)
    const next = admitCounts(counts, 'a', 8, caps)
    assert.equal(next.ok, true)
    assert.deepEqual(next.counts, { hour: 8, kept: 1, filed: 1, senders: { a: 1 } })
    // one more report from someone else: a new count, the old one as it was
    const before = JSON.stringify(counts)
    const added = admitCounts(counts, 'b', 7, caps)
    assert.deepEqual(added.counts, { hour: 7, kept: 3, filed: 1, senders: { a: 2, b: 1 } })
    assert.equal(JSON.stringify(counts), before)
})

test("a sender's cap comes before the site's, and past the filed cap a report is still kept", () => {
    const caps = { perSender: 1, keptPerHour: 2, filedPerHour: 1 }
    let r = admitCounts(null, 'a', 1, caps)
    assert.deepEqual([r.ok, r.file], [true, true])
    r = admitCounts(r.counts, 'b', 1, caps)
    assert.deepEqual([r.ok, r.file], [true, false])
    assert.deepEqual([admitCounts(r.counts, 'a', 1, caps).why, admitCounts(r.counts, 'c', 1, caps).why], ['sender', 'site'])
})
