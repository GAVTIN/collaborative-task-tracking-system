const TOKEN_KEY = 'taskflow-session';
const PAGE_SIZE = 8;

const state = {
  token: sessionStorage.getItem(TOKEN_KEY),
  user: null,
  teams: [],
  tasks: [],
  meta: { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 },
  page: 1,
  status: '',
  view: 'all',
  teamId: '',
  search: '',
};

const $ = (selector) => document.querySelector(selector);
const authScreen = $('#authScreen');
const dashboard = $('#dashboard');
const authForm = $('#authForm');
const taskDialog = $('#taskDialog');
const taskForm = $('#taskForm');
let authMode = 'login';
let searchTimer;
let toastTimer;

function initials(name = '') {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'TF';
}

function showAuth(message = '') {
  state.user = null;
  authScreen.hidden = false;
  dashboard.hidden = true;
  $('#authMessage').textContent = message;
}

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast${type === 'error' ? ' error' : ''}`;
  toast.textContent = message;
  $('#toastRegion').replaceChildren(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.remove(), 3600);
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers);
  if (state.token) headers.set('Authorization', `Bearer ${state.token}`);
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');

  const response = await fetch(`/api${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const payload = response.status === 204 ? null : await response.json();

  if (!response.ok) {
    if (response.status === 401 && state.token) {
      state.token = null;
      sessionStorage.removeItem(TOKEN_KEY);
      showAuth('Your session has expired. Sign in to continue.');
    }
    const problem = payload?.error;
    const details = Array.isArray(problem?.details) ? problem.details.map((item) => item.message).join(' ') : '';
    throw new Error([problem?.message, details].filter(Boolean).join(' ') || `Request failed (${response.status})`);
  }

  return payload?.meta ? payload : payload?.data;
}

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === 'register';
  $('#nameField').hidden = !registering;
  $('#authName').required = registering;
  $('#authPassword').autocomplete = registering ? 'new-password' : 'current-password';
  $('#authEyebrow').textContent = registering ? 'A BETTER WAY TO WORK' : 'YOUR WORKSPACE AWAITS';
  $('#authHeading').textContent = registering ? 'Create your account' : 'Welcome back';
  $('#authIntro').textContent = registering
    ? 'Start a workspace and bring your team together.'
    : 'Sign in to pick up where your team left off.';
  $('#authSubmit').innerHTML = registering ? 'Create account <span aria-hidden="true">→</span>' : 'Sign in <span aria-hidden="true">→</span>';
  $('#authSwitchText').textContent = registering ? 'Already have an account?' : 'New to Taskflow?';
  $('#authSwitch').textContent = registering ? 'Sign in' : 'Create an account';
  $('#authMessage').textContent = '';
}

function updateIdentity() {
  const name = state.user?.name || 'Your account';
  $('#userName').textContent = name;
  $('#userEmail').textContent = state.user?.email || '';
  $('#userAvatar').textContent = initials(name);
  const firstName = name.split(/\s+/)[0];
  $('#welcomeHeading').textContent = `Let's make today count, ${firstName}.`;
}

function updateDate() {
  const now = new Date();
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(now);
  const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(now);
  const hour = now.getHours();
  $('#greeting').textContent = hour < 12 ? 'A FRESH START' : hour < 18 ? 'KEEP THE MOMENTUM' : 'WINDING DOWN';
  $('#todayLabel').textContent = date;
  $('#dateLabel').textContent = shortDate;
}

function fillTeamOptions() {
  const select = $('#taskTeam');
  const filter = $('#teamFilter');
  select.replaceChildren(new Option('Personal tasks', ''));
  filter.replaceChildren(new Option('All spaces', ''), new Option('Personal tasks', 'personal'));

  for (const team of state.teams) {
    select.add(new Option(team.name, String(team.id)));
    filter.add(new Option(team.name, String(team.id)));
  }

  const teamLinks = $('#teamLinks');
  teamLinks.replaceChildren();
  for (const team of state.teams) {
    const link = document.createElement('button');
    link.className = 'team-link';
    link.type = 'button';
    link.dataset.teamId = String(team.id);
    const dot = document.createElement('span');
    dot.className = 'team-dot';
    dot.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.textContent = team.name;
    link.append(dot, name);
    teamLinks.append(link);
  }
  $('#teamCount').textContent = String(state.teams.length);
}

