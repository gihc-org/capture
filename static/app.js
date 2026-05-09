/* ── State ─────────────────────────────────────────────── */
let apiKey = localStorage.getItem('capture_api_key') || '';
let nodes = [];
let edges = [];
let dragSrcId = null;
let linkMode = null; // id of node waiting for a link target

/* ── API ───────────────────────────────────────────────── */
const api = {
  async req(method, path, body) {
    const res = await fetch(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) { logout(); return null; }
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
    if (res.status === 204) return null;
    return res.json();
  },
  listNodes: () => api.req('GET', '/nodes'),
  createNode: (content, parent_id = null) => api.req('POST', '/nodes', { content, parent_id }),
  updateNode: (id, patch) => api.req('PATCH', `/nodes/${id}`, patch),
  delNode: (id) => api.req('DELETE', `/nodes/${id}`),
  listEdges: () => api.req('GET', '/edges'),
  createEdge: (from_id, to_id, kind) => api.req('POST', '/edges', { from_id, to_id, kind }),
  delEdge: (id) => api.req('DELETE', `/edges/${id}`),
};

/* ── Auth ──────────────────────────────────────────────── */
document.getElementById('auth-btn').onclick = tryLogin;
document.getElementById('api-key-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') tryLogin();
});

async function tryLogin() {
  apiKey = document.getElementById('api-key-input').value.trim();
  try {
    const result = await api.listNodes();
    if (result === null) return;
    localStorage.setItem('capture_api_key', apiKey);
    nodes = result;
    edges = (await api.listEdges()) || [];
    showApp();
  } catch {
    document.getElementById('auth-error').classList.remove('hidden');
  }
}

function logout() {
  localStorage.removeItem('capture_api_key');
  apiKey = '';
  document.getElementById('app').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('api-key-input').value = '';
}

document.getElementById('btn-logout').onclick = logout;

async function boot() {
  if (!apiKey) return;
  try {
    [nodes, edges] = await Promise.all([api.listNodes(), api.listEdges()]);
    if (nodes === null) return;
    edges = edges || [];
    showApp();
  } catch {
    localStorage.removeItem('capture_api_key');
  }
}

function showApp() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  renderCapture();
  document.getElementById('capture-input').focus();
}

/* ── Tab switching ─────────────────────────────────────── */
document.getElementById('btn-capture').onclick = () => switchTab('capture');
document.getElementById('btn-organize').onclick = async () => {
  [nodes, edges] = await Promise.all([api.listNodes(), api.listEdges()]);
  edges = edges || [];
  switchTab('organize');
};

function switchTab(tab) {
  document.getElementById('capture-view').classList.toggle('hidden', tab !== 'capture');
  document.getElementById('organize-view').classList.toggle('hidden', tab !== 'organize');
  document.getElementById('btn-capture').classList.toggle('active', tab === 'capture');
  document.getElementById('btn-organize').classList.toggle('active', tab === 'organize');
  if (tab === 'organize') renderTree();
  if (tab === 'capture') {
    renderCapture();
    document.getElementById('capture-input').focus();
  }
}

/* ── Capture mode ──────────────────────────────────────── */
document.getElementById('capture-input').addEventListener('keydown', async e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    await saveCapture();
  }
});

document.getElementById('capture-save').onclick = saveCapture;

async function saveCapture() {
  const input = document.getElementById('capture-input');
  const content = input.value.trim();
  if (!content) return;
  input.value = '';
  const node = await api.createNode(content);
  if (!node) return;
  nodes.unshift(node);
  renderCapture();
  input.focus();
}

function renderCapture() {
  const list = document.getElementById('recent-list');
  const recent = [...nodes]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 20);
  list.innerHTML = recent.map(n => `
    <li class="recent-item" data-id="${n.id}">
      <span class="content">${esc(n.content)}</span>
      <span class="meta">${timeAgo(n.created_at)}</span>
    </li>
  `).join('');
}

/* ── Organize mode ─────────────────────────────────────── */
document.getElementById('expand-all').onclick = () => {
  document.querySelectorAll('.children').forEach(el => el.classList.remove('hidden'));
  document.querySelectorAll('.toggle-btn').forEach(el => el.textContent = '▾');
};
document.getElementById('collapse-all').onclick = () => {
  document.querySelectorAll('.children').forEach(el => el.classList.add('hidden'));
  document.querySelectorAll('.toggle-btn').forEach(el => el.textContent = '▸');
};

