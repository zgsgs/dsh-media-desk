#!/usr/bin/env node
// 工作台 ↔ 麦田 桥接（最小闭环验证版）
//   push <itemId>    从 ~/.dsh/media-desk/state.json 取一条素材，生成麦田工程目录 + publish.json（只做 B站）
//   pull <itemId>    从麦田 hub.db 回读该期的链接与指标，写回 state.json（status/url/metrics）
//
// 设计原则：工作台只做"创作层"，不碰浏览器；发布与采集全部交给麦田。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const HOME = os.homedir();
const DESK = path.join(HOME, '.dsh/media-desk/state.json');
const ASSETS = path.join(HOME, '.dsh/profiles/desktop/node_modules/dsh-media-desk/assets');
const MAITIAN = process.env.MAITIAN_DIR || path.join(HOME, 'Documents/AI/mdldm-maitian');
const cfg = JSON.parse(fs.readFileSync(path.join(MAITIAN, 'config.json'), 'utf8'));
const ROOT = cfg.rootPath.replace(/^~/, HOME);
const META = path.join(HOME, '.dsh/media-desk/maitian-links.json'); // itemId → 期目录名

const slug = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function loadDesk() { return JSON.parse(fs.readFileSync(DESK, 'utf8')); }
function saveDesk(s) { fs.writeFileSync(DESK, JSON.stringify(s, null, 2) + '\n'); }
function links() { try { return JSON.parse(fs.readFileSync(META, 'utf8')); } catch { return {}; } }

function push(itemId) {
  const s = loadDesk();
  const it = s.items.find((x) => x.id === itemId);
  if (!it) throw new Error(`找不到素材 ${itemId}`);

  // 素材路径：state.json 里是 media-desk/assets/xxx，实际文件可能在工作台包内
  const resolve = (p) => {
    const cand = [path.join(HOME, '.dsh', p || ''), path.join(ASSETS, path.basename(p || ''))];
    return cand.find((c) => fs.existsSync(c));
  };
  const src = resolve(it.media?.src);
  if (!src) throw new Error(`素材文件不存在：${it.media?.src}`);

  const date = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); // 本地日期（UTC+8）
  const dir = path.join(ROOT, `${date}-${slug(it.title)}`);
  fs.mkdirSync(path.join(dir, '封面'), { recursive: true });

  // 1) 成片
  fs.copyFileSync(src, path.join(dir, '成片.mp4'));

  // 2) 4:3 封面（麦田 B站 只认 cover-4x3.png；从竖版海报居中裁 4:3 再放大到 1080x810）
  const poster = resolve(it.media?.poster) || resolve(it.media?.src);
  if (!poster) throw new Error('封面海报不存在');
  {
    const tmp = path.join(dir, '_crop.png');
    execFileSync('sips', ['-c', '405', '540', poster, '--out', tmp], { stdio: 'ignore' });
    execFileSync('sips', ['-z', '810', '1080', tmp, '--out', path.join(dir, '封面', 'cover-4x3.png')], { stdio: 'ignore' });
    fs.rmSync(tmp, { force: true });
  }

  // 3) 发布素材.md（麦田 make-publish 的契约格式）
  const tags = (it.tags || []).map((t) => `#${t}`).join(' ');
  // 麦田契约：字段标签单独一行，值写在下一行
  const md = `# ${it.title}

> 序号：1

## 三、B站

**标题：**
${it.title}

**简介：**
${it.body || ''}

**标签：**
${tags}
`;
  const mdPath = path.join(dir, '发布素材.md');
  fs.writeFileSync(mdPath, md);

  // 4) 生成并校验 publish.json
  const out = execFileSync('node', [path.join(MAITIAN, 'src/make-publish.mjs'), mdPath, dir], { encoding: 'utf8' });
  const ok = /✅ 校验通过/.test(out);
  const L = links();
  L[itemId] = path.basename(dir);
  fs.mkdirSync(path.dirname(META), { recursive: true });
  fs.writeFileSync(META, JSON.stringify(L, null, 2) + '\n');
  if (!ok) throw new Error(out);
  return { dir, episodeId: path.basename(dir), out };
}

function pull(itemId) {
  const ep = links()[itemId];
  if (!ep) throw new Error(`没有 ${itemId} 的发布记录，先 push`);

  const db = new DatabaseSync(path.join(MAITIAN, 'data/hub.db'));
  const task = db.prepare('select * from tasks where episode_id=? and platform=?').get(ep, 'bilibili');
  if (!task) throw new Error(`麦田没有 ${ep} 的 B站 任务记录`);
  const row = db.prepare('select * from metrics where episode_id=? and platform=? order by day desc limit 1').get(ep, 'bilibili');

  const s = loadDesk();
  const it = s.items.find((x) => x.id === itemId);
  it.status = task.state === 'published' ? 'published' : task.state;
  it.url = task.url || it.url;
  it.platform = 'B站';
  if (task.published_at && !it.publishedAt) it.publishedAt = task.published_at;

  if (row) {
    s.metrics = (s.metrics || []).filter((m) => !(m.itemId === itemId && m.platform === 'B站'));
    s.metrics.push({
      id: `mt_${itemId}_${row.day}`,
      itemId,
      platform: 'B站',
      date: `${row.day}T00:00:00.000Z`,
      views: row.views || 0,
      likes: row.likes || 0,
      comments: row.comments || 0,
      shares: row.shares || 0,
      saves: row.favorites || 0,
    });
  }
  saveDesk(s);
  return { episodeId: ep, task, metrics: row };
}

function statusAll() {
  const L = links();
  const db = new DatabaseSync(path.join(MAITIAN, 'data/hub.db'));
  const out = {};
  for (const [itemId, ep] of Object.entries(L)) {
    let tasks = [];
    let metrics = [];
    try { tasks = db.prepare('select platform,state,detail,url,published_at from tasks where episode_id=?').all(ep); } catch {}
    try { metrics = db.prepare('select day,platform,views,likes,comments,favorites,shares from metrics where episode_id=? order by day').all(ep); } catch {}
    out[itemId] = { episodeId: ep, tasks, metrics };
  }
  return out;
}

const [cmd, id] = process.argv.slice(2);
try {
  if (cmd === 'push') console.log(JSON.stringify(push(id), null, 2));
  else if (cmd === 'pull') console.log(JSON.stringify(pull(id), null, 2));
  else if (cmd === 'status') console.log(JSON.stringify(statusAll()));
  else { console.error('用法：node tools/maitian-bridge.mjs push|pull|status <itemId>'); process.exit(2); }
} catch (e) { console.error('❌ ' + e.message); process.exit(1); }
