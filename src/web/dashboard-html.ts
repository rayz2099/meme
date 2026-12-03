/**
 * 本地 Meme Hub Dashboard + L2 去重审核单页 HTML 模板。
 * 零前端构建依赖，支持按平台/UID/类型筛选并严格按收藏原始顺序预览，以及 L2 疑似重复保留最大合并。
 */
export const DASHBOARD_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Meme Hub · Dashboard & 去重审核</title>
<style>
  :root {
    --bg: #0f1014; --panel: #171920; --card: #1f222b; --border: #2c303d;
    --text: #eef0f6; --muted: #9399ad; --accent: #3b82f6; --green: #22c55e; --amber: #f59e0b;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); }
  header {
    position: sticky; top: 0; z-index: 20; display: flex; align-items: center; justify-content: space-between;
    padding: 14px 24px; background: rgba(15, 16, 20, 0.92); backdrop-filter: blur(10px); border-bottom: 1px solid var(--border);
  }
  .brand { font-size: 17px; font-weight: 700; letter-spacing: 0.2px; }
  .tabs { display: flex; gap: 8px; }
  .tab {
    padding: 8px 14px; border-radius: 8px; border: 1px solid var(--border); background: var(--panel);
    color: var(--muted); cursor: pointer; font-size: 13px; font-weight: 600;
  }
  .tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
  .badge {
    display: inline-block; margin-left: 6px; padding: 1px 7px; border-radius: 99px;
    background: var(--amber); color: #111; font-size: 11px; font-weight: 700;
  }
  main { max-width: 1440px; margin: 0 auto; padding: 20px 24px 48px; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 18px; }
  .stat { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; }
  .stat-label { font-size: 12px; color: var(--muted); }
  .stat-val { font-size: 22px; font-weight: 700; margin-top: 4px; }
  .toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 16px; }
  select, button {
    padding: 8px 12px; border-radius: 8px; border: 1px solid var(--border);
    background: var(--panel); color: var(--text); font-size: 13px;
  }
  button { cursor: pointer; font-weight: 600; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button.success { background: var(--green); border-color: var(--green); color: #08120c; }
  button.ghost { background: #262934; color: var(--text); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 14px; }
  .meme-card {
    background: var(--card); border: 1px solid var(--border); border-radius: 10px; overflow: hidden;
    display: flex; flex-direction: column; cursor: pointer; transition: transform 0.12s ease, border-color 0.12s ease;
  }
  .meme-card:hover { transform: translateY(-2px); border-color: var(--accent); }
  .thumb-wrap {
    position: relative; height: 176px; background: #0a0b0e;
    display: flex; align-items: center; justify-content: center; padding: 8px;
  }
  .thumb-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 4px; }
  .seq-pill {
    position: absolute; top: 8px; left: 8px; padding: 2px 7px; border-radius: 6px;
    background: rgba(0, 0, 0, 0.72); font-size: 11px; font-family: monospace; color: #ddd;
  }
  .anim-pill {
    position: absolute; top: 8px; right: 8px; padding: 2px 7px; border-radius: 6px;
    background: rgba(245, 158, 11, 0.9); color: #111; font-size: 11px; font-weight: 700;
  }
  .card-meta { padding: 9px 10px; font-size: 11px; color: var(--muted); font-family: monospace; line-height: 1.5; }
  .card-meta strong { color: var(--text); font-weight: 600; }
  .dedup-card {
    background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 16px;
  }
  .dedup-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; font-size: 13px; color: var(--muted); }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .side { background: var(--card); border: 2px solid var(--border); border-radius: 10px; padding: 12px; text-align: center; }
  .side.recommended { border-color: var(--green); }
  .rec-tag {
    display: inline-block; margin-bottom: 8px; padding: 2px 8px; border-radius: 99px;
    background: rgba(34, 197, 94, 0.16); color: var(--green); font-size: 11px; font-weight: 700;
  }
  .side img { max-width: 260px; max-height: 240px; object-fit: contain; background: #0a0b0e; border-radius: 6px; }
  .side-meta { font-size: 12px; color: var(--muted); margin-top: 8px; font-family: monospace; line-height: 1.5; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; margin-top: 14px; }
  .empty { text-align: center; padding: 48px 16px; color: var(--muted); }
  .modal {
    position: fixed; inset: 0; background: rgba(0, 0, 0, 0.82); display: none;
    align-items: center; justify-content: center; z-index: 50; padding: 24px;
  }
  .modal.open { display: flex; }
  .modal-box {
    background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
    max-width: 720px; width: 100%; padding: 18px; text-align: center;
  }
  .modal-box img { max-width: 100%; max-height: 62vh; object-fit: contain; background: #0a0b0e; border-radius: 8px; }
  .modal-meta { margin-top: 12px; font-size: 12px; font-family: monospace; color: var(--muted); line-height: 1.6; }
</style>
</head>
<body>
  <header>
    <div class="brand">Meme Hub · 本地表情资产库</div>
    <div class="tabs">
      <button class="tab active" id="tab-dashboard" onclick="switchTab('dashboard')">表情总览 Dashboard</button>
      <button class="tab" id="tab-review" onclick="switchTab('review')">
        L2 疑似重复审核 <span class="badge" id="pending-badge">0</span>
      </button>
    </div>
  </header>

  <main>
    <div class="stats" id="stats-bar"></div>

    <section id="view-dashboard">
      <div class="toolbar">
        <select id="filter-uid" onchange="renderDashboard()"></select>
        <select id="filter-type" onchange="renderDashboard()">
          <option value="all">全部类型（动图 + 静图）</option>
          <option value="favorite_animated">仅动图 (favorite_animated)</option>
          <option value="favorite_static">仅静图 (favorite_static)</option>
        </select>
        <span id="order-hint" style="font-size:12px;color:var(--muted);">排序：严格按小红书收藏列表原顺序（order_index ASC）</span>
      </div>
      <div class="grid" id="meme-grid"></div>
    </section>

    <section id="view-review" style="display:none;">
      <div class="toolbar">
        <button class="success" id="btn-merge-all" onclick="mergeAllLargest()">一键全部合并（均保留最大到 library）</button>
        <span style="font-size:12px;color:var(--muted);">保留规则：优先分辨率像素面积更大，面积相同时保留文件体积更大</span>
      </div>
      <div id="dedup-list"></div>
    </section>
  </main>

  <div class="modal" id="lightbox" onclick="closeModal(event)">
    <div class="modal-box" onclick="event.stopPropagation()">
      <img id="modal-img" src="" />
      <div class="modal-meta" id="modal-meta"></div>
      <div class="actions"><button class="ghost" onclick="closeModal()">关闭</button></div>
    </div>
  </div>

<script>
let state = { items: [], candidates: [], stats: { assets: 0, refs: 0, pendingDedup: 0 } };

function fmtKB(bytes) { return (bytes / 1024).toFixed(1) + ' KB'; }

function switchTab(name) {
  document.getElementById('tab-dashboard').classList.toggle('active', name === 'dashboard');
  document.getElementById('tab-review').classList.toggle('active', name === 'review');
  document.getElementById('view-dashboard').style.display = name === 'dashboard' ? 'block' : 'none';
  document.getElementById('view-review').style.display = name === 'review' ? 'block' : 'none';
}

async function refreshAll() {
  const [dashRes, candRes] = await Promise.all([
    fetch('/api/dashboard'),
    fetch('/api/candidates'),
  ]);
  const dash = await dashRes.json();
  state.items = dash.items;
  state.stats = dash.stats;
  state.candidates = await candRes.json();

  renderStats();
  populateUidFilter();
  renderDashboard();
  renderCandidates();
}

function renderStats() {
  const animCount = state.items.filter(i => i.isAnimated === 1).length;
  const staticCount = state.items.length - animCount;
  document.getElementById('pending-badge').textContent = String(state.stats.pendingDedup);
  document.getElementById('stats-bar').innerHTML = \`
    <div class="stat"><div class="stat-label">底层唯一资产 (CAS)</div><div class="stat-val">\${state.stats.assets}</div></div>
    <div class="stat"><div class="stat-label">收藏引用总数</div><div class="stat-val">\${state.stats.refs}</div></div>
    <div class="stat"><div class="stat-label">动图 / 静图</div><div class="stat-val">\${animCount} / \${staticCount}</div></div>
    <div class="stat"><div class="stat-label">待审核疑似重复 (L2)</div><div class="stat-val">\${state.stats.pendingDedup}</div></div>
  \`;
}

function populateUidFilter() {
  const sel = document.getElementById('filter-uid');
  const prev = sel.value;
  const groups = new Map();
  for (const it of state.items) {
    const key = it.platform + '/' + it.uid;
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  const opts = ['<option value="all">全部账号 (' + state.items.length + ')</option>'];
  for (const [k, cnt] of groups.entries()) {
    opts.push('<option value="' + k + '">' + k + ' (' + cnt + ')</option>');
  }
  sel.innerHTML = opts.join('');
  if ([...sel.options].some(o => o.value === prev)) {
    sel.value = prev;
  }
}

function renderDashboard() {
  const uidVal = document.getElementById('filter-uid').value || 'all';
  const typeVal = document.getElementById('filter-type').value || 'all';
  const filtered = state.items.filter(it => {
    if (uidVal !== 'all' && (it.platform + '/' + it.uid) !== uidVal) return false;
    if (typeVal !== 'all' && it.memeType !== typeVal) return false;
    return true;
  });

  const grid = document.getElementById('meme-grid');
  if (!filtered.length) {
    grid.innerHTML = '<div class="empty">当前筛选条件下没有表情。</div>';
    return;
  }

  grid.innerHTML = filtered.map((it, idx) => \`
    <div class="meme-card" onclick="openModal(\${it.refId})">
      <div class="thumb-wrap">
        <span class="seq-pill">#\${it.orderIndex + 1}</span>
        \${it.isAnimated ? '<span class="anim-pill">动图 ' + it.frameCount + '帧</span>' : ''}
        <img loading="lazy" src="/img/\${it.sha256}" />
      </div>
      <div class="card-meta">
        <div><strong>\${it.ext.toUpperCase()}</strong> · \${it.width}×\${it.height} · \${fmtKB(it.sizeBytes)}</div>
        <div>\${it.platform}/\${it.uid.slice(0, 8)}… · \${it.sha256.slice(0, 8)}</div>
      </div>
    </div>
  \`).join('');
}

function renderCandidates() {
  const box = document.getElementById('dedup-list');
  const mergeAllBtn = document.getElementById('btn-merge-all');
  mergeAllBtn.style.display = state.candidates.length ? 'inline-block' : 'none';

  if (!state.candidates.length) {
    box.innerHTML = '<div class="empty">当前没有待审核的 L2 疑似重复表情。</div>';
    return;
  }

  box.innerHTML = state.candidates.map(c => {
    const a = c.assetA, b = c.assetB;
    const recA = c.recommendedKeep === 'a';
    const recAction = recA ? 'keep_a' : 'keep_b';
    return \`
      <div class="dedup-card">
        <div class="dedup-head">
          <span>候选 #\${c.id} · 汉明距离 <b>\${c.distance}</b> · \${c.reason}</span>
          <span>合并后将自动刷新 library 硬链接视图</span>
        </div>
        <div class="pair">
          <div class="side \${recA ? 'recommended' : ''}">
            \${recA ? '<div class="rec-tag">推荐保留（最大）</div>' : '<div style="height:26px"></div>'}
            <div><img src="/img/\${a.sha256}" /></div>
            <div class="side-meta">
              <b>\${a.ext.toUpperCase()}</b> · \${a.width}×\${a.height} (\${(a.width*a.height/1e6).toFixed(2)}MP) · \${fmtKB(a.sizeBytes)} · \${a.frameCount}帧<br/>
              sha256: \${a.sha256.slice(0, 16)}
            </div>
          </div>
          <div class="side \${!recA ? 'recommended' : ''}">
            \${!recA ? '<div class="rec-tag">推荐保留（最大）</div>' : '<div style="height:26px"></div>'}
            <div><img src="/img/\${b.sha256}" /></div>
            <div class="side-meta">
              <b>\${b.ext.toUpperCase()}</b> · \${b.width}×\${b.height} (\${(b.width*b.height/1e6).toFixed(2)}MP) · \${fmtKB(b.sizeBytes)} · \${b.frameCount}帧<br/>
              sha256: \${b.sha256.slice(0, 16)}
            </div>
          </div>
        </div>
        <div class="actions">
          <button class="success" onclick="resolveOne(\${c.id},'\${recAction}','\${a.sha256}','\${b.sha256}')">保留最大并合并（推荐）</button>
          <button class="primary" onclick="resolveOne(\${c.id},'keep_a','\${a.sha256}','\${b.sha256}')">强制保留左侧</button>
          <button class="primary" onclick="resolveOne(\${c.id},'keep_b','\${a.sha256}','\${b.sha256}')">强制保留右侧</button>
          <button class="ghost" onclick="resolveOne(\${c.id},'ignore','\${a.sha256}','\${b.sha256}')">非重复（忽略）</button>
        </div>
      </div>
    \`;
  }).join('');
}

async function resolveOne(id, action, sha256A, sha256B) {
  await fetch('/api/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, action, sha256A, sha256B })
  });
  await refreshAll();
}

async function mergeAllLargest() {
  await fetch('/api/resolve-all-largest', { method: 'POST' });
  await refreshAll();
}

function openModal(refId) {
  const it = state.items.find(x => x.refId === refId);
  if (!it) return;
  document.getElementById('modal-img').src = '/img/' + it.sha256;
  const seq = String(it.orderIndex + 1).padStart(4, '0');
  const libPath = 'library/' + it.platform + '/' + it.uid + '/' + it.memeType + '/' + seq + '_' + it.sha256.slice(0, 8) + '.' + it.ext;
  document.getElementById('modal-meta').innerHTML =
    '收藏顺位: #' + (it.orderIndex + 1) + ' | 账号: ' + it.platform + '/' + it.uid + '<br/>' +
    '格式: ' + it.ext.toUpperCase() + ' | 分辨率: ' + it.width + '×' + it.height + ' | 体积: ' + fmtKB(it.sizeBytes) + ' | 帧数: ' + it.frameCount + '<br/>' +
    'remote_id: ' + it.remoteId + ' | sha256: ' + it.sha256 + '<br/>' +
    '视图路径: ' + libPath;
  document.getElementById('lightbox').classList.add('open');
}

function closeModal() {
  document.getElementById('lightbox').classList.remove('open');
}

refreshAll();
</script>
</body>
</html>`;
