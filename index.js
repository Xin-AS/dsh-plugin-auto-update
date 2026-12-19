/**
 * Daily updates for third-party DSH plugins installed from the npm registry.
 *
 * The plugin deliberately delegates every profile change to the host's
 * `pluginManager.updateBundle()` service. It never edits package.json, never
 * runs pnpm itself, and never approves dependency build scripts.
 *
 * The optional selection narrows scheduled and manual runs to one or more
 * explicitly chosen registry plugins. Selection is saved as this plugin's
 * configuration through the host's configEditor service.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'plugin-auto-update'
export const inject = ['pluginManager', 'connection']

const HOUR_MS = 60 * 60 * 1000
const TICK_MS = 10 * 60 * 1000
const SELF_NAME = 'dsh-plugin-auto-update'
const ENTRY_ID = 'plugin-auto-update'
const ROUTE_PATH = '/api/local/plugin-auto-update'

class ApiError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function boundedInteger(value, fallback, min, max) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.floor(number)))
}

export function normalizeSelectionMode(value) {
  return value === 'selected' ? 'selected' : 'all'
}

export function normalizePackages(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value
    .filter(item => typeof item === 'string')
    .map(item => item.trim())
    .filter(Boolean))]
}

export function stateFilePath() {
  const home = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
  return join(home, 'storages', 'plugin-auto-update', 'state.json')
}

function describeError(error) {
  if (error instanceof Error) return error.message || error.name
  try { return JSON.stringify(error) } catch { return String(error) }
}

/**
 * Bundles this plugin may handle: third-party registry packages whose host
 * metadata carries `update: 'registry'` (not official, link:, file: or git).
 */
export function registryBundles(bundles) {
  return bundles.filter(bundle =>
    bundle?.update === 'registry'
    && bundle.name !== SELF_NAME)
}

/**
 * Pick the newest listed version that is safe to install unattended.
 * The host returns versions newest first, already limited to versions newer
 * than the installed one. Only registry plugins with `update: 'registry'` are
 * passed here.
 */
export function chooseUpdate(versionList) {
  if (versionList?.status !== 'listed') return undefined
  return versionList.versions.find(version =>
    version.bundle === true
    && version.prerelease !== true
    && version.deprecated === undefined
    && version.incompatible === undefined)
}

export function summarizeOutcome(outcome) {
  const result = outcome?.result ?? {}
  const error = result.error
  return {
    from: outcome?.from ?? null,
    to: outcome?.to ?? null,
    step: outcome?.step ?? null,
    application: result.application ?? null,
    changed: result.changed === true,
    error: error === undefined
      ? null
      : { code: error.code ?? null, message: error.message ?? describeError(error) },
    pendingBuilds: Array.isArray(result.pendingBuilds) && result.pendingBuilds.length > 0
      ? result.pendingBuilds
      : undefined,
    restored: outcome?.restore === undefined
      ? false
      : {
          application: outcome.restore.application ?? null,
          error: outcome.restore.error?.code ?? outcome.restore.error?.message ?? null,
        },
  }
}

export function isSuccessfulUpdate(outcome) {
  if (outcome?.step !== 'install') return false
  if (outcome.result?.error !== undefined) return false
  return ['applied', 'restart-required', 'overridden'].includes(outcome.result?.application)
}

function outcomeError(outcome) {
  const error = outcome?.result?.error
  if (error?.code) return error.message ? `${error.code}: ${error.message}` : error.code
  if (error?.message) return error.message
  if (Array.isArray(outcome?.result?.pendingBuilds) && outcome.result.pendingBuilds.length > 0) {
    return `new version requires build-script approval: ${outcome.result.pendingBuilds.join(', ')}`
  }
  return `update stopped at ${outcome?.step ?? 'unknown'} (${outcome?.result?.application ?? 'unknown'})`
}

/**
 * Check eligible registry bundles and update them one at a time.
 *
 * `includePackages` is the explicit selection: undefined means every eligible
 * registry bundle, while an array (including an empty one) limits the run to
 * exactly those package names. This function is independent of timers and disk
 * state so it can be tested with a fake host manager.
 */
