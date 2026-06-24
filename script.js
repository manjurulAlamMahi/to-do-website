const STORAGE_KEY = "daily-orbit-state";

const defaultState = {
  tasks: [],
  dailyStatus: {},
  history: [],
  lastResetDate: "",
  missedStreaks: {},
};

const state = loadState();

const elements = {};
let filterMode = "all";
let searchQuery = "";
let editingTaskId = null;
let nextTaskId = getNextTaskId();

init();

function init() {
  cacheElements();
  ensureCurrentDayState();
  bindEvents();
  renderApp();
  window.setInterval(checkForNewDay, 60_000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      checkForNewDay();
    }
  });
}

function cacheElements() {
  elements.taskForm = document.getElementById("taskForm");
  elements.taskInput = document.getElementById("taskInput");
  elements.submitTaskBtn = document.getElementById("submitTaskBtn");
  elements.cancelEditBtn = document.getElementById("cancelEditBtn");
  elements.searchInput = document.getElementById("searchInput");
  elements.taskList = document.getElementById("taskList");
  elements.emptyChecklist = document.getElementById("emptyChecklist");
  elements.yesterdaySummary = document.getElementById("yesterdaySummary");
  elements.historyList = document.getElementById("historyList");
  elements.toastContainer = document.getElementById("toastContainer");
  elements.exportHistoryBtn = document.getElementById("exportHistoryBtn");
  elements.clearHistoryBtn = document.getElementById("clearHistoryBtn");
  elements.totalTasksStat = document.getElementById("totalTasksStat");
  elements.completedStat = document.getElementById("completedStat");
  elements.remainingStat = document.getElementById("remainingStat");
  elements.completionRateStat = document.getElementById("completionRateStat");
  elements.daysTrackedStat = document.getElementById("daysTrackedStat");
  elements.todayTitle = document.getElementById("todayTitle");
  elements.todayProgressChip = document.getElementById("todayProgressChip");
  elements.progressFill = document.getElementById("progressFill");
  elements.progressText = document.getElementById("progressText");
  elements.filterButtons = Array.from(document.querySelectorAll("[data-filter]"));
}

