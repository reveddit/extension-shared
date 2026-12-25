// Synced from the shared source (see shared.json): change it there, not here.
//
// The stand-ins that hide Reddit's ids in a diagnostic log (src/lib/reddit-ids.js).
// (The form of this test for node's test runner, which this repo uses.)
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { idHider } from '../src/lib/reddit-ids.js'

describe('hiding post and comment ids', () => {
    it('gives each id one stand-in throughout, in fullnames and in reddit paths, made anew for each copy', () => {
        const hide = idHider()
        // The lookups' coverage floors are ids as numbers
        const floor = parseInt('abc123', 36)
        const text = hide(
            'absent item verdict t1_abc123: removed; id=t3_post9,t1_abc123\n' +
                'bridge: /r/sub/comments/post9/a_title/abc123/ -> members-only community, answered 403\n' +
                'thread /comments/post9/_/abc123.json, partial /svc/shreddit/comments/r/sub/post9/abc123?render-mode=partial\n' +
                'title="Kept my deposit : r/sub" canonical="/r/sub/comments/zzz7/kept_my_deposit/" removed_t1_def\n' +
                `www lookup: coverage t1=${floor} t3=0; second account: 3 listed (floor t1 ${floor}, t3 Infinity)\n` +
                `encoded ?id=t3_post9%2Ct1_abc123, json {"t1":${floor}}, path /comments/t3_post9/\n` +
                'newest /svc/shreddit/comments/r/sub/post9?sort=new, /svc/shreddit/comments/user/someone/post9/abc123?sort=new\n' +
                'feeds /new/?sort=new&after=dDFfYWJjMTIz&name=someone, /user/someone/comments.json?limit=100&after=t1_abc123',
        )
        const comment = text.match(/c_[0-9a-z]{8}/)[0]
        const post = text.match(/p_[0-9a-z]{8}/)[0]
        const has = part => assert.ok(text.includes(part), `${part}\n\nisn't in\n\n${text}`)
        assert.doesNotMatch(text, /abc123|post9|zzz7|t1_def|t[13]_|a_title|deposit|dDFf/)
        assert.ok(!text.includes(String(floor)), text)
        has(`coverage t1=${comment} t3=0; second account: 3 listed (floor t1 ${comment}, t3 Infinity)`)
        assert.equal(text.split(comment).length, 12)
        assert.equal(text.split(post).length, 9)
        // Slugs and titles would find the post by search
        has(`/r/sub/comments/${post}/_/${comment}/ -> members-only`)
        has('title=(hidden) canonical="/r/sub/comments/p_')
        has(`/comments/${post}/_/${comment}.json`)
        has(`/svc/shreddit/comments/r/sub/${post}/${comment}?render-mode=partial`)
        has(`/svc/shreddit/comments/r/sub/${post}?sort=new, /svc/shreddit/comments/user/someone/${post}/${comment}?sort=new`)
        has(`&after=(hidden)&name=someone, /user/someone/comments.json?limit=100&after=${comment}`)
        // A stand-in already in a path stays whole
        has(`?id=${post}%2C${comment}, json {"t1":${comment}}, path /comments/${post}/`)
        assert.equal(new Set(text.match(/[cp]_[0-9a-z]{8}/g)).size, 4)
        // Another copy, other stand-ins: nothing ties one to the id
        assert.notEqual(idHider()('t1_abc123'), comment)
    })

    it('leaves a log whose ids are hidden already as it is', () => {
        const once = idHider()('t1_abc123 gone, /r/sub/comments/post9/a_title/abc123/, coverage t1=623741, title="A title", ?after=dDFf')
        assert.doesNotMatch(once, /abc123|post9|623741|A title|dDFf/)
        assert.equal(idHider()(once), once)
    })
})
