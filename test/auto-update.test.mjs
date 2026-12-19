import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  apply,
  chooseUpdate,
  isSuccessfulUpdate,
  normalizePackages,
  normalizeSelectionMode,
  registryBundles,
  runCheck,
  stateFilePath,
  summarizeOutcome,
} from '../index.js'

const listed = versions => ({
  status: 'listed',
  installed: '1.0.0',
  registry: 'https://registry.example.invalid',
  attempts: [],
  versions,
  omitted: 0,
})

test('chooseUpdate picks the newest stable, compatible, non-deprecated bundle', () => {
  const list = listed([
    { version: '3.0.0', bundle: true, prerelease: true, tags: ['next'] },
    { version: '2.2.0', bundle: true, prerelease: false, deprecated: 'broken', tags: [] },
    { version: '2.1.0', bundle: true, prerelease: false, incompatible: { name: 'x' }, tags: [] },
    { version: '2.0.0', bundle: false, prerelease: false, tags: [] },
    { version: '1.9.0', bundle: true, prerelease: false, tags: ['latest'] },
    { version: '1.8.0', bundle: true, prerelease: false, tags: [] },
  ])
  assert.equal(chooseUpdate(list).version, '1.9.0')
  assert.equal(chooseUpdate({ status: 'refused' }), undefined)
  assert.equal(chooseUpdate(listed([])), undefined)
})

test('isSuccessfulUpdate requires an installed update with no error', () => {
  assert.equal(isSuccessfulUpdate({ step: 'install', result: { application: 'applied' } }), true)
  assert.equal(isSuccessfulUpdate({ step: 'install', result: { application: 'restart-required' } }), true)
  assert.equal(isSuccessfulUpdate({ step: 'install', result: { application: 'overridden' } }), true)
  assert.equal(isSuccessfulUpdate({ step: 'install', result: { application: 'failed', error: { code: 'x' } } }), false)
  assert.equal(isSuccessfulUpdate({ step: 'check', result: { application: 'failed' } }), false)
})

test('runCheck updates only eligible registry bundles, one by one', async () => {
  const calls = []
  const manager = {
    async listBundles() {
      return [
        { name: 'alpha', version: '1.0.0', update: 'registry' },
        { name: 'beta', version: '1.0.0', update: 'registry' },
        { name: 'linked', version: '1.0.0' },
        { name: 'gitpkg', version: '1.0.0', update: 'git' },
        { name: 'official', version: '1.0.0' },
        { name: 'dsh-plugin-auto-update', version: '0.1.0', update: 'registry' },
      ]
    },
    async listVersions(name) {
      if (name === 'alpha') {
        return listed([
          { version: '2.0.0', bundle: true, prerelease: false, tags: ['latest'] },
          { version: '1.9.0', bundle: true, prerelease: false, tags: [] },
        ])
      }
      return listed([
        { version: '2.0.0', bundle: true, prerelease: true, tags: ['next'] },
        { version: '1.5.0', bundle: false, prerelease: false, tags: [] },
      ])
    },
    async updateBundle(name, version, options) {
      calls.push([name, version, options])
      return {
        from: '1.0.0',
        to: version,
        step: 'install',
        result: { changed: true, application: 'applied', stage: 'install', target: name },
      }
    },
  }

  const report = await runCheck(manager, { maxUpdatesPerRun: 5 })
  assert.equal(report.status, 'ok')
  assert.equal(report.checkedCount, 2)
  assert.equal(report.updated, 1)
  assert.deepEqual(calls, [['alpha', '2.0.0', { registry: 'https://registry.example.invalid' }]])
  assert.equal(report.checked[0].status, 'updated')
  assert.equal(report.checked[1].status, 'up-to-date')
})

test('runCheck records a failed update and continues with the next bundle', async () => {
  const manager = {
    async listBundles() {
      return [
        { name: 'bad', version: '1.0.0', update: 'registry' },
        { name: 'good', version: '1.0.0', update: 'registry' },
      ]
    },
    async listVersions() {
      return listed([{ version: '2.0.0', bundle: true, prerelease: false, tags: ['latest'] }])
    },
    async updateBundle(name, version) {
      if (name === 'bad') {
        return {
          from: '1.0.0',
          to: version,
          step: 'install',
          result: { changed: false, application: 'failed', stage: 'install', target: name, error: { code: 'incompatible-version', message: 'nope' } },
          restore: { application: 'applied' },
        }
      }
      return {
        from: '1.0.0',
        to: version,
        step: 'install',
        result: { changed: true, application: 'applied', stage: 'install', target: name },
      }
    },
  }

  const report = await runCheck(manager, { maxUpdatesPerRun: 5 })
  assert.equal(report.status, 'partial')
  assert.equal(report.updated, 1)
  assert.equal(report.checked[0].status, 'update-failed')
  assert.equal(report.checked[1].status, 'updated')
  assert.equal(report.errors.length, 1)
})

test('runCheck defers bundles beyond maxUpdatesPerRun', async () => {
  let updates = 0
  const manager = {
    async listBundles() {
      return [{ name: 'a', version: '1.0.0', update: 'registry' }, { name: 'b', version: '1.0.0', update: 'registry' }]
    },
    async listVersions() {
      return listed([{ version: '2.0.0', bundle: true, prerelease: false, tags: ['latest'] }])
    },
    async updateBundle() {
      updates += 1
      return { from: '1.0.0', to: '2.0.0', step: 'install', result: { changed: true, application: 'applied', stage: 'install' } }
    },
  }
  const report = await runCheck(manager, { maxUpdatesPerRun: 1 })
  assert.equal(updates, 1)
  assert.equal(report.checked[0].status, 'updated')
  assert.equal(report.checked[1].status, 'deferred')
})