function bindEvents() {
  elements.taskForm.addEventListener("submit", handleTaskSubmit);
  elements.cancelEditBtn.addEventListener("click", cancelEditMode);
  elements.searchInput.addEventListener("input", (event) => {
    searchQuery = event.target.value.trim().toLowerCase();
    renderApp();
  });

  elements.filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      filterMode = button.dataset.filter;
      elements.filterButtons.forEach((item) => item.classList.toggle("active", item === button));
      renderTaskList();
    });
  });

  elements.exportHistoryBtn.addEventListener("click", exportHistoryAsJson);
  elements.clearHistoryBtn.addEventListener("click", clearAllHistory);
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return structuredClone(defaultState);
    }

    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(defaultState),
      ...parsed,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      dailyStatus: parsed.dailyStatus && typeof parsed.dailyStatus === "object" ? parsed.dailyStatus : {},
      history: Array.isArray(parsed.history) ? parsed.history : [],
      missedStreaks: parsed.missedStreaks && typeof parsed.missedStreaks === "object" ? parsed.missedStreaks : {},
    };
  } catch {
    return structuredClone(defaultState);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getNextTaskId() {
  const maxId = state.tasks.reduce((max, task) => Math.max(max, Number(task.id) || 0), 0);
  return maxId + 1;
}

function ensureCurrentDayState() {
  const today = getDateString(new Date());

  if (!state.lastResetDate) {
    state.lastResetDate = today;
    state.dailyStatus[today] = state.dailyStatus[today] || {};
    saveState();
    return;
  }

  if (state.lastResetDate === today) {
    state.dailyStatus[today] = state.dailyStatus[today] || {};
    return;
  }

  if (state.lastResetDate > today) {
    state.lastResetDate = today;
    state.dailyStatus[today] = state.dailyStatus[today] || {};
    saveState();
    return;
  }

  finalizePendingDays(today);
  state.lastResetDate = today;
  state.dailyStatus[today] = state.dailyStatus[today] || {};
  saveState();
}

function finalizePendingDays(today) {
  let dateCursor = state.lastResetDate;
  const yesterday = addDays(today, -1);

  if (dateCursor > yesterday) {
    return;
  }

  finalizeDay(dateCursor, state.dailyStatus[dateCursor] || {});
  dateCursor = addDays(dateCursor, 1);

  while (dateCursor <= yesterday) {
    finalizeDay(dateCursor, {});
    dateCursor = addDays(dateCursor, 1);
  }
}

function finalizeDay(dateString, statusMap) {
  const completedIds = new Set();
  const missedIds = new Set();

  state.tasks.forEach((task) => {
    const taskKey = String(task.id);
    if (statusMap[taskKey]) {
      completedIds.add(taskKey);
      state.missedStreaks[taskKey] = 0;
    } else {
      missedIds.add(taskKey);
      state.missedStreaks[taskKey] = (Number(state.missedStreaks[taskKey]) || 0) + 1;
    }
  });

  const completed = state.tasks.filter((task) => completedIds.has(String(task.id))).map((task) => task.title);
  const missed = state.tasks.filter((task) => missedIds.has(String(task.id))).map((task) => task.title);

  state.history = state.history.filter((entry) => entry.date !== dateString);
  state.history.push({ date: dateString, completed, missed });
  state.history.sort((left, right) => left.date.localeCompare(right.date));
}

function checkForNewDay() {
  const currentDate = getDateString(new Date());
  if (currentDate !== state.lastResetDate) {
    ensureCurrentDayState();
    renderApp();
    showToast("A new day started. Your checklist has been reset.", "good");
  }
}

function handleTaskSubmit(event) {
  event.preventDefault();

  const title = elements.taskInput.value.trim();
  if (!title) {
    showToast("Enter a task name first.", "warn");
    return;
  }

  const duplicateTask = state.tasks.find((task) => task.title.toLowerCase() === title.toLowerCase() && task.id !== editingTaskId);
  if (duplicateTask) {
    showToast("That task already exists.", "warn");
    return;
  }

  if (editingTaskId === null) {
    state.tasks.push({ id: nextTaskId++, title });
    state.dailyStatus[state.lastResetDate] = state.dailyStatus[state.lastResetDate] || {};
    state.dailyStatus[state.lastResetDate][String(nextTaskId - 1)] = false;
    showToast("Task added.", "good");
  } else {
    const task = state.tasks.find((item) => item.id === editingTaskId);
    if (!task) {
      cancelEditMode();
      return;
    }

    task.title = title;
    showToast("Task updated.", "good");
    cancelEditMode();
  }

  elements.taskForm.reset();
  saveState();
  renderApp();
}

function toggleTask(taskId) {
  const today = state.lastResetDate || getDateString(new Date());
  const statusMap = state.dailyStatus[today] || (state.dailyStatus[today] = {});
  statusMap[String(taskId)] = !statusMap[String(taskId)];
  saveState();
  renderApp();
}

function deleteTask(taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) {
    return;
  }

  const confirmed = window.confirm(`Delete "${task.title}" from your checklist?`);
  if (!confirmed) {
    return;
  }

  state.tasks = state.tasks.filter((item) => item.id !== taskId);
  Object.keys(state.dailyStatus).forEach((date) => {
    delete state.dailyStatus[date][String(taskId)];
  });
  delete state.missedStreaks[String(taskId)];

  if (editingTaskId === taskId) {
    cancelEditMode();
  }

  saveState();
  renderApp();
  showToast("Task deleted.", "danger");
}

function startEditMode(taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) {
    return;
  }

  editingTaskId = taskId;
  elements.taskInput.value = task.title;
  elements.submitTaskBtn.textContent = "Update task";
  elements.cancelEditBtn.hidden = false;
  elements.taskInput.focus();
}

