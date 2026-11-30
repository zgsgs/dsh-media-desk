// 助手模型选择：顶栏按钮 + 弹窗。顶部按能力分类，左侧按厂商分类，同名版本折叠。
import React from 'react'
import { fetchModels, saveAssistant, setDesk, useDesk } from './desk.js'
import { t } from './i18n.js'
import { Dialog, Icon } from './ui.jsx'
import {
  CAPABILITY_LABELS, CAPABILITY_ORDER, FAMILY_LABELS, FAMILY_ORDER,
  collectRows, commonRows, humanizeModel, matchesQuery, rowsForView, shortSource,
} from './model-groups.js'

export function ModelButton() {
  const model = useDesk(s => s.model)
  const selected = useDesk(s => s.settings?.assistant?.model)
  const selectedName = selected ? humanizeModel(String(selected).replace(/[-_]\d{6}$/, '')) : ''
  return (
    <button type="button" className="md-open-dock" title={t('助手模型')} onClick={() => setDesk({ modelPickOpen: true })}>
      <Icon name="spark" size={13} />{selectedName || model || t('助手模型')}
    </button>
  )
}

function ModelRow({ row, current, busy, expanded, onToggle, onPick }) {
  const selected = row.providers.some(source =>
    current?.provider === source.provider && source.models.some(model => model.id === current.model))
  const activeSource = row.providers.find(source =>
    current?.provider === source.provider && source.models.some(model => model.id === current.model))
  const primary = row.providers[0]
  const primaryModel = primary?.models[0]
  const versionCount = Math.max(...row.providers.map(source => source.models.length))
  const primaryLabel = row.capability === 'text' ? t(primary?.label ?? '') : t(CAPABILITY_LABELS[row.capability])
  const nameTags = [primaryLabel, primaryModel?.version ? `· ${primaryModel.version}` : ''].filter(Boolean)

  return (
    <div className={`md-model-row ${selected ? 'is-on' : ''}`}>
      <div className="md-model-main">
        <button type="button" className="md-model-pick" disabled={busy} onClick={() => onPick(row.primary.provider, row.primary.model)}>
          <span className="md-model-check" aria-hidden="true">{selected ? '✓' : ''}</span>
          <span className="md-model-copy">
            <span className="md-model-name">{row.name}</span>
            <span className="md-model-meta">
              {nameTags.join(' ')}
              {row.providers.length > 1 ? ` · ${t('{n} 个来源', { n: row.providers.length })}` : ''}
            </span>
          </span>
        </button>
        {row.hasVersions ? (
          <button type="button" className="md-model-version-btn" disabled={busy} onClick={() => onToggle(row.key)}>
            {expanded ? t('收起') : t('{n} 个版本', { n: versionCount })}
          </button>
        ) : null}
      </div>

      {row.providers.length > 1 ? (
        <div className="md-model-sources" aria-label={t('模型来源')}>
          {row.providers.map(source => (
            <button
              type="button"
              key={source.provider}
              disabled={busy}
              className={`md-model-source ${activeSource?.provider === source.provider ? 'is-on' : ''}`}
              title={source.name}
              onClick={() => onPick(source.provider, source.models[0].id)}
            >
              {t(shortSource(source.label))}
            </button>
          ))}
        </div>
      ) : null}

      {expanded ? (
        <div className="md-model-versions">
          {row.providers.filter(source => source.models.length > 1).map(source => (
            <div className="md-model-version-line" key={source.provider}>
              {row.providers.length > 1 ? <span className="md-model-version-label">{t(shortSource(source.label))}</span> : null}
              {source.models.map(model => (
                <button
                  type="button"
                  key={model.id}
                  disabled={busy}
                  className={`md-model-version ${current?.provider === source.provider && current?.model === model.id ? 'is-on' : ''}`}
                  onClick={() => onPick(source.provider, model.id)}
                >
                  {model.version || t('默认')}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function ModelPicker() {
  const open = useDesk(s => s.modelPickOpen)
  const override = useDesk(s => s.settings?.assistant)
  const [data, setData] = React.useState(null)
  const [error, setError] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [capability, setCapability] = React.useState('all')
  const [view, setView] = React.useState('common')
  const [query, setQuery] = React.useState('')
  const [expanded, setExpanded] = React.useState(null)

  const load = React.useCallback(() => {
    setData(null)
    setError(false)
    fetchModels()
      .then(setData)
      .catch(() => { setError(true); setData({ providers: [], default: null }) })
  }, [])

  React.useEffect(() => {
    if (!open) return
    setQuery('')
    setExpanded(null)
    setCapability('all')
    setView('common')
    load()
  }, [open, load])

  const rows = React.useMemo(() => collectRows(data?.providers), [data])

  const capabilityCounts = React.useMemo(() => {
    const counts = { all: rows.length }
    for (const key of CAPABILITY_ORDER) counts[key] = rows.filter(row => row.capability === key).length
    return counts
  }, [rows])

  const scopedRows = React.useMemo(() => capability === 'all'
    ? rows
    : rows.filter(row => row.capability === capability), [rows, capability])

  const counts = React.useMemo(() => ({
    common: commonRows(scopedRows).length,
    all: scopedRows.length,
    doubao: scopedRows.filter(row => row.family === 'doubao').length,
    deepseek: scopedRows.filter(row => row.family === 'deepseek').length,
    kimi: scopedRows.filter(row => row.family === 'kimi').length,
    glm: scopedRows.filter(row => row.family === 'glm').length,
    other: scopedRows.filter(row => row.family === 'other').length,
    local: scopedRows.filter(row => row.family === 'local').length,
  }), [scopedRows])

  const groups = React.useMemo(() => {
    const visible = query.trim()
      ? scopedRows.filter(row => matchesQuery(row, query))
      : rowsForView(rows, view, capability)
    if (query.trim()) return [{ key: 'search', label: t('搜索结果'), rows: visible }]
    if (view === 'common') return [{ key: 'common', label: t('常用'), rows: visible }]
    return FAMILY_ORDER
      .map(family => ({ key: family, label: t(FAMILY_LABELS[family]), rows: visible.filter(row => row.family === family) }))
      .filter(group => group.rows.length > 0)
  }, [rows, scopedRows, query, view, capability])

  if (!open) return null

  const close = () => setDesk({ modelPickOpen: false })
  const save = async (assistant) => {
    setBusy(true)
    if (await saveAssistant(assistant)) {
      close()
      return
    }
    setBusy(false)
  }
  const pick = (provider, model) => {
    if (!provider || !model) return
    return save({ provider, model })
  }
  const toggle = key => setExpanded(current => current === key ? null : key)
  const chooseCapability = key => {
    setCapability(key)
    setView(key === 'all' ? 'common' : 'all')
    setExpanded(null)
  }

  const capTabs = [
    { key: 'all', label: '全部' },
    ...CAPABILITY_ORDER.map(key => ({ key, label: CAPABILITY_LABELS[key] })),
  ].filter(item => capabilityCounts[item.key] > 0)

  const rail = [
    { key: 'common', label: '常用' },
    { key: 'all', label: '全部' },
    { key: 'doubao', label: '豆包' },
    { key: 'deepseek', label: 'DeepSeek' },
    { key: 'kimi', label: 'Kimi' },
    { key: 'glm', label: 'GLM' },
    { key: 'other', label: '其他' },
    { key: 'local', label: '本地' },
  ].filter(item => counts[item.key] > 0)

  return (
    <Dialog title={t('助手模型')} onClose={close} width={600}>
      <div className="md-model-picker">
        <p className="md-model-sub">{t('选一个用于对话、写稿和改稿的模型；选择后立即生效。')}</p>

        <button
          type="button"
          className={`md-model-default ${!override?.model ? 'is-on' : ''}`}
          disabled={busy}
          onClick={() => save({ provider: '', model: '' })}
        >
          <span className="md-model-check" aria-hidden="true">{!override?.model ? '✓' : ''}</span>
          <span className="md-model-copy">
            <span className="md-model-name">{t('跟随默认')}</span>
            <span className="md-model-meta">{data?.default?.model ? `DeepSeek Harness · ${data.default.model}` : t('不指定时，助手跟随 DeepSeek Harness 的默认模型。')}</span>
          </span>
        </button>

        {!data ? <p className="md-model-empty"><span className="md-shimmer">{t('正在读取可用模型…')}</span></p> : null}
        {error ? (
          <div className="md-model-empty">
            <p>{t('模型列表读取失败')}</p>
            <button type="button" className="md-model-retry" onClick={load}>{t('重试')}</button>
          </div>
        ) : null}
        {data && !data.providers.length && !error ? <p className="md-model-empty">{t('还没有已接入的模型提供方。')}</p> : null}

        {data?.providers.length ? (
          <>
            <nav className="md-model-caps" aria-label={t('模型类型')}>
              {capTabs.map(item => (
                <button
                  type="button"
                  key={item.key}
                  className={capability === item.key && !query.trim() ? 'is-on' : ''}
                  onClick={() => chooseCapability(item.key)}
                >
                  <span>{t(item.label)}</span>
                  <small>{capabilityCounts[item.key]}</small>
                </button>
              ))}
            </nav>

            <div className="md-model-layout">
              <nav className="md-model-rail" aria-label={t('模型分类')}>
                {rail.map((item, index) => (
                  <button
                    type="button"
                    key={item.key}
                    className={view === item.key && !query.trim() ? 'is-on' : ''}
                    onClick={() => { setView(item.key); setExpanded(null) }}
                  >
                    <span>{t(item.label)}</span>
                    <small>{counts[item.key]}</small>
                    {index === 1 && rail.length > 2 ? <i className="md-model-rail-sep" aria-hidden="true" /> : null}
                  </button>
                ))}
              </nav>

              <div className="md-model-content">
                <label className="md-model-search">
                  <Icon name="search" size={14} />
                  <input
                    type="text"
                    value={query}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={event => { setQuery(event.target.value); setExpanded(null) }}
                    placeholder={t('搜索模型…')}
                    aria-label={t('搜索模型')}
                    autoFocus
                  />
                  {query ? <button type="button" onClick={() => setQuery('')} aria-label={t('清空搜索')}>×</button> : null}
                </label>

                <div className="md-model-list">
                  {groups.map(group => (
                    <section className="md-model-group" key={group.key}>
                      <div className="md-model-group-head">
                        <h3>{group.label}</h3>
                        <span>{group.rows.length}</span>
                      </div>
                      {group.rows.map(row => (
                        <ModelRow
                          key={row.key}
                          row={row}
                          current={override}
                          busy={busy}
                          expanded={expanded === row.key}
                          onToggle={toggle}
                          onPick={pick}
                        />
                      ))}
                    </section>
                  ))}
                  {!groups.some(group => group.rows.length) ? <p className="md-model-empty">{t('没有匹配的模型')}</p> : null}
                </div>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </Dialog>
  )
}