async function loadSummary() {
  const filters = [
    'status=open,in_progress',
    'status=in_progress',
    'status=completed',
    'overdue=true',
  ];
  const results = await Promise.all(filters.map((filter) => api(`/tasks?limit=1&${filter}`)));
  const counts = results.map((result) => result.meta.total);
  $('#activeCount').textContent = String(counts[0]);
  $('#progressCount').textContent = String(counts[1]);
  $('#completedCount').textContent = String(counts[2]);
  $('#lateCount').textContent = String(counts[3]);
  $('#overdueNavCount').textContent = String(counts[3]);
}

function taskQuery() {
  const params = new URLSearchParams({ page: String(state.page), limit: String(PAGE_SIZE), sortBy: 'dueDate', order: 'asc' });
  if (state.search) params.set('q', state.search);
  if (state.status) params.set('status', state.status);
  if (state.view === 'mine') params.set('assignee', 'me');
  if (state.view === 'overdue') params.set('overdue', 'true');
  if (state.teamId) params.set('teamId', state.teamId);
  return params;
}

async function loadTasks() {
  $('#taskList').innerHTML = '<div class="loading-state"><span class="spinner"></span> Loading your workspace…</div>';
  const result = await api(`/tasks?${taskQuery()}`);
  if (result.meta.page > result.meta.totalPages && result.meta.page > 1) {
    state.page = result.meta.totalPages;
    return loadTasks();
  }
  state.tasks = result.data;
  state.meta = result.meta;
  renderTasks();
}

function statusLabel(status) {
  return { open: 'To do', in_progress: 'In progress', completed: 'Completed' }[status] || status;
}

function priorityLabel(priority) {
  return priority[0].toUpperCase() + priority.slice(1);
}

function dueLabel(task) {
  if (!task.dueDate) return { label: 'No due date', overdue: false };
  const dueDay = task.dueDate.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  if (dueDay === today) return { label: 'Due today', overdue: task.isOverdue };
  const date = new Date(`${dueDay}T00:00:00Z`);
  return {
    label: `Due ${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date)}`,
    overdue: task.isOverdue,
  };
}

function createTaskRow(task) {
  const row = document.createElement('article');
  row.className = `task-row${task.status === 'completed' ? ' is-complete' : ''}`;
  row.dataset.taskId = String(task.id);

  const check = document.createElement('button');
  check.className = `task-check${task.status === 'completed' ? ' is-complete' : ''}`;
  check.type = 'button';
  check.dataset.action = 'toggle';
  check.setAttribute('aria-label', task.status === 'completed' ? `Reopen ${task.title}` : `Complete ${task.title}`);
  check.textContent = task.status === 'completed' ? '✓' : '';

  const main = document.createElement('div');
  main.className = 'task-main';
  const titleLine = document.createElement('div');
  titleLine.className = 'task-title-line';
  const title = document.createElement('strong');
  title.className = 'task-title';
  title.textContent = task.title;
  titleLine.append(title);
  const description = document.createElement('p');
  description.className = 'task-description';
  description.textContent = task.description || task.team?.name || 'No description added';
  main.append(titleLine, description);

  const meta = document.createElement('div');
  meta.className = 'task-meta';
  const status = document.createElement('span');
  status.className = `status-pill status-${task.status}`;
  status.textContent = statusLabel(task.status);
  const priority = document.createElement('span');
  priority.className = `priority-pill priority-${task.priority}`;
  priority.textContent = `● ${priorityLabel(task.priority)}`;
  const due = document.createElement('span');
  due.className = `task-due${task.isOverdue ? ' is-overdue' : ''}`;
  due.textContent = dueLabel(task).label;
  const assignee = document.createElement('small');
  assignee.textContent = task.assignee?.name || '';
  due.append(assignee);
  meta.append(status, priority, due);

  const actions = document.createElement('div');
  actions.className = 'task-actions';
  const edit = document.createElement('button');
  edit.className = 'task-action';
  edit.type = 'button';
  edit.dataset.action = 'edit';
  edit.title = 'Edit task';
  edit.setAttribute('aria-label', `Edit ${task.title}`);
  edit.textContent = '✎';
  actions.append(edit);
  const team = state.teams.find((item) => item.id === task.teamId);
  const canDelete =
    task.teamId === null || task.createdBy.id === state.user?.id || ['owner', 'admin'].includes(team?.myRole);
  if (canDelete) {
    const remove = document.createElement('button');
    remove.className = 'task-action delete';
    remove.type = 'button';
    remove.dataset.action = 'delete';
    remove.title = 'Delete task';
    remove.setAttribute('aria-label', `Delete ${task.title}`);
    remove.textContent = '×';
    actions.append(remove);
  }

  row.append(check, main, meta, actions);
  return row;
}