export async function runCheck(manager, options = {}) {
  const {
    skipPackages = [],
    includePackages,
    maxUpdatesPerRun = 10,
    now = () => Date.now(),
    onProgress,
  } = options
  const startedAt = now()
  const report = {
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: null,
    status: 'running',
    checkedCount: 0,
    updated: 0,
    checked: [],
    errors: [],
  }
  const skipped = new Set([SELF_NAME, ...skipPackages])
  const allowed = includePackages === undefined ? undefined : new Set(normalizePackages(includePackages))
  let updates = 0
  const notify = async () => {
    if (onProgress) await onProgress(report)
  }

  try {
    const bundles = await manager.listBundles()
    const targets = registryBundles(bundles).filter(bundle =>
      !skipped.has(bundle.name)
      && (allowed === undefined || allowed.has(bundle.name)))

    for (const bundle of targets) {
      const entry = {
        name: bundle.name,
        installed: bundle.version ?? null,
        status: 'checking',
      }
      report.checked.push(entry)

      try {
        const listing = await manager.listVersions(bundle.name, {})
        if (listing?.status !== 'listed') {
          entry.status = 'check-failed'
          entry.error = { problem: listing?.problem ?? 'unknown', reason: listing?.reason ?? '' }
          report.errors.push({
            name: bundle.name,
            stage: 'check',
            message: `${entry.error.problem}${entry.error.reason ? `: ${entry.error.reason}` : ''}`,
          })
          await notify()
          continue
        }

        const candidate = chooseUpdate(listing)
        if (candidate === undefined) {
          entry.status = 'up-to-date'
          await notify()
          continue
        }

        entry.target = candidate.version
        if (updates >= maxUpdatesPerRun) {
          entry.status = 'deferred'
          await notify()
          continue
        }

        entry.status = 'updating'
        await notify()
        const outcome = await manager.updateBundle(bundle.name, candidate.version, {
          registry: listing.registry,
        })
        entry.update = summarizeOutcome(outcome)
        if (isSuccessfulUpdate(outcome)) {
          entry.status = outcome.result.application === 'restart-required'
            ? 'updated-restart-required'
            : 'updated'
          updates += 1
        } else {
          entry.status = 'update-failed'
          report.errors.push({
            name: bundle.name,
            stage: 'update',
            message: outcomeError(outcome),
          })
        }
      } catch (error) {
        entry.status = entry.status === 'updating' ? 'update-failed' : 'check-failed'
        entry.error = { message: describeError(error) }
        report.errors.push({
          name: bundle.name,
          stage: entry.status === 'update-failed' ? 'update' : 'check',
          message: describeError(error),
        })
      }
      await notify()
    }

    const failed = report.checked.filter(entry =>
      entry.status === 'check-failed' || entry.status === 'update-failed')
    report.status = report.errors.length === 0
      ? 'ok'
      : failed.length > 0 && failed.length === report.checked.length
        ? 'failed'
        : 'partial'
  } catch (error) {
    report.status = 'failed'
    report.errors.push({ stage: 'run', message: describeError(error) })
  }

  report.updated = updates
  report.checkedCount = report.checked.length
  report.finishedAt = new Date(now()).toISOString()
  return report
}

async function readState(file) {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('[plugin-auto-update] cannot read state:', error)
    return {}
  }
}

