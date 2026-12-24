// The modules tested with node's test runner (module.json's tests.node), run
// here as a repo that takes them runs them, with node --test: their files
// together in one folder, at the paths they get in a repo, since one module's
// code can use another's. Each runs against the modules' test cases:
// modules/<name>/test-cases.json, passed in <NAME>_TEST_CASES
// (REPORTS_TEST_CASES for reports).
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'

const MODULES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'modules')
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))

const modules = fs
    .readdirSync(MODULES)
    .filter(name => name !== 'core' && fs.existsSync(path.join(MODULES, name, 'module.json')))
    .map(name => ({ name, files: readJson(path.join(MODULES, name, 'module.json')).tests?.node || [] }))
    .filter(m => m.files.length)

describe("the modules' node:test tests", () => {
    let repo
    const env = { ...process.env, FORCE_COLOR: '0' }

    beforeAll(() => {
        repo = fs.mkdtempSync(path.join(os.tmpdir(), 'node-tests-'))
        fs.writeFileSync(path.join(repo, 'package.json'), '{ "type": "module" }\n')
        for (const { name } of modules) {
            fs.cpSync(path.join(MODULES, name, 'files'), repo, { recursive: true })
            const cases = path.join(MODULES, name, 'test-cases.json')
            if (fs.existsSync(cases)) env[`${name.toUpperCase().replace(/-/g, '_')}_TEST_CASES`] = cases
        }
    })
    afterAll(() => fs.rmSync(repo, { recursive: true, force: true }))

    it('include the reports module', () => {
        expect(modules.map(m => m.name)).toContain('reports')
    })

    it.each(modules)('pass for $name, with its test cases', { timeout: 120_000 }, ({ files }) => {
        const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...files], { cwd: repo, encoding: 'utf8', env })
        const out = r.stdout + r.stderr
        expect(r.status, out).toBe(0)
        expect(Number(out.match(/ℹ pass (\d+)/)?.[1]), out).toBeGreaterThan(0)
    })
})