function renderTasks() {
  const list = $('#taskList');
  list.replaceChildren();
  $('#taskTotal').textContent = String(state.meta.total);
  $('#paginationLabel').textContent = state.meta.total === 0
    ? 'No tasks to show'
    : `Showing ${(state.meta.page - 1) * state.meta.limit + 1}–${Math.min(state.meta.page * state.meta.limit, state.meta.total)} of ${state.meta.total}`;
  $('#pageLabel').textContent = `${state.meta.page} / ${state.meta.totalPages}`;
  $('#previousPage').disabled = state.meta.page <= 1;
  $('#nextPage').disabled = state.meta.page >= state.meta.totalPages;

  if (state.tasks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const title = document.createElement('strong');
    title.textContent = state.search ? 'No matches this time' : 'A little room to get started';
    const description = document.createElement('p');
    description.textContent = state.search
      ? 'Try a different search or adjust the filters.'
      : 'Add a task and give your next good idea a place to land.';
    empty.append(title, description);
    if (!state.search && state.status !== 'completed') {
      const add = document.createElement('button');
      add.className = 'button button-primary';
      add.type = 'button';
      add.textContent = 'Create your first task';
      add.addEventListener('click', () => openTaskDialog());
      empty.append(add);
    }
    list.append(empty);
    return;
  }

  for (const task of state.tasks) list.append(createTaskRow(task));
}

async function refreshDashboard() {
  await Promise.all([loadTasks(), loadSummary()]);
}

async function startDashboard() {
  const [user, teams] = await Promise.all([api('/users/me'), api('/teams')]);
  state.user = user;
  state.teams = teams;
  updateIdentity();
  updateDate();
  fillTeamOptions();
  await refreshDashboard();
  authScreen.hidden = true;
  dashboard.hidden = false;
}