function buildTree(nodes) {
  const map = {};
  nodes.forEach(n => (map[n.id] = { ...n, children: [] }));
  const roots = [];
  nodes.forEach(n => {
    if (n.parent_id && map[n.parent_id]) {
      map[n.parent_id].children.push(map[n.id]);
    } else if (!n.parent_id) {
      roots.push(map[n.id]);
    }
  });
  const sort = arr => { arr.sort((a, b) => a.position - b.position); arr.forEach(n => sort(n.children)); };
  sort(roots);
  const orphans = nodes.filter(n => n.parent_id && !map[n.parent_id]);
  return { roots, orphans };
}

function renderTree() {
  cancelLinkMode();
  const root = document.getElementById('tree-root');
  const { roots, orphans } = buildTree(nodes);
  root.innerHTML = '';
  roots.forEach(n => root.appendChild(renderNode(n)));
  if (orphans.length) {
    const h = document.createElement('div');
    h.className = 'orphan-header';
    h.textContent = 'Forældreløse noder';
    root.appendChild(h);
    orphans.forEach(n => root.appendChild(renderNode({ ...n, children: [] })));
  }
}

/* ── Link mode ─────────────────────────────────────────── */
const KIND_LABELS = {
  inspireret_af: 'inspireret af',
  modsiger: 'modsiger',
  relaterer_til: 'relaterer til',
};

function startLinkMode(fromId) {
  linkMode = fromId;
  document.getElementById('link-banner').classList.remove('hidden');
  document.querySelectorAll('.tree-node').forEach(el => {
    if (el.dataset.id !== fromId) el.classList.add('link-target');
  });
}

function cancelLinkMode() {
  linkMode = null;
  document.getElementById('link-banner').classList.add('hidden');
  document.querySelectorAll('.link-target').forEach(el => el.classList.remove('link-target'));
}

document.getElementById('link-cancel').onclick = cancelLinkMode;

async function finishLink(toId) {
  if (!linkMode || linkMode === toId) { cancelLinkMode(); return; }
  const fromId = linkMode;
  cancelLinkMode();

  const kind = await pickKind();
  if (!kind) return;

  const edge = await api.createEdge(fromId, toId, kind);
  if (!edge) return;
  edges.push(edge);
  renderTree();
}

function pickKind() {
  return new Promise(resolve => {
    const modal = document.getElementById('kind-modal');
    modal.classList.remove('hidden');
    const handler = e => {
      const kind = e.target.dataset.kind;
      if (!kind) return;
      modal.classList.add('hidden');
      modal.removeEventListener('click', handler);
      resolve(kind);
    };
    const cancel = () => { modal.classList.add('hidden'); modal.removeEventListener('click', handler); resolve(null); };
    modal.addEventListener('click', handler);
    document.getElementById('kind-cancel').onclick = cancel;
  });
}