async function writeState(file, state) {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  try {
    await rename(temporary, file)
  } catch (error) {
    if (process.platform !== 'win32') throw error
    // A Windows rename can fail transiently when another process is reading the file.
    await writeFile(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  }
}

function jsonResponse(body) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function errorResponse(error) {
  return jsonResponse({
    ok: false,
    error: {
      code: error instanceof ApiError ? error.code : 'internal-error',
      message: describeError(error),
    },
  })
}

export function apply(ctx, config = {}) {
  const options = config && typeof config === 'object' ? config : {}
  const enabled = options.enabled !== false
  const intervalHours = boundedInteger(options.intervalHours, 24, 1, 720)
  const startupDelayMs = boundedInteger(options.startupDelayMs, 15000, 0, 60 * 60 * 1000)
  const maxUpdatesPerRun = boundedInteger(options.maxUpdatesPerRun, 10, 1, 100)
  // Installations that do not explicitly opt into "all" start with an empty
  // selected scope: nothing is updated until the user picks packages in the
  // panel (or sets selectionMode: all). Existing user overrides are unchanged.
  const selectionMode = normalizeSelectionMode(options.selectionMode ?? 'selected')
  const selectedPackages = normalizePackages(options.selectedPackages)
  const skipPackages = normalizePackages(options.skipPackages)
  const stateFile = stateFilePath()
  let disposed = false
  let checking = false

  const selectedScope = () => selectionMode === 'selected' ? selectedPackages : undefined

  async function buildOverview() {
    const bundles = await ctx.pluginManager.listBundles()
    const state = await readState(stateFile)
    return {
      config: {
        enabled,
        intervalHours,
        startupDelayMs,
        maxUpdatesPerRun,
        selectionMode,
        selectedPackages,
      },
      state: {
        lastStatus: state.lastStatus ?? null,
        lastCheckAt: Number.isFinite(state.lastCheckAt) ? state.lastCheckAt : null,
        nextCheckAt: Number.isFinite(state.nextCheckAt) ? state.nextCheckAt : null,
        lastRunSource: state.lastRunSource ?? null,
        lastManualAt: Number.isFinite(state.lastManualAt) ? state.lastManualAt : null,
        lastReport: state.lastReport ?? null,
      },
      plugins: registryBundles(bundles).map(bundle => ({
        name: bundle.name,
        version: bundle.version ?? null,
        enabled: bundle.enabled === true,
        description: typeof bundle.description === 'string' ? bundle.description : '',
        source: typeof bundle.source === 'string' ? bundle.source : null,
      })),
    }
  }

  async function saveSelection(mode, rawPackages) {
    const nextMode = normalizeSelectionMode(mode)
    if (nextMode !== mode) throw new ApiError('bad-request', 'selectionMode must be "all" or "selected".')
    const eligible = new Set(registryBundles(await ctx.pluginManager.listBundles()).map(bundle => bundle.name))
    const nextPackages = normalizePackages(rawPackages).filter(name => eligible.has(name))
    if (nextMode === 'selected' && nextPackages.length === 0) {
      throw new ApiError('empty-selection', '请至少勾选一个可自动更新的插件。')
    }
    const editor = ctx.get('configEditor')
    const entry = ctx.fiber?.entry ?? editor?.entries?.().find(candidate => candidate.options?.id === ENTRY_ID)
    if (!editor || !entry) {
      throw new ApiError('config-unavailable', '当前 profile 不允许通过配置编辑器保存设置。')
    }
    await editor.edit(entry, current => ({
      ...current,
      selectionMode: nextMode,
      selectedPackages: nextPackages,
    }))
    return { selectionMode: nextMode, selectedPackages: nextPackages }
  }

  async function runSelected(requestedPackages) {
    if (checking) throw new ApiError('busy', '已有一轮检查或更新正在进行，请稍后再试。')
    const bundles = await ctx.pluginManager.listBundles()
    const eligible = registryBundles(bundles).map(bundle => bundle.name)
    let packages
    if (requestedPackages === undefined) {
      packages = selectionMode === 'selected' ? selectedPackages : eligible
    } else {
      packages = normalizePackages(requestedPackages)
      if (packages.length === 0) throw new ApiError('empty-selection', '请至少选择一个插件。')
      const notEligible = packages.filter(name => !eligible.includes(name))
      if (notEligible.length > 0) {
        throw new ApiError('not-eligible', `不能自动更新所选插件：${notEligible.join(', ')}`)
      }
    }
    if (packages.length === 0) {
      throw new ApiError('empty-selection', '没有可检查的插件：请先选择插件。')
    }

    checking = true
    try {
      const report = await runCheck(ctx.pluginManager, {
        skipPackages,
        includePackages: packages,
        maxUpdatesPerRun,
      })
      const previous = await readState(stateFile)
      const now = Date.now()
      const summary = {
        source: 'manual',
        startedAt: report.startedAt,
        finishedAt: report.finishedAt,
        status: report.status,
        checkedCount: report.checkedCount,
        updated: report.updated,
        errors: report.errors.length,
      }
      const runs = Array.isArray(previous.runs) ? previous.runs : []
      await writeState(stateFile, {
        ...previous,
        lastStatus: report.status,
        lastReport: report,
        lastRunSource: 'manual',
        lastManualAt: now,
        runs: [summary, ...runs].slice(0, 20),
      })
      console.log(`[plugin-auto-update] manual ${report.status}: checked ${report.checkedCount}, updated ${report.updated}`)
      return report
    } finally {
      checking = false
    }
  }

  async function handleRequest(request) {
    try {
      if (request.method === 'GET') {
        return jsonResponse({ ok: true, value: await buildOverview() })
      }
      if (request.method !== 'POST') {
        throw new ApiError('bad-request', 'Use GET for the overview or POST for an action.')
      }
      let body
      try {
        body = await request.json()
      } catch {
        throw new ApiError('bad-request', 'Request body must be JSON.')
      }
      if (body?.action === 'save') {
        return jsonResponse({ ok: true, value: await saveSelection(body.selectionMode, body.selectedPackages) })
      }
      if (body?.action === 'run') {
        const report = await runSelected(body.packages)
        return jsonResponse({ ok: true, value: { report } })
      }
      throw new ApiError('bad-request', `Unknown action: ${String(body?.action)}`)
    } catch (error) {
      return errorResponse(error)
    }
  }

  async function maybeCheck() {
    if (disposed || checking || !enabled) return
    if (selectionMode === 'selected' && selectedPackages.length === 0) return
    checking = true
    try {
      const previous = await readState(stateFile)
      const lastCheckAt = Number.isFinite(previous.lastCheckAt) ? previous.lastCheckAt : 0
      if (lastCheckAt > 0 && Date.now() - lastCheckAt < intervalHours * HOUR_MS) return

      const startedAt = Date.now()
      const base = {
        ...previous,
        lastAttemptAt: startedAt,
        lastStatus: 'running',
        intervalHours,
        nextCheckAt: null,
        checkedAt: new Date(startedAt).toISOString(),
        selectionMode,
        selectedPackages: selectionMode === 'selected' ? selectedPackages : [],
      }
      await writeState(stateFile, base)

      const report = await runCheck(ctx.pluginManager, {
        skipPackages,
        includePackages: selectedScope(),
        maxUpdatesPerRun,
        onProgress: async current => {
          if (disposed) return
          try {
            await writeState(stateFile, { ...base, lastReport: current })
          } catch (error) {
            console.error('[plugin-auto-update] cannot write progress:', error)
          }
        },
      })
      if (disposed) return

      const finishedAt = Date.now()
      const summary = {
        source: 'schedule',
        startedAt: report.startedAt,
        finishedAt: report.finishedAt,
        status: report.status,
        checkedCount: report.checkedCount,
        updated: report.updated,
        errors: report.errors.length,
      }
      const runs = Array.isArray(previous.runs) ? previous.runs : []
      await writeState(stateFile, {
        ...base,
        lastCheckAt: finishedAt,
        lastStatus: report.status,
        lastReport: report,
        lastRunSource: 'schedule',
        nextCheckAt: finishedAt + intervalHours * HOUR_MS,
        runs: [summary, ...runs].slice(0, 20),
      })
      console.log(`[plugin-auto-update] ${report.status}: checked ${report.checkedCount}, updated ${report.updated}`)
    } catch (error) {
      console.error('[plugin-auto-update] scheduled check failed:', error)
    } finally {
      checking = false
    }
  }

  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE_PATH,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: handleRequest,
  }), 'plugin-auto-update: selection and manual-run API')

  const startupTimer = setTimeout(() => { void maybeCheck() }, startupDelayMs)
  startupTimer.unref?.()
  const repeatTimer = setInterval(() => { void maybeCheck() }, TICK_MS)
  repeatTimer.unref?.()
  ctx.effect(() => () => {
    disposed = true
    clearTimeout(startupTimer)
    clearInterval(repeatTimer)
  })
}