function updateView(view) {
  state.view = view;
  state.page = 1;
  document.querySelectorAll('.nav-link').forEach((link) => {
    const active = link.dataset.view === view;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  const label = view === 'mine' ? 'Assigned to me' : view === 'overdue' ? 'Overdue tasks' : 'Your tasks';
  $('#tasksHeading').firstChild.textContent = `${label} `;
  $('#breadcrumbCurrent').textContent = view === 'all' ? 'Overview' : label;
  loadTasks().catch((error) => showToast(error.message, 'error'));
}

function openTaskDialog(task = null) {
  taskForm.reset();
  $('#taskError').textContent = '';
  $('#taskForm').dataset.taskId = task ? String(task.id) : '';
  $('#dialogTitle').textContent = task ? 'Edit task' : 'Create a task';
  $('#saveTask').textContent = task ? 'Save changes' : 'Create task';
  $('#taskTitle').value = task?.title || '';
  $('#taskDescription').value = task?.description || '';
  $('#taskDueDate').value = task?.dueDate?.slice(0, 10) || '';
  $('#taskPriority').value = task?.priority || 'medium';
  $('#taskTeam').value = task?.teamId ? String(task.teamId) : '';
  $('#taskStatus').value = task?.status || 'open';
  $('#taskTeamField').hidden = Boolean(task);
  $('#taskStatusField').hidden = !task;
  taskDialog.showModal();
  $('#taskTitle').focus();
}

async function saveTask(event) {
  event.preventDefault();
  const taskId = taskForm.dataset.taskId;
  const body = {
    title: $('#taskTitle').value.trim(),
    description: $('#taskDescription').value.trim(),
    priority: $('#taskPriority').value,
    dueDate: $('#taskDueDate').value || null,
  };
  const saveButton = $('#saveTask');
  saveButton.disabled = true;
  $('#taskError').textContent = '';

  try {
    if (taskId) {
      body.status = $('#taskStatus').value;
      await api(`/tasks/${taskId}`, { method: 'PATCH', body });
    } else {
      const teamId = $('#taskTeam').value;
      if (teamId) body.teamId = Number(teamId);
      await api('/tasks', { method: 'POST', body });
    }
    taskDialog.close();
    await refreshDashboard();
    showToast(taskId ? 'Task updated.' : 'Task added to your workspace.');
  } catch (error) {
    $('#taskError').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

async function handleTaskAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const row = button.closest('[data-task-id]');
  const task = state.tasks.find((item) => String(item.id) === row?.dataset.taskId);
  if (!task) return;

  try {
    if (button.dataset.action === 'edit') {
      openTaskDialog(task);
      return;
    }
    if (button.dataset.action === 'delete') {
      if (!window.confirm(`Delete "${task.title}"? This cannot be undone.`)) return;
      await api(`/tasks/${task.id}`, { method: 'DELETE' });
      showToast('Task deleted.');
    } else if (task.status === 'completed') {
      await api(`/tasks/${task.id}`, { method: 'PATCH', body: { status: 'open' } });
      showToast('Task moved back to To do.');
    } else {
      await api(`/tasks/${task.id}/complete`, { method: 'POST' });
      showToast('Nice work — task completed.');
    }
    await refreshDashboard();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('#authSubmit');
  const body = {
    email: $('#authEmail').value.trim(),
    password: $('#authPassword').value,
  };
  if (authMode === 'register') body.name = $('#authName').value.trim();
  submit.disabled = true;
  $('#authMessage').textContent = '';
  try {
    const session = await api(`/auth/${authMode}`, { method: 'POST', body });
    state.token = session.token;
    sessionStorage.setItem(TOKEN_KEY, session.token);
    await startDashboard();
  } catch (error) {
    $('#authMessage').textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

$('#authSwitch').addEventListener('click', () => setAuthMode(authMode === 'login' ? 'register' : 'login'));
$('#taskForm').addEventListener('submit', saveTask);
$('#closeDialog').addEventListener('click', () => taskDialog.close());
$('#cancelDialog').addEventListener('click', () => taskDialog.close());
$('#taskList').addEventListener('click', handleTaskAction);

for (const button of document.querySelectorAll('.nav-link')) {
  button.addEventListener('click', () => updateView(button.dataset.view));
}

for (const button of document.querySelectorAll('.task-tab')) {
  button.addEventListener('click', () => {
    state.status = button.dataset.status;
    state.page = 1;
    document.querySelectorAll('.task-tab').forEach((tab) => {
      const active = tab === button;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    loadTasks().catch((error) => showToast(error.message, 'error'));
  });
}

$('#teamFilter').addEventListener('change', (event) => {
  state.teamId = event.target.value;
  state.page = 1;
  loadTasks().catch((error) => showToast(error.message, 'error'));
});

$('#teamLinks').addEventListener('click', (event) => {
  const link = event.target.closest('button[data-team-id]');
  if (!link) return;
  $('#teamFilter').value = link.dataset.teamId;
  state.teamId = link.dataset.teamId;
  state.page = 1;
  updateView('all');
});

$('#searchInput').addEventListener('input', (event) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.search = event.target.value.trim();
    state.page = 1;
    loadTasks().catch((error) => showToast(error.message, 'error'));
  }, 250);
});

$('#previousPage').addEventListener('click', () => {
  state.page = Math.max(1, state.page - 1);
  loadTasks().catch((error) => showToast(error.message, 'error'));
});

$('#nextPage').addEventListener('click', () => {
  state.page = Math.min(state.meta.totalPages, state.page + 1);
  loadTasks().catch((error) => showToast(error.message, 'error'));
});

for (const button of [$('#sidebarAdd'), $('#topAdd'), $('#sectionAdd')]) {
  button.addEventListener('click', () => openTaskDialog());
}

$('#refreshButton').addEventListener('click', () => {
  refreshDashboard().then(() => showToast('Workspace refreshed.')).catch((error) => showToast(error.message, 'error'));
});

$('#logoutButton').addEventListener('click', async () => {
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    state.token = null;
    sessionStorage.removeItem(TOKEN_KEY);
    showAuth();
  }
});

document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !dashboard.hidden) {
    event.preventDefault();
    $('#searchInput').focus();
  }
});

updateDate();
setAuthMode('login');

if (state.token) {
  startDashboard().catch((error) => showAuth(error.message));
}