function cancelEditMode() {
  editingTaskId = null;
  elements.submitTaskBtn.textContent = "Add task";
  elements.cancelEditBtn.hidden = true;
  elements.taskForm.reset();
}

function renderApp() {
  updateHeader();
  renderStats();
  renderTaskList();
  renderYesterdaySummary();
  renderHistory();
}

function updateHeader() {
  const today = new Date(`${state.lastResetDate || getDateString(new Date())}T00:00:00`);
  elements.todayTitle.textContent = today.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function renderStats() {
  const today = state.lastResetDate || getDateString(new Date());
  const todayStatus = state.dailyStatus[today] || {};
  const completedToday = state.tasks.filter((task) => todayStatus[String(task.id)]).length;
  const totalTasks = state.tasks.length;
  const remainingToday = totalTasks - completedToday;
  const completionRate = totalTasks === 0 ? 0 : Math.round((completedToday / totalTasks) * 100);
  const daysTracked = state.lastResetDate ? state.history.length + 1 : 0;

  elements.totalTasksStat.textContent = String(totalTasks);
  elements.completedStat.textContent = String(completedToday);
  elements.remainingStat.textContent = String(remainingToday < 0 ? 0 : remainingToday);
  elements.completionRateStat.textContent = `${completionRate}%`;
  elements.daysTrackedStat.textContent = String(daysTracked);
  elements.todayProgressChip.textContent = `${completedToday} / ${totalTasks}`;
  elements.progressFill.style.width = `${completionRate}%`;
  elements.progressText.textContent = `${completionRate}%`;
}

function renderTaskList() {
  const today = state.lastResetDate || getDateString(new Date());
  const todayStatus = state.dailyStatus[today] || {};

  const filteredTasks = state.tasks.filter((task) => {
    const titleMatches = task.title.toLowerCase().includes(searchQuery);
    if (!titleMatches) {
      return false;
    }

    const isCompleted = Boolean(todayStatus[String(task.id)]);
    if (filterMode === "completed") {
      return isCompleted;
    }
    if (filterMode === "pending") {
      return !isCompleted;
    }
    return true;
  });

  const isEmpty = state.tasks.length === 0;
  const hasNoResults = filteredTasks.length === 0;

  if (isEmpty) {
    elements.emptyChecklist.classList.remove("hidden");
    elements.taskList.innerHTML = "";
    return;
  }

  elements.emptyChecklist.classList.add("hidden");

  if (hasNoResults) {
    elements.taskList.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-muted); font-size: 14px;">No tasks match your search and filter.</div>';
    return;
  }

  elements.taskList.innerHTML = filteredTasks.map((task) => renderTaskItem(task, Boolean(todayStatus[String(task.id)]))).join("");

  elements.taskList.querySelectorAll("[data-action='toggle']").forEach((button) => {
    button.addEventListener("change", () => toggleTask(Number(button.dataset.id)));
  });

  elements.taskList.querySelectorAll("[data-action='edit']").forEach((button) => {
    button.addEventListener("click", () => startEditMode(Number(button.dataset.id)));
  });

  elements.taskList.querySelectorAll("[data-action='delete']").forEach((button) => {
    button.addEventListener("click", () => deleteTask(Number(button.dataset.id)));
  });
}

function renderTaskItem(task, completed) {
  const streak = Number(state.missedStreaks[String(task.id)]) || 0;
  const streakBadge = streak > 0 ? `<span class="task-badge streak">🔥 ${streak} day${streak === 1 ? "" : "s"}</span>` : "";
  const statusBadge = `<span class="task-badge">${completed ? "✅ Done" : "📌 TODO"}</span>`;

  return `
    <article class="task-item ${completed ? "completed" : ""}">
      <input class="task-checkbox" data-action="toggle" data-id="${task.id}" type="checkbox" ${completed ? "checked" : ""} aria-label="Toggle ${escapeHtml(task.title)}" />
      <div class="task-body">
        <div class="task-title">${escapeHtml(task.title)}</div>
        <div class="task-meta">
          ${statusBadge}
          ${streakBadge}
        </div>
      </div>
      <div class="task-actions">
        <button class="task-action-btn" data-action="edit" data-id="${task.id}" type="button">Edit</button>
        <button class="task-action-btn danger" data-action="delete" data-id="${task.id}" type="button">Delete</button>
      </div>
    </article>
  `;
}

