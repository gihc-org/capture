/* ── State ─────────────────────────────────────────────── */
let token = localStorage.getItem('capture_token') || '';
let currentUser = null;
let nodes = [];
let edges = [];
let allUsers = [];
let myGroups = [];
let dragSrcId = null;
let linkMode = null;
let shareNodeId = null;

/* ── API ───────────────────────────────────────────────── */
const api = {
  async req(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(path.startsWith('/auth') ? path : `/api${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) { logout(); return null; }
    if (!res.ok) throw Object.assign(new Error(`${res.status}`), { status: res.status });
    if (res.status === 204) return null;
    return res.json();
  },
  login: (username, password) => api.req('POST', '/auth/token', { username, password }),
  register: (username, password) => api.req('POST', '/auth/register', { username, password }),
  me: () => api.req('GET', '/auth/me'),
  listNodes: () => api.req('GET', '/nodes'),
  createNode: (content, parent_id = null) => api.req('POST', '/nodes', { content, parent_id }),
  updateNode: (id, patch) => api.req('PATCH', `/nodes/${id}`, patch),
  delNode: (id) => api.req('DELETE', `/nodes/${id}`),
  listEdges: () => api.req('GET', '/edges'),
  createEdge: (from_id, to_id, kind) => api.req('POST', '/edges', { from_id, to_id, kind }),
  delEdge: (id) => api.req('DELETE', `/edges/${id}`),
  listUsers: () => api.req('GET', '/users'),
  listGroups: () => api.req('GET', '/groups'),
  createGroup: (name) => api.req('POST', '/groups', { name }),
  deleteGroup: (id) => api.req('DELETE', `/groups/${id}`),
  listMembers: (id) => api.req('GET', `/groups/${id}/members`),
  addMember: (groupId, userId) => api.req('POST', `/groups/${groupId}/members`, { user_id: userId }),
  removeMember: (groupId, userId) => api.req('DELETE', `/groups/${groupId}/members/${userId}`),
  listShares: (nodeId) => api.req('GET', `/nodes/${nodeId}/shares`),
  createShare: (nodeId, body) => api.req('POST', `/nodes/${nodeId}/shares`, body),
  deleteShare: (nodeId, shareId) => api.req('DELETE', `/nodes/${nodeId}/shares/${shareId}`),
};

/* ── Auth screen ───────────────────────────────────────── */
let authMode = 'login';

document.getElementById('tab-login').onclick = () => setAuthMode('login');
document.getElementById('tab-register').onclick = () => setAuthMode('register');

function setAuthMode(mode) {
  authMode = mode;
  document.getElementById('tab-login').classList.toggle('active', mode === 'login');
  document.getElementById('tab-register').classList.toggle('active', mode === 'register');
  document.getElementById('auth-btn').textContent = mode === 'login' ? 'Log ind' : 'Opret konto';
  document.getElementById('auth-error').classList.add('hidden');
}

document.getElementById('auth-btn').onclick = tryAuth;
['auth-username', 'auth-password'].forEach(id => {
  document.getElementById(id).addEventListener('keydown', e => {
    if (e.key === 'Enter') tryAuth();
  });
});

async function tryAuth() {
  const username = document.getElementById('auth-username').value.trim();
  const password = document.getElementById('auth-password').value;
  const errEl = document.getElementById('auth-error');
  errEl.classList.add('hidden');

  if (!username || !password) {
    errEl.textContent = 'Udfyld brugernavn og adgangskode';
    errEl.classList.remove('hidden');
    return;
  }

  try {
    if (authMode === 'register') {
      await api.register(username, password);
    }
    const data = await api.login(username, password);
    if (!data) return;
    token = data.access_token;
    localStorage.setItem('capture_token', token);
    await bootApp();
  } catch (e) {
    const msg = authMode === 'register'
      ? (e.status === 409 ? 'Brugernavnet er optaget' : e.status === 422 ? 'Brugernavn (2-50 tegn) og adgangskode (min. 8 tegn)' : 'Fejl ved oprettelse')
      : 'Forkert brugernavn eller adgangskode';
    errEl.textContent = msg;
    errEl.classList.remove('hidden');
  }
}

function logout() {
  localStorage.removeItem('capture_token');
  token = '';
  currentUser = null;
  document.getElementById('app').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('auth-username').value = '';
  document.getElementById('auth-password').value = '';
}

document.getElementById('btn-logout').onclick = logout;

async function boot() {
  if (!token) return;
  await bootApp();
}

async function bootApp() {
  try {
    [currentUser, nodes, edges, allUsers, myGroups] = await Promise.all([
      api.me(),
      api.listNodes(),
      api.listEdges(),
      api.listUsers(),
      api.listGroups(),
    ]);
    if (!currentUser) return;
    edges = edges || [];
    allUsers = allUsers || [];
    myGroups = myGroups || [];
    document.getElementById('user-label').textContent = currentUser.username;
    showApp();
  } catch {
    localStorage.removeItem('capture_token');
    token = '';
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
document.getElementById('btn-groups').onclick = async () => {
  myGroups = await api.listGroups() || [];
  switchTab('groups');
};

function switchTab(tab) {
  ['capture', 'organize', 'groups'].forEach(t => {
    document.getElementById(`${t}-view`).classList.toggle('hidden', t !== tab);
    document.getElementById(`btn-${t}`).classList.toggle('active', t === tab);
  });
  if (tab === 'organize') renderTree();
  if (tab === 'groups') renderGroups();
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

/* ── Share modal ───────────────────────────────────────── */
async function openShareModal(nodeId) {
  shareNodeId = nodeId;
  const modal = document.getElementById('share-modal');
  modal.classList.remove('hidden');
  await refreshShareList();
  updateShareTargetSelect();
}

async function refreshShareList() {
  const shares = await api.listShares(shareNodeId) || [];
  const el = document.getElementById('share-list');
  if (!shares.length) {
    el.innerHTML = '<p class="no-shares">Ikke delt med nogen</p>';
    return;
  }
  el.innerHTML = shares.map(s => {
    const who = s.shared_with_username
      ? `Bruger: ${esc(s.shared_with_username)}`
      : s.shared_with_group_name
        ? `Gruppe: ${esc(s.shared_with_group_name)}`
        : 'Alle (offentlig)';
    const perm = s.can_edit ? 'kan redigere' : 'kan se';
    return `<div class="share-entry" data-share-id="${s.id}">
      <span>${who} — ${perm}</span>
      <button class="share-del-btn" data-share-id="${s.id}">✕</button>
    </div>`;
  }).join('');

  el.querySelectorAll('.share-del-btn').forEach(btn => {
    btn.onclick = async () => {
      await api.deleteShare(shareNodeId, btn.dataset.shareId);
      await refreshShareList();
    };
  });
}

function updateShareTargetSelect() {
  const type = document.getElementById('share-target-type').value;
  const sel = document.getElementById('share-target-id');
  if (type === 'public') {
    sel.classList.add('hidden');
    return;
  }
  sel.classList.remove('hidden');
  if (type === 'user') {
    const others = allUsers.filter(u => u.id !== currentUser?.id);
    sel.innerHTML = others.map(u => `<option value="${u.id}">${esc(u.username)}</option>`).join('');
  } else {
    sel.innerHTML = myGroups.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
  }
}

document.getElementById('share-target-type').onchange = updateShareTargetSelect;

document.getElementById('share-add-btn').onclick = async () => {
  const type = document.getElementById('share-target-type').value;
  const targetId = document.getElementById('share-target-id').value;
  const canEdit = document.getElementById('share-can-edit').checked;

  const body = { can_edit: canEdit };
  if (type === 'user') body.shared_with_user_id = targetId;
  if (type === 'group') body.shared_with_group_id = targetId;

  try {
    await api.createShare(shareNodeId, body);
    await refreshShareList();
  } catch (e) {
    alert('Kunne ikke dele: ' + e.message);
  }
};

document.getElementById('share-close-btn').onclick = () => {
  document.getElementById('share-modal').classList.add('hidden');
  shareNodeId = null;
};

/* ── Groups view ───────────────────────────────────────── */
document.getElementById('new-group-btn').onclick = async () => {
  const name = prompt('Gruppenavn:');
  if (!name?.trim()) return;
  const g = await api.createGroup(name.trim());
  if (!g) return;
  myGroups.push(g);
  renderGroups();
};

function renderGroups() {
  const el = document.getElementById('groups-list');
  if (!myGroups.length) {
    el.innerHTML = '<p class="no-groups">Ingen grupper endnu</p>';
    return;
  }
  el.innerHTML = '';
  myGroups.forEach(g => {
    const card = document.createElement('div');
    card.className = 'group-card';
    card.innerHTML = `
      <div class="group-header">
        <strong>${esc(g.name)}</strong>
        <div class="group-actions">
          <button class="group-members-btn" data-id="${g.id}">Medlemmer</button>
          ${g.created_by === currentUser?.id ? `<button class="group-del-btn" data-id="${g.id}">Slet</button>` : ''}
        </div>
      </div>
      <div class="group-members-list" id="members-${g.id}" style="display:none"></div>
    `;
    el.appendChild(card);

    card.querySelector('.group-members-btn').onclick = () => toggleMembers(g.id);
    const delBtn = card.querySelector('.group-del-btn');
    if (delBtn) {
      delBtn.onclick = async () => {
        if (!confirm(`Slet gruppen "${g.name}"?`)) return;
        await api.deleteGroup(g.id);
        myGroups = myGroups.filter(x => x.id !== g.id);
        renderGroups();
      };
    }
  });
}

async function toggleMembers(groupId) {
  const el = document.getElementById(`members-${groupId}`);
  if (el.style.display !== 'none') { el.style.display = 'none'; return; }
  const members = await api.listMembers(groupId) || [];
  const group = myGroups.find(g => g.id === groupId);
  const isOwner = group?.created_by === currentUser?.id;
  const others = allUsers.filter(u => !members.find(m => m.id === u.id));

  el.innerHTML = `
    <ul class="member-list">
      ${members.map(m => `
        <li>${esc(m.username)}
          ${isOwner && m.id !== currentUser?.id ? `<button class="member-del-btn" data-uid="${m.id}" data-gid="${groupId}">fjern</button>` : ''}
        </li>
      `).join('')}
    </ul>
    ${isOwner && others.length ? `
      <div class="add-member-row">
        <select id="add-member-select-${groupId}">
          ${others.map(u => `<option value="${u.id}">${esc(u.username)}</option>`).join('')}
        </select>
        <button class="add-member-btn" data-gid="${groupId}">Tilføj</button>
      </div>
    ` : ''}
  `;
  el.style.display = 'block';

  el.querySelectorAll('.member-del-btn').forEach(btn => {
    btn.onclick = async () => {
      await api.removeMember(btn.dataset.gid, btn.dataset.uid);
      await toggleMembers(groupId);
      await toggleMembers(groupId);
    };
  });
  el.querySelectorAll('.add-member-btn').forEach(btn => {
    btn.onclick = async () => {
      const uid = document.getElementById(`add-member-select-${groupId}`).value;
      await api.addMember(groupId, uid);
      await toggleMembers(groupId);
      await toggleMembers(groupId);
    };
  });
}

/* ── Render node ───────────────────────────────────────── */
function renderNode(node) {
  const nodeEdges = edges.filter(e => e.from_id === node.id || e.to_id === node.id);
  const isOwner = !node.owner_id || node.owner_id === currentUser?.id;

  const wrap = document.createElement('div');
  wrap.className = 'tree-node';
  wrap.dataset.id = node.id;
  wrap.draggable = isOwner;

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

  if (isOwner) {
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

    const shareBtn = document.createElement('button');
    shareBtn.textContent = '⇒ del';
    shareBtn.title = 'Del denne node';
    shareBtn.onclick = e => { e.stopPropagation(); openShareModal(node.id); };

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

    actions.append(editBtn, addChildBtn, linkBtn, shareBtn, delBtn);
  }

  row.append(toggle, label, actions);
  wrap.appendChild(row);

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
      if (isOwner) {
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
      }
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

  row.addEventListener('click', () => {
    if (linkMode && linkMode !== node.id) finishLink(node.id);
  });

  if (isOwner) {
    wrap.addEventListener('dragstart', e => {
      if (linkMode) { e.preventDefault(); return; }
      dragSrcId = node.id;
      wrap.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    });
    wrap.addEventListener('dragend', () => wrap.classList.remove('dragging'));
  }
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