test('summarizeOutcome keeps useful diagnostics without raw pnpm output', () => {
  const summary = summarizeOutcome({
    from: '1.0.0',
    to: '2.0.0',
    step: 'install',
    result: {
      application: 'failed',
      changed: false,
      error: { code: 'operation-error', message: 'boom' },
      pendingBuilds: ['native-module'],
      packageResult: { output: 'very long raw output' },
    },
    restore: { application: 'applied' },
  })
  assert.deepEqual(summary.error, { code: 'operation-error', message: 'boom' })
  assert.deepEqual(summary.pendingBuilds, ['native-module'])
  assert.equal(summary.restored.application, 'applied')
  assert.equal('packageResult' in summary, false)
})

test('stateFilePath honours DSH_HOME', () => {
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = 'C:/temp/dsh-home'
  try {
    assert.match(stateFilePath(), /plugin-auto-update[\\/]state\.json$/)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('normalizeSelectionMode and normalizePackages sanitize configuration', () => {
  assert.equal(normalizeSelectionMode('selected'), 'selected')
  assert.equal(normalizeSelectionMode('all'), 'all')
  assert.equal(normalizeSelectionMode('anything-else'), 'all')
  assert.deepEqual(normalizePackages([' dsh-pet ', 'dsh-pet', '', 42, 'dsh-context']), ['dsh-pet', 'dsh-context'])
  assert.deepEqual(normalizePackages('dsh-pet'), [])
  assert.deepEqual(normalizePackages(undefined), [])
})

test('registryBundles exposes only third-party registry-updatable bundles', () => {
  const bundles = registryBundles([
    { name: 'dsh-pet', update: 'registry' },
    { name: 'dsh-context', update: 'registry' },
    { name: 'gitpkg', update: 'git' },
    { name: 'linked' },
    { name: '@deepseek-ai/dsh-experimental-terminal-bundle' },
    { name: 'dsh-plugin-auto-update', update: 'registry' },
  ])
  assert.deepEqual(bundles.map(bundle => bundle.name), ['dsh-pet', 'dsh-context'])
})

test('runCheck can target one plugin or multiple selected plugins only', async () => {
  const bundles = [
    { name: 'dsh-pet', version: '1.0.0', update: 'registry' },
    { name: 'dsh-context', version: '1.0.0', update: 'registry' },
    { name: 'dsh-connect-workbuddy', version: '1.0.0', update: 'registry' },
  ]
  const queried = []
  const manager = {
    async listBundles() {
      return bundles
    },
    async listVersions(name) {
      queried.push(name)
      return listed([{ version: '2.0.0', bundle: true, prerelease: false, tags: ['latest'] }])
    },
    async updateBundle(name, version) {
      return {
        from: '1.0.0',
        to: version,
        step: 'install',
        result: { changed: true, application: 'applied', stage: 'install', target: name },
      }
    },
  }

  const one = await runCheck(manager, { includePackages: ['dsh-pet'] })
  assert.deepEqual(queried, ['dsh-pet'])
  assert.deepEqual(one.checked.map(entry => entry.name), ['dsh-pet'])
  assert.equal(one.updated, 1)

  queried.length = 0
  const multiple = await runCheck(manager, { includePackages: ['dsh-context', 'dsh-pet'] })
  assert.deepEqual(queried, ['dsh-pet', 'dsh-context'])
  assert.deepEqual(multiple.checked.map(entry => entry.name), ['dsh-pet', 'dsh-context'])
  assert.equal(multiple.updated, 2)

  queried.length = 0
  const none = await runCheck(manager, { includePackages: [] })
  assert.deepEqual(queried, [])
  assert.equal(none.checkedCount, 0)
  assert.equal(none.status, 'ok')
})

test('runCheck ignores names that are not eligible even if explicitly selected', async () => {
  const queried = []
  const manager = {
    async listBundles() {
      return [
        { name: 'dsh-pet', version: '1.0.0', update: 'registry' },
        { name: 'gitpkg', update: 'git' },
        { name: '@deepseek-ai/dsh-experimental-terminal-bundle' },
      ]
    },
    async listVersions(name) {
      queried.push(name)
      return listed([{ version: '1.5.0', bundle: true, prerelease: false, tags: ['latest'] }])
    },
    async updateBundle() {
      return { from: '1.0.0', to: '1.5.0', step: 'install', result: { changed: true, application: 'applied', stage: 'install' } }
    },
  }
  const report = await runCheck(manager, { includePackages: ['dsh-pet', 'gitpkg', '@deepseek-ai/dsh-experimental-terminal-bundle'] })
  assert.deepEqual(queried, ['dsh-pet'])
  assert.deepEqual(report.checked.map(entry => entry.name), ['dsh-pet'])
})

test('the bundled default is an empty selected scope and does not query or update on startup', async () => {
  const patch = fs.readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(patch, /selectionMode:\s*selected\b/)
  assert.match(patch, /selectedPackages:\s*\[\]/)

  const calls = []
  const cleanups = []
  const ctx = {
    pluginManager: {
      async listBundles() { calls.push('listBundles'); return [] },
      async listVersions() { calls.push('listVersions'); throw new Error('must not query versions') },
      async updateBundle() { calls.push('updateBundle'); throw new Error('must not update') },
    },
    connection: { fetch: { register() { return () => {} } } },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return () => {}
    },
  }
  try {
    apply(ctx, { startupDelayMs: 0 })
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.deepEqual(calls, [], 'an empty default selected scope must not query or update plugins')
  } finally {
    for (const dispose of cleanups.reverse()) dispose()
  }
})