function renderYesterdaySummary() {
  const yesterday = addDays(getDateString(new Date()), -1);
  const entry = state.history.find((item) => item.date === yesterday) || state.history[state.history.length - 1];

  if (!entry) {
    elements.yesterdaySummary.innerHTML = '<div class="empty-summary">No history yet. Complete a day to see yesterday\'s summary.</div>';
    return;
  }

  const completedList = entry.completed.length > 0 
    ? entry.completed.map(t => `<span class="summary-item"><strong>✅</strong> <span>${escapeHtml(t)}</span></span>`).join("") 
    : `<span class="summary-item"><span style="color: var(--text-muted); font-size: 12px;">No completed tasks</span></span>`;

  const missedList = entry.missed.length > 0
    ? entry.missed.map(t => `<span class="summary-item"><strong>📌</strong> <span>${escapeHtml(t)}</span></span>`).join("")
    : `<span class="summary-item"><span style="color: var(--text-muted); font-size: 12px;">No missed tasks</span></span>`;

  elements.yesterdaySummary.innerHTML = `
    <div style="padding-bottom: 12px; border-bottom: 1px solid var(--border); margin-bottom: 12px;">
      <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 4px;">${formatReadableDate(entry.date)}</div>
      <div style="font-size: 13px; font-weight: 600;">Completed: ${entry.completed.length}</div>
    </div>
    <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 8px;">Done</div>
    ${completedList}
    <div style="font-size: 12px; color: var(--text-muted); margin-top: 12px; margin-bottom: 8px;">Missed</div>
    ${missedList}
  `;
}

function renderHistory() {
  if (state.history.length === 0) {
    elements.historyList.innerHTML = '<div class="empty-history">History appears after tracking days.</div>';
    return;
  }

  const recentHistory = [...state.history].sort((left, right) => right.date.localeCompare(left.date)).slice(0, 10);

  elements.historyList.innerHTML = recentHistory.map((entry) => {
    const total = entry.completed.length + entry.missed.length;
    const percentage = total === 0 ? 0 : Math.round((entry.completed.length / total) * 100);

    return `
      <div class="history-item-compact">
        <div style="font-weight: 600; margin-bottom: 4px;">${formatReadableDate(entry.date)}</div>
        <div style="font-size: 12px; color: var(--text-muted);">
          ✅ ${entry.completed.length} · 📌 ${entry.missed.length} · ${percentage}%
        </div>
      </div>
    `;
  }).join("");
}

function exportHistoryAsJson() {
  const payload = JSON.stringify(state.history, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `daily-history-${getDateString(new Date())}.json`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("History exported as JSON.", "good");
}

function clearAllHistory() {
  const confirmed = window.confirm("Clear all history entries and streak data? Your task list and today's checklist will stay.");
  if (!confirmed) {
    return;
  }

  const today = state.lastResetDate || getDateString(new Date());
  state.history = [];
  state.missedStreaks = {};
  state.dailyStatus = { [today]: state.dailyStatus[today] || {} };
  saveState();
  renderApp();
  showToast("History cleared.", "warn");
}

function showToast(message, tone = "good") {
  const toast = document.createElement("div");
  toast.className = `toast ${tone}`;
  toast.textContent = message;
  elements.toastContainer.appendChild(toast);

  window.setTimeout(() => {
    toast.remove();
  }, 2600);
}

function getDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(dateString, amount) {
  const date = new Date(`${dateString}T00:00:00`);
  date.setDate(date.getDate() + amount);
  return getDateString(date);
}

function formatReadableDate(dateString) {
  const date = new Date(`${dateString}T00:00:00`);
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}