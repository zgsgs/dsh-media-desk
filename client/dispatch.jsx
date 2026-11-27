// 分发：机器填表，最后一下由你点。左侧是队列，右侧是这一期的执行痕迹。
import React from 'react'
import { dispatchToMaitian, loadMaitian, openItem, pullMaitian, useDesk } from './desk.js'
import { t, useLang } from './i18n.js'
import { displayItem, posterOf } from './util.js'

const STATE = {
  awaiting_user: ['待你点发布', 'is-awaiting'],
  filled: ['已填写', 'is-awaiting'],
  running: ['正在填写', 'is-running'],
  failed: ['异常', 'is-failed'],
  not_logged_in: ['未登录', 'is-failed'],
  published: ['已发布', 'is-live'],
}

function rowOf(map, id) {
  const row = map?.[id]
  const task = row?.tasks?.find((x) => x.platform === 'bilibili')
  const metric = (row?.metrics ?? []).slice(-1)[0]
  return { row, task, metric }
}

function Thumb({ item }) {
  const poster = posterOf(displayItem(item))
  return poster ? <img className="md-dispatch-thumb" src={poster} alt="" draggable={false} /> : <span className="md-dispatch-thumb is-empty" />
}

function Row({ item, maitian, busy }) {
  const { task, metric } = rowOf(maitian.map, item.id)
  const [label, tone] = task ? STATE[task.state] ?? [task.state, ''] : [item.status === 'published' ? '已发布 · 未接入' : '未分发', 'is-idle']
  const can = item.kind === 'video' && item.status === 'ready' && !task
  return (
    <li className={`md-dispatch-row ${tone}`}>
      <Thumb item={item} />
      <button type="button" className="md-dispatch-main" onClick={() => openItem(item.id)}>
        <strong>{item.title}</strong>
        <span>
          <i className={`md-dispatch-dot ${tone}`} />
          {label}
          {task?.detail ? <em>{task.detail}</em> : null}
          {metric ? <em>{metric.views} 播放 · {metric.likes} 赞</em> : null}
        </span>
      </button>
      <div className="md-dispatch-acts">
        {task?.url ? <a className="md-btn is-small" href={task.url} target="_blank" rel="noreferrer">看作品</a> : null}
        {!task && can ? <button type="button" className="md-btn is-small is-primary" disabled={busy} onClick={() => dispatchToMaitian(item.id)}>排进麦田</button> : null}
        {task && task.state !== 'published' ? <button type="button" className="md-btn is-small" disabled={busy} onClick={() => pullMaitian(item.id)}>同步</button> : null}
        {task?.state === 'published' ? <button type="button" className="md-btn is-small" onClick={() => pullMaitian(item.id)}>回采数据</button> : null}
      </div>
    </li>
  )
}

export function DispatchView() {
  useLang()
  const items = useDesk(s => s.state.items)
  const maitian = useDesk(s => s.maitian)
  const job = useDesk(s => s.dispatchJob)
  const busy = job?.state === 'running'
  const map = maitian?.map ?? {}

  const rows = React.useMemo(() => {
    return items
      .filter((item) => !item.parentId)
      .filter((item) => map[item.id] || (item.kind === 'video' && ['ready', 'published'].includes(item.status)))
      .sort((a, b) => Number(Boolean(map[b.id])) - Number(Boolean(map[a.id])))
  }, [items, map])

  const queue = rows.filter((item) => !map[item.id] && item.status === 'ready')
  const live = rows.filter((item) => map[item.id] && map[item.id].tasks?.[0]?.state !== 'published')
  const done = rows.filter((item) => (map[item.id] ? map[item.id].tasks?.[0]?.state === 'published' : item.status === 'published'))

  return (
    <div className="md-page md-dispatch">
      <header className="md-dispatch-head">
        <div>
          <h1>分发</h1>
          <p>{t('机器只填表，最后一下由你点。')}</p>
        </div>
        <div className="md-dispatch-tools">
          {maitian?.ok === false ? <span className="md-dispatch-warn">{t('连不上麦田：{error}', { error: maitian.error || '' })}</span> : null}
          <button type="button" className="md-btn is-small" onClick={() => loadMaitian()}>{t('刷新')}</button>
        </div>
      </header>

      {job ? (
        <div className={`md-dispatch-job ${job.state}`}>
          <i className="md-dispatch-dot is-running" />
          <b>{job.itemId === rows[0]?.id ? rows[0]?.title ?? '' : ''}</b>
          <span>{job.step}</span>
          {job.log?.length ? <small>{job.log[job.log.length - 1]}</small> : null}
        </div>
      ) : null}

      <section className="md-dispatch-sec">
        <h2>{t('待分发')} <span>{queue.length}</span></h2>
        {queue.length ? <ul className="md-dispatch-list">{queue.map((item) => <Row key={item.id} item={item} maitian={maitian} busy={busy} />)}</ul> : <p className="md-muted">{t('没有待分发的成稿。先把视频做成稿、排上期，再回到这里。')}</p>}
      </section>

      <section className="md-dispatch-sec">
        <h2>{t('在途')} <span>{live.length}</span></h2>
        {live.length ? <ul className="md-dispatch-list">{live.map((item) => <Row key={item.id} item={item} maitian={maitian} busy={busy} />)}</ul> : <p className="md-muted">{t('没有在途的。')}</p>}
      </section>

      <section className="md-dispatch-sec">
        <h2>{t('已发布')} <span>{done.length}</span></h2>
        {done.length ? <ul className="md-dispatch-list">{done.map((item) => <Row key={item.id} item={item} maitian={maitian} busy={busy} />)}</ul> : <p className="md-muted">{t('还没有已发布的作品。')}</p>}
      </section>
    </div>
  )
}