/* ── Render node ───────────────────────────────────────── */
function renderNode(node) {
  const nodeEdges = edges.filter(e => e.from_id === node.id || e.to_id === node.id);

  const wrap = document.createElement('div');
  wrap.className = 'tree-node';
  wrap.dataset.id = node.id;
  wrap.draggable = true;

  const row = document.createElement('div');
  row.className = 'node-row';

  const toggle = document.createElement('button');
  toggle.className = 'toggle-btn';
  toggle.textContent = node.children && node.children.length ? '▾' : ' ';

  const label = document.createElement('span');
  label.className = 'node-label';
  label.textContent = node.content;

  const actions = document.createElement('div');
  actions.className = 'node-actions';

  const editBtn = document.createElement('button');
  editBtn.textContent = 'rediger';
  editBtn.onclick = e => { e.stopPropagation(); startEdit(node, label, editBtn); };

  const addChildBtn = document.createElement('button');
  addChildBtn.className = 'node-add-child';
  addChildBtn.textContent = '+ barn';
  addChildBtn.onclick = e => { e.stopPropagation(); addChild(node.id, childrenEl); };

  const linkBtn = document.createElement('button');
  linkBtn.textContent = '⇝ link';
  linkBtn.title = 'Opret relation til anden node';
  linkBtn.onclick = e => { e.stopPropagation(); startLinkMode(node.id); };

  const delBtn = document.createElement('button');
  delBtn.textContent = 'slet';
  delBtn.onclick = async e => {
    e.stopPropagation();
    if (!confirm(`Slet "${node.content}"?`)) return;
    await api.delNode(node.id);
    nodes = nodes.filter(n => n.id !== node.id);
    edges = edges.filter(e => e.from_id !== node.id && e.to_id !== node.id);
    renderTree();
  };

  actions.append(editBtn, addChildBtn, linkBtn, delBtn);
  row.append(toggle, label, actions);
  wrap.appendChild(row);

  // Edge badges
  if (nodeEdges.length) {
    const edgeList = document.createElement('div');
    edgeList.className = 'edge-list';
    nodeEdges.forEach(edge => {
      const isFrom = edge.from_id === node.id;
      const otherId = isFrom ? edge.to_id : edge.from_id;
      const otherNode = nodes.find(n => n.id === otherId);
      const otherLabel = otherNode ? otherNode.content : '(slettet)';
      const badge = document.createElement('span');
      badge.className = `edge-badge edge-${edge.kind}`;
      const arrow = isFrom ? '→' : '←';
      badge.textContent = `${arrow} ${KIND_LABELS[edge.kind] || edge.kind}: ${otherLabel}`;
      const removeBtn = document.createElement('button');
      removeBtn.className = 'edge-remove';
      removeBtn.textContent = '✕';
      removeBtn.title = 'Fjern relation';
      removeBtn.onclick = async ev => {
        ev.stopPropagation();
        await api.delEdge(edge.id);
        edges = edges.filter(e => e.id !== edge.id);
        renderTree();
      };
      badge.appendChild(removeBtn);
      edgeList.appendChild(badge);
    });
    wrap.appendChild(edgeList);
  }

  const childrenEl = document.createElement('div');
  childrenEl.className = 'children';
  if (node.children && node.children.length) {
    node.children.forEach(c => childrenEl.appendChild(renderNode(c)));
  }
  wrap.appendChild(childrenEl);

  toggle.onclick = e => {
    e.stopPropagation();
    const hidden = childrenEl.classList.toggle('hidden');
    toggle.textContent = hidden ? '▸' : '▾';
  };

  // Click in link mode = pick target
  row.addEventListener('click', () => {
    if (linkMode && linkMode !== node.id) finishLink(node.id);
  });

  // Drag-and-drop for hierarchy
  wrap.addEventListener('dragstart', e => {
    if (linkMode) { e.preventDefault(); return; }
    dragSrcId = node.id;
    wrap.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });
  wrap.addEventListener('dragend', () => wrap.classList.remove('dragging'));
  row.addEventListener('dragover', e => { e.preventDefault(); row.classList.add('drag-over'); });
  row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
  row.addEventListener('drop', async e => {
    e.preventDefault();
    e.stopPropagation();
    row.classList.remove('drag-over');
    if (!dragSrcId || dragSrcId === node.id) return;
    await api.updateNode(dragSrcId, { parent_id: node.id });
    nodes = (await api.listNodes()) || nodes;
    renderTree();
  });

  return wrap;
}

function startEdit(node, labelEl, editBtn) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'node-label-input';
  input.value = node.content;
  labelEl.replaceWith(input);
  editBtn.textContent = 'gem';
  input.focus();

  const save = async () => {
    const content = input.value.trim();
    if (content && content !== node.content) {
      await api.updateNode(node.id, { content });
      node.content = content;
      const idx = nodes.findIndex(n => n.id === node.id);
      if (idx !== -1) nodes[idx].content = content;
    }
    input.replaceWith(labelEl);
    labelEl.textContent = node.content;
    editBtn.textContent = 'rediger';
    editBtn.onclick = e => { e.stopPropagation(); startEdit(node, labelEl, editBtn); };
  };

  editBtn.onclick = e => { e.stopPropagation(); save(); };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') save();
    if (e.key === 'Escape') {
      input.replaceWith(labelEl);
      editBtn.textContent = 'rediger';
      editBtn.onclick = e2 => { e2.stopPropagation(); startEdit(node, labelEl, editBtn); };
    }
  });
}

async function addChild(parentId, childrenEl) {
  const content = prompt('Ny undernode:');
  if (!content?.trim()) return;
  const node = await api.createNode(content.trim(), parentId);
  if (!node) return;
  nodes.push(node);
  renderTree();
}

/* ── Helpers ───────────────────────────────────────────── */
function esc(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return 'lige nu';
  if (s < 3600) return `${Math.floor(s / 60)} min siden`;
  if (s < 86400) return `${Math.floor(s / 3600)} t siden`;
  return `${Math.floor(s / 86400)} d siden`;
}

/* ── Boot ──────────────────────────────────────────────── */
boot();
