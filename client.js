/**
 * Browser half for dsh-plugin-auto-update.
 *
 * Adds a panel to this bundle's page in the Plugins view. The panel loads the
 * eligible registry plugins and the saved scope from the Host, persists the
 * chosen scope through the Host configEditor, and can trigger one immediate
 * check/update for the currently chosen plugin(s).
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-auto-update',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    const NS = 'pluginAutoUpdate'
    const PACKAGE_NAME = 'dsh-plugin-auto-update'
    const API_PATH = '/api/local/plugin-auto-update'

    const zh = {
      title: '检测与更新范围',
      description: '选择每天自动检查并更新的插件，也可以立即只操作当前勾选的插件。默认只处理你在下方明确勾选的插件；选定后会按范围自动安装兼容的新版（含跨主版本），不会逐次确认。',
      'scope.title': '每日自动更新范围',
      'mode.all': '全部可自动更新的插件',
      'mode.selected': '仅所选插件',
      'mode.allHint': '所有由 npm 注册表安装、可更新的第三方插件。',
      'mode.selectedHint': '只检查并更新下面勾选的插件，可多选。',
      'plugins.title': '可自动更新的第三方插件',
      'plugins.empty': '当前没有可由本插件自动更新的第三方注册表插件。',
      'plugin.version': '当前版本',
      'plugin.enabled': '已启用',
      'plugin.disabled': '已停用',
      'selected.count': '已选 {count} 个',
      'action.save': '保存范围',
      'action.saving': '正在保存…',
      'action.run': '立即检查并更新',
      'action.running': '正在检查并更新…',
      'action.refresh': '刷新',
      'run.hint': '“立即检查并更新”使用当前勾选，不会修改已保存的每日范围。',
      'notice.saved': '已保存。之后的每日检查会按新范围执行。',
      'notice.runDone': '操作完成：检查 {checked} 个，更新 {updated} 个。',
      'notice.needSelection': '选择“仅所选插件”时，请至少勾选一个插件。',
      'notice.needPlugin': '当前没有可操作的插件。',
      'error.load': '读取状态失败：{message}',
      'error.save': '保存失败：{message}',
      'error.run': '操作失败：{message}',
      'error.loadAfterSave': '设置可能已保存，但重新读取状态失败，请点“刷新”。',
      'schedule.last': '上次自动检查：{time}',
      'schedule.next': '下次自动检查：{time}',
      'schedule.manual': '上次手动操作：{time}',
      'time.never': '尚未执行',
      'time.unknown': '—',
      'report.title': '最近一次结果',
      'report.counts': '检查 {checked} 个，更新 {updated} 个，错误 {errors} 个',
      'report.empty': '没有检查任何插件。',
      'report.errors': '错误详情',
      'status.ok': '正常',
      'status.partial': '部分失败',
      'status.failed': '失败',
      'status.running': '进行中',
      'status.upToDate': '已是最新',
      'status.updated': '已更新',
      'status.updatedRestart': '已更新，重启后生效',
      'status.checkFailed': '检查失败',
      'status.updateFailed': '更新失败',
      'status.deferred': '本轮暂缓',
      'status.checking': '正在检查',
      'status.updating': '正在更新',
      'status.unknown': '未知',
    }

    const en = {
      title: 'Check and update scope',
      description: 'Choose which plugins are checked and updated every day, or act now on the selected plugin(s). By default only packages you explicitly tick below are handled; once chosen, compatible updates (including major versions) install automatically in that scope without per-update confirmation.',
      'scope.title': 'Daily auto-update scope',
      'mode.all': 'All auto-updatable plugins',
      'mode.selected': 'Only selected plugins',
      'mode.allHint': 'All third-party plugins installed from the npm registry that can be updated.',
      'mode.selectedHint': 'Check and update only the plugins ticked below. Multiple plugins are allowed.',
      'plugins.title': 'Auto-updatable third-party plugins',
      'plugins.empty': 'No third-party registry plugin can currently be updated by this plugin.',
      'plugin.version': 'Installed version',
      'plugin.enabled': 'Enabled',
      'plugin.disabled': 'Disabled',
      'selected.count': '{count} selected',
      'action.save': 'Save scope',
      'action.saving': 'Saving…',
      'action.run': 'Check and update now',
      'action.running': 'Checking and updating…',
      'action.refresh': 'Refresh',
      'run.hint': '“Check and update now” uses the current ticks and does not change the saved daily scope.',
      'notice.saved': 'Saved. Future daily checks use the new scope.',
      'notice.runDone': 'Done: checked {checked}, updated {updated}.',
      'notice.needSelection': 'Select at least one plugin when using “Only selected plugins”.',
      'notice.needPlugin': 'There is no plugin to act on.',
      'error.load': 'Could not read the status: {message}',
      'error.save': 'Could not save: {message}',
      'error.run': 'Could not run: {message}',
      'error.loadAfterSave': 'The settings may have been saved, but reloading the status failed. Click “Refresh”.',
      'schedule.last': 'Last automatic check: {time}',
      'schedule.next': 'Next automatic check: {time}',
      'schedule.manual': 'Last manual run: {time}',
      'time.never': 'Not run yet',
      'time.unknown': '—',
      'report.title': 'Most recent result',
      'report.counts': 'Checked {checked}, updated {updated}, errors {errors}',
      'report.empty': 'No plugin was checked.',
      'report.errors': 'Error details',
      'status.ok': 'OK',
      'status.partial': 'Partly failed',
      'status.failed': 'Failed',
      'status.running': 'Running',
      'status.upToDate': 'Up to date',
      'status.updated': 'Updated',
      'status.updatedRestart': 'Updated; restart required',
      'status.checkFailed': 'Check failed',
      'status.updateFailed': 'Update failed',
      'status.deferred': 'Deferred',
      'status.checking': 'Checking',
      'status.updating': 'Updating',
      'status.unknown': 'Unknown',
    }

    const STATUS_KEYS = {
      ok: 'status.ok',
      partial: 'status.partial',
      failed: 'status.failed',
      running: 'status.running',
      'up-to-date': 'status.upToDate',
      updated: 'status.updated',
      'updated-restart-required': 'status.updatedRestart',
      'check-failed': 'status.checkFailed',
      'update-failed': 'status.updateFailed',
      deferred: 'status.deferred',
      checking: 'status.checking',
      updating: 'status.updating',
    }

    function normalizeError(error) {
      if (error && typeof error === 'object') {
        return {
          code: typeof error.code === 'string' ? error.code : 'unknown',
          message: typeof error.message === 'string' ? error.message : '',
        }
      }
      return { code: 'unknown', message: typeof error === 'string' ? error : '' }
    }

    async function request(method, body) {
      let response
      try {
        response = await fetch(API_PATH, {
          method,
          credentials: 'same-origin',
          headers: body === undefined ? undefined : { 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      } catch (error) {
        return { ok: false, error: { code: 'transport-failed', message: String(error?.message ?? error) } }
      }
      if (!response.ok) {
        return { ok: false, error: { code: 'transport-failed', message: `HTTP ${response.status}` } }
      }
      let raw
      try {
        raw = await response.json()
      } catch (error) {
        return { ok: false, error: { code: 'transport-failed', message: String(error?.message ?? error) } }
      }
      if (raw && typeof raw === 'object' && raw.ok === true) {
        return { ok: true, value: raw.value }
      }
      if (raw && typeof raw === 'object' && raw.ok === false) {
        return { ok: false, error: normalizeError(raw.error) }
      }
      return { ok: false, error: { code: 'transport-failed', message: 'Unexpected response' } }
    }

    function statusText(status, t) {
      const key = STATUS_KEYS[status]
      return key === undefined ? t('status.unknown') : t(key)
    }

    function formatTime(value, t) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return t('time.unknown')
      try {
        return new Date(value).toLocaleString()
      } catch {
        return new Date(value).toString()
      }
    }

    function buttonStyle(primary, disabled) {
      return {
        appearance: 'none',
        border: primary ? '1px solid transparent' : '1px solid var(--dsw-alias-border-l2)',
        borderRadius: '8px',
        padding: '6px 12px',
        fontSize: '13px',
        lineHeight: '18px',
        fontWeight: 500,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.55 : 1,
        color: primary ? 'var(--dsw-alias-label-primary-foreground)' : 'var(--dsw-alias-label-primary)',
        background: primary ? 'var(--dsw-alias-button-primary-fill)' : 'var(--dsw-alias-bg-layer-2)',
      }
    }

    function ReportBlock({ report, t }) {
      if (!report) return null
      const checked = Array.isArray(report.checked) ? report.checked : []
      const errors = Array.isArray(report.errors) ? report.errors : []
      return h('div', { style: { marginTop: '14px' } },
        h('div', { style: { fontWeight: 600, fontSize: '13px', marginBottom: '4px' } },
          t('report.title'),
          ' · ',
          statusText(report.status, t),
        ),
        h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', marginBottom: '6px' } },
          t('report.counts', {
            checked: report.checkedCount ?? checked.length,
            updated: report.updated ?? 0,
            errors: errors.length,
          }),
        ),
        checked.length === 0
          ? h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, t('report.empty'))
          : h('ul', { style: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '4px' } },
              checked.map(entry => h('li', {
                key: entry.name,
                style: {
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'baseline',
                  gap: '8px',
                  fontSize: '12px',
                },
              },
              h('span', { style: { fontWeight: 600 } }, entry.name),
              entry.target
                ? h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, `→ v${entry.target}`)
                : null,
              h('span', {
                style: {
                  color: entry.status === 'update-failed' || entry.status === 'check-failed'
                    ? 'var(--dsw-alias-state-error-primary)'
                    : 'var(--dsw-alias-label-secondary)',
                },
              }, statusText(entry.status, t)),
            ))),
        errors.length > 0
          ? h('div', { style: { marginTop: '8px', fontSize: '12px', color: 'var(--dsw-alias-state-error-primary)' } },
              h('div', { style: { fontWeight: 600 } }, t('report.errors')),
              h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } },
                errors.map((error, index) => h('li', { key: index },
                  `${error.name ? `${error.name}: ` : ''}${error.message ?? ''}`,
                )),
              ),
            )
          : null,
      )
    }

    function SelectionPanel(props) {
      const t = props.t
      const view = props.view
      const [overview, setOverview] = useState(null)
      const [mode, setMode] = useState('all')
      const [selected, setSelected] = useState([])
      const [loading, setLoading] = useState(false)
      const [saving, setSaving] = useState(false)
      const [running, setRunning] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [runResult, setRunResult] = useState(null)

      function applySavedOverview(value) {
        setOverview(value)
        setMode(value?.config?.selectionMode === 'selected' ? 'selected' : 'all')
        setSelected(Array.isArray(value?.config?.selectedPackages) ? [...value.config.selectedPackages] : [])
      }

      async function loadOverview(resetDraft) {
        setLoading(true)
        setError('')
        const result = await request('GET')
        if (result.ok) {
          if (resetDraft) applySavedOverview(result.value)
          else setOverview(result.value)
        } else {
          setError(t('error.load', { message: result.error.message || result.error.code }))
        }
        setLoading(false)
        return result.ok
      }

      useEffect(() => {
        if (view === 'page') void loadOverview(true)
        // The slot renderer supplies stable props. Load once when the page view mounts.
      }, [view])

      if (view !== 'page') return null

      const plugins = Array.isArray(overview?.plugins) ? overview.plugins : []
      const state = overview?.state ?? {}
      const report = runResult ?? state.lastReport
      const busy = loading || saving || running

      const togglePlugin = name => {
        if (mode !== 'selected' || busy) return
        setSelected(current =>
          current.includes(name) ? current.filter(item => item !== name) : [...current, name])
      }

      const saveScope = async () => {
        if (mode === 'selected' && selected.length === 0) {
          setError('')
          setNotice('')
          setError(t('notice.needSelection'))
          return
        }
        setSaving(true)
        setError('')
        setNotice('')
        const result = await request('POST', { action: 'save', selectionMode: mode, selectedPackages: selected })
        if (!result.ok) {
          setError(t('error.save', { message: result.error.message || result.error.code }))
          setSaving(false)
          return
        }
        setNotice(t('notice.saved'))
        let reloaded = false
        for (let attempt = 0; attempt < 6; attempt += 1) {
          await new Promise(resolve => setTimeout(resolve, 250))
          const next = await request('GET')
          if (next.ok) {
            applySavedOverview(next.value)
            reloaded = true
            break
          }
        }
        if (!reloaded) setError(t('error.loadAfterSave'))
        setSaving(false)
      }

      const runNow = async () => {
        let packages
        if (mode === 'selected') packages = selected
        else packages = plugins.map(plugin => plugin.name)
        if (packages.length === 0) {
          setError('')
          setNotice('')
          setError(mode === 'selected' ? t('notice.needSelection') : t('notice.needPlugin'))
          return
        }
        setRunning(true)
        setError('')
        setNotice('')
        setRunResult(null)
        const result = await request('POST', { action: 'run', packages })
        if (!result.ok) {
          setError(t('error.run', { message: result.error.message || result.error.code }))
          setRunning(false)
          return
        }
        const nextReport = result.value?.report
        setRunResult(nextReport ?? null)
        setNotice(t('notice.runDone', {
          checked: nextReport?.checkedCount ?? 0,
          updated: nextReport?.updated ?? 0,
        }))
        const next = await request('GET')
        if (next.ok) setOverview(next.value)
        setRunning(false)
      }

      return h('section', {
        'aria-label': t('title'),
        style: {
          border: '1px solid var(--dsw-alias-border-l2)',
          borderRadius: '12px',
          background: 'var(--dsw-alias-bg-layer-2)',
          padding: '14px 16px',
          color: 'var(--dsw-alias-label-primary)',
          margin: '12px 0',
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px' } },
        h('h3', { style: { margin: 0, fontSize: '15px', lineHeight: '22px', fontWeight: 600 } }, t('title')),
        h('button', {
          type: 'button',
          style: buttonStyle(false, busy),
          disabled: busy,
          onClick: () => { void loadOverview(false) },
        }, loading ? '…' : t('action.refresh')),
      ),
      h('p', { style: { margin: '6px 0 10px', fontSize: '12px', lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)' } },
        t('description'),
      ),
      error ? h('div', { role: 'alert', style: { marginBottom: '8px', fontSize: '12px', color: 'var(--dsw-alias-state-error-primary)' } }, error) : null,
      notice ? h('div', { role: 'status', style: { marginBottom: '8px', fontSize: '12px', color: 'var(--dsw-alias-state-success-primary)' } }, notice) : null,

      h('fieldset', { style: { border: 0, margin: 0, padding: 0 } },
        h('legend', { style: { padding: 0, fontSize: '13px', fontWeight: 600, marginBottom: '6px' } }, t('scope.title')),
        h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: busy ? 'default' : 'pointer', padding: '3px 0' } },
          h('input', {
            type: 'radio',
            name: 'plugin-auto-update-scope',
            checked: mode === 'all',
            disabled: busy,
            onChange: () => setMode('all'),
          }),
          h('span', null,
            h('span', { style: { fontWeight: 500 } }, t('mode.all')),
            h('span', { style: { marginLeft: '8px', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, t('mode.allHint')),
          ),
        ),
        h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: busy ? 'default' : 'pointer', padding: '3px 0' } },
          h('input', {
            type: 'radio',
            name: 'plugin-auto-update-scope',
            checked: mode === 'selected',
            disabled: busy,
            onChange: () => setMode('selected'),
          }),
          h('span', null,
            h('span', { style: { fontWeight: 500 } }, t('mode.selected')),
            h('span', { style: { marginLeft: '8px', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, t('mode.selectedHint')),
          ),
        ),
      ),

      h('div', { style: { marginTop: '12px' } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px', marginBottom: '4px' } },
          h('div', { style: { fontSize: '13px', fontWeight: 600 } }, t('plugins.title')),
          mode === 'selected'
            ? h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, t('selected.count', { count: selected.length }))
            : null,
        ),
        plugins.length === 0
          ? h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, t('plugins.empty'))
          : h('ul', { style: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '2px' } },
              plugins.map(plugin => {
                const checked = selected.includes(plugin.name)
                const checkboxDisabled = busy || mode !== 'selected'
                return h('li', { key: plugin.name },
                  h('label', {
                    style: {
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '8px',
                      padding: '5px 6px',
                      borderRadius: '6px',
                      cursor: checkboxDisabled ? 'default' : 'pointer',
                      opacity: mode === 'selected' ? 1 : 0.65,
                    },
                  },
                  h('input', {
                    type: 'checkbox',
                    checked,
                    disabled: checkboxDisabled,
                    onChange: () => togglePlugin(plugin.name),
                    style: { marginTop: '2px' },
                  }),
                  h('span', { style: { minWidth: 0 } },
                    h('span', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '8px', fontSize: '13px' } },
                      h('span', { style: { fontWeight: 600, overflowWrap: 'anywhere' } }, plugin.name),
                      h('span', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } },
                        plugin.version ? `v${plugin.version}` : '',
                        plugin.enabled === false ? ` · ${t('plugin.disabled')}` : '',
                      ),
                    ),
                    plugin.description
                      ? h('span', { style: { display: 'block', marginTop: '2px', fontSize: '12px', lineHeight: '17px', color: 'var(--dsw-alias-label-secondary)' } }, plugin.description)
                      : null,
                  ),
                ))
              })),
      ),

      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' } },
        h('button', { type: 'button', style: buttonStyle(false, saving || running), disabled: saving || running, onClick: () => { void saveScope() } },
          saving ? t('action.saving') : t('action.save')),
        h('button', { type: 'button', style: buttonStyle(true, busy), disabled: busy, onClick: () => { void runNow() } },
          running ? t('action.running') : t('action.run')),
      ),
      h('div', { style: { marginTop: '6px', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, t('run.hint')),

      h('div', { style: { marginTop: '12px', fontSize: '12px', lineHeight: '19px', color: 'var(--dsw-alias-label-secondary)' } },
        h('div', null, t('schedule.last', { time: formatTime(state.lastCheckAt, t) })),
        h('div', null, t('schedule.next', { time: formatTime(state.nextCheckAt, t) })),
        state.lastManualAt ? h('div', null, t('schedule.manual', { time: formatTime(state.lastManualAt, t) })) : null,
      ),
      h(ReportBlock, { report, t }),
      )
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), `${PACKAGE_NAME}: locale dictionaries`)
      ctx.slots.inject('plugins.bundle.config', () =>
        ctx.slots.register({
          name: 'plugins.bundle.config',
          key: PACKAGE_NAME,
          locale: NS,
        }, SelectionPanel))
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
