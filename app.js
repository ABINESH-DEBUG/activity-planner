/* Activity Planner - Vanilla JS SPA */

// ---------- Utilities ----------
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
const fmtDateKey = (d) => {
  const dt = new Date(d);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};
const fmtTime = (t) => t ? t : "";
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- State & Storage ----------
const STORAGE_KEYS = {
  AUTH: "ap.auth",
  DATA: "ap.activities",
  THEME: "ap.theme",
};
let state = {
  user: null,
  activities: {}, // { dateKey: [{id,title,notes,date,time,reminder,completed}] }
  current: new Date(),
  selectedDate: fmtDateKey(new Date()),
  filters: { q: "", from: "", to: "", showCompleted: true },
  reminderTimers: new Map(), // id -> timeoutId
};

// Load persisted
function loadState() {
  try {
    const auth = JSON.parse(localStorage.getItem(STORAGE_KEYS.AUTH) || "null");
    const data = JSON.parse(localStorage.getItem(STORAGE_KEYS.DATA) || "{}");
    const theme = localStorage.getItem(STORAGE_KEYS.THEME);
    if (theme) document.documentElement.className = theme;
    state.user = auth?.user || null;
    state.activities = data || {};
  } catch (e) {
    console.warn("Load failed", e);
  }
}
function saveState() {
  try {
    localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(state.activities));
  } catch (e) {
    console.warn("Save failed", e);
  }
}
// Auto-save every 20s
setInterval(saveState, 20000);

// ---------- Auth ----------
const loginForm = $("#loginForm");
const authView = $("#authView");
const appView = $("#appView");
const welcomeUser = $("#welcomeUser");
const logoutBtn = $("#logoutBtn");

function updateAuthUI() {
  if (state.user) {
    authView.hidden = true;
    appView.hidden = false;
    welcomeUser.textContent = `Hi, ${state.user}`;
  } else {
    authView.hidden = false;
    appView.hidden = true;
  }
}
loginForm?.addEventListener("submit", (e) => {
  e.preventDefault();
  const username = $("#username").value.trim();
  const password = $("#password").value;
  if (username.length < 3 || password.length < 4) return alert("Enter a valid username and password.");
  state.user = username;
  const remember = $("#rememberMe").checked;
  if (remember) {
    localStorage.setItem(STORAGE_KEYS.AUTH, JSON.stringify({ user: username }));
  }
  updateAuthUI();
  renderAll();
});
logoutBtn?.addEventListener("click", () => {
  localStorage.removeItem(STORAGE_KEYS.AUTH);
  state.user = null;
  updateAuthUI();
});

// ---------- Theme ----------
const themeToggle = $("#themeToggle");
function setTheme(cls) {
  document.documentElement.className = cls;
  localStorage.setItem(STORAGE_KEYS.THEME, cls);
}
themeToggle?.addEventListener("click", () => {
  const current = document.documentElement.className || "theme-light";
  setTheme(current.includes("light") ? "theme-dark" : "theme-light");
});

// ---------- Calendar Rendering ----------
const monthLabel = $("#monthLabel");
const calendarGrid = $("#calendarGrid");
const prevMonthBtn = $("#prevMonth");
const nextMonthBtn = $("#nextMonth");
const todayBtn = $("#todayBtn");
const selectedDateLabel = $("#selectedDateLabel");

function getMonthMatrix(date) {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-based
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const prevDays = first.getDay(); // 0=Sun
  const total = last.getDate();
  const cells = [];

  // previous month days
  for (let i = prevDays - 1; i >= 0; i--) {
    const d = new Date(year, month, -i);
    cells.push({ date: d, currentMonth: false });
  }
  // current month days
  for (let d = 1; d <= total; d++) {
    cells.push({ date: new Date(year, month, d), currentMonth: true });
  }
  // next month filler
  while (cells.length % 7 !== 0) {
    const d = new Date(year, month + 1, cells.length - (prevDays + total) + 1);
    cells.push({ date: d, currentMonth: false });
  }
  return cells;
}

function renderCalendar(animDirection = 0) {
  const now = state.current;
  const label = now.toLocaleString(undefined, { month: "long", year: "numeric" });
  monthLabel.textContent = label;

  // Animate out/in
  if (animDirection !== 0) {
    calendarGrid.classList.add("anim-out");
  }

  const cells = getMonthMatrix(now);
  const todayKey = fmtDateKey(new Date());
  const selKey = state.selectedDate;

  const frag = document.createDocumentFragment();
  cells.forEach(({ date, currentMonth }) => {
    const key = fmtDateKey(date);
    const el = document.createElement("div");
    el.className = "day";
    if (!currentMonth) el.classList.add("muted");
    if (key === todayKey) el.classList.add("today");
    el.dataset.date = key;

    el.addEventListener("click", () => {
      state.selectedDate = key;
      selectedDateLabel.textContent = `Activities — ${new Date(key).toDateString()}`;
      renderActivities();
    });

    // Drag-and-drop target
    el.addEventListener("dragover", (ev) => {
      ev.preventDefault();
      el.classList.add("drop-target");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drop-target"));
    el.addEventListener("drop", (ev) => {
      ev.preventDefault();
      el.classList.remove("drop-target");
      const id = ev.dataTransfer.getData("text/plain");
      moveActivityToDate(id, key);
    });

    // Header
    const head = document.createElement("div");
    head.className = "day-head";
    const num = document.createElement("div");
    num.className = "date-num";
    num.textContent = date.getDate();
    const count = (state.activities[key]?.length || 0);
    const countEl = document.createElement("div");
    countEl.className = "muted small";
    countEl.textContent = count ? `${count}` : "";

    head.appendChild(num);
    head.appendChild(countEl);
    el.appendChild(head);

    // Compact badges
    const compact = document.createElement("div");
    compact.className = "compact-activities";
    const maxBadges = 3;
    const items = (state.activities[key] || []).slice(0, maxBadges);
    items.forEach(a => {
      const b = document.createElement("span");
      b.className = "badge";
      const dt = combineDateTime(a.date, a.time);
      if (!a.completed && dt < new Date()) b.classList.add("overdue");
      else if (dt > new Date()) b.classList.add("future");
      b.textContent = a.title;
      compact.appendChild(b);
    });
    if (count > maxBadges) {
      const more = document.createElement("span");
      more.className = "badge";
      more.textContent = `+${count - maxBadges} more`;
      compact.appendChild(more);
    }
    el.appendChild(compact);

    if (key === selKey) el.style.outline = "2px solid var(--accent)";
    frag.appendChild(el);
  });

  // Replace content after animation
  const commit = () => {
    calendarGrid.innerHTML = "";
    calendarGrid.appendChild(frag);
    calendarGrid.classList.remove("anim-out");
    if (animDirection !== 0) {
      calendarGrid.classList.add("anim-in");
      setTimeout(() => calendarGrid.classList.remove("anim-in"), 460);
    }
    selectedDateLabel.textContent = `Activities — ${new Date(state.selectedDate).toDateString()}`;
  };

  if (animDirection !== 0) {
    setTimeout(commit, 160);
  } else {
    commit();
  }
}

prevMonthBtn?.addEventListener("click", () => {
  state.current = new Date(state.current.getFullYear(), state.current.getMonth() - 1, 1);
  renderCalendar(-1);
});
nextMonthBtn?.addEventListener("click", () => {
  state.current = new Date(state.current.getFullYear(), state.current.getMonth() + 1, 1);
  renderCalendar(1);
});
todayBtn?.addEventListener("click", () => {
  const today = new Date();
  state.current = new Date(today.getFullYear(), today.getMonth(), 1);
  state.selectedDate = fmtDateKey(today);
  renderCalendar(0);
  renderActivities();
});

// ---------- Activities List ----------
const activityList = $("#activityList");
const showCompleted = $("#showCompleted");
const clearDayBtn = $("#clearDay");

function combineDateTime(dateStr, timeStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  let h = 0, min = 0;
  if (timeStr && timeStr.includes(":")) {
    [h, min] = timeStr.split(":").map(Number);
  }
  return new Date(y, m - 1, d, h, min, 0);
}

function renderActivities() {
  const key = state.selectedDate;
  const list = (state.activities[key] || []).slice().sort((a, b) => {
    const ta = combineDateTime(a.date, a.time).getTime();
    const tb = combineDateTime(b.date, b.time).getTime();
    return ta - tb;
  });

  const filtered = filterActivities(list);
  activityList.innerHTML = "";

  const tpl = $("#activityItemTemplate");
  filtered.forEach(a => {
    const li = tpl.content.firstElementChild.cloneNode(true);
    li.dataset.id = a.id;
    if (a.completed) li.classList.add("completed");

    const title = $(".title", li);
    const meta = $(".meta", li);
    title.textContent = a.title;
    const timeTxt = a.time ? a.time : "No time";
    const remTxt = a.reminder === "none" ? "No reminder" :
      a.reminder === "at" ? "Reminder at time" : `Reminder ${a.reminder}m before`;
    meta.textContent = `${timeTxt} • ${remTxt}`;

    // Drag
    li.addEventListener("dragstart", (ev) => {
      li.classList.add("dragging");
      ev.dataTransfer.setData("text/plain", a.id);
    });
    li.addEventListener("dragend", () => li.classList.remove("dragging"));

    // Actions
    $(".check", li).addEventListener("click", () => {
      a.completed = !a.completed;
      if (a.completed) confettiBurst();
      upsertActivity(a);
      renderActivities();
      renderCalendar();
    });
    $(".edit", li).addEventListener("click", () => openModal(a));
    $(".delete", li).addEventListener("click", () => {
      if (confirm("Delete this activity?")) {
        deleteActivity(a.id);
        renderActivities();
        renderCalendar();
      }
    });

    if (!state.filters.showCompleted && a.completed) return;
    activityList.appendChild(li);
  });
}

function filterActivities(list) {
  const { q, from, to, showCompleted } = state.filters;
  return list.filter(a => {
    if (!showCompleted && a.completed) return false;
    if (q && !(a.title.toLowerCase().includes(q) || a.notes?.toLowerCase().includes(q))) return false;
    const dt = new Date(a.date);
    if (from && dt < new Date(from)) return false;
    if (to && dt > new Date(to)) return false;
    return true;
  });
}

clearDayBtn?.addEventListener("click", () => {
  const key = state.selectedDate;
  if (!state.activities[key]?.length) return;
  if (confirm(`Delete all activities for ${key}?`)) {
    (state.activities[key] || []).forEach(a => cancelReminder(a.id));
    state.activities[key] = [];
    saveState();
    renderActivities();
    renderCalendar();
  }
});

showCompleted?.addEventListener("change", () => {
  state.filters.showCompleted = showCompleted.checked;
  renderActivities();
});

// ---------- Modal: Add/Edit ----------
const activityModal = $("#activityModal");
const modalTitle = $("#modalTitle");
const activityForm = $("#activityForm");
const activityId = $("#activityId");
const activityTitle = $("#activityTitle");
const activityDate = $("#activityDate");
const activityTime = $("#activityTime");
const activityNotes = $("#activityNotes");
const activityReminder = $("#activityReminder");
const addActivityBtn = $("#addActivityBtn");
const closeModal = $("#closeModal");
const cancelModal = $("#cancelModal");

addActivityBtn?.addEventListener("click", () => openModal());
closeModal?.addEventListener("click", () => activityModal.close());
cancelModal?.addEventListener("click", () => activityModal.close());

function openModal(activity = null) {
  modalTitle.textContent = activity ? "Edit activity" : "Add activity";
  activityId.value = activity?.id || "";
  activityTitle.value = activity?.title || "";
  activityDate.value = activity?.date || state.selectedDate;
  activityTime.value = activity?.time || "";
  activityNotes.value = activity?.notes || "";
  activityReminder.value = activity?.reminder || "none";
  activityModal.showModal();
}

$("#saveActivity")?.addEventListener("click", (e) => {
  e.preventDefault();
  if (!activityForm.reportValidity()) return;
  const isEdit = !!activityId.value;
  const data = {
    id: isEdit ? activityId.value : uid(),
    title: activityTitle.value.trim(),
    date: activityDate.value,
    time: activityTime.value,
    notes: activityNotes.value.trim(),
    reminder: activityReminder.value,
    completed: isEdit ? getActivityById(activityId.value)?.completed || false : false,
  };
  upsertActivity(data);
  activityModal.close();
  state.selectedDate = data.date; // Focus on date of activity
  renderCalendar();
  renderActivities();
});

// ---------- CRUD ----------
function upsertActivity(a) {
  if (!state.activities[a.date]) state.activities[a.date] = [];
  // Remove any existing with same id across all dates
  for (const key of Object.keys(state.activities)) {
    const idx = state.activities[key].findIndex(x => x.id === a.id);
    if (idx >= 0) {
      state.activities[key].splice(idx, 1);
    }
  }
  state.activities[a.date].push(a);
  scheduleReminder(a);
  saveState();
}
function deleteActivity(id) {
  for (const key of Object.keys(state.activities)) {
    const idx = state.activities[key].findIndex(x => x.id === id);
    if (idx >= 0) {
      cancelReminder(id);
      state.activities[key].splice(idx, 1);
      saveState();
      break;
    }
  }
}
function getActivityById(id) {
  for (const key of Object.keys(state.activities)) {
    const found = state.activities[key].find(x => x.id === id);
    if (found) return found;
  }
  return null;
}
function moveActivityToDate(id, newDate) {
  const act = getActivityById(id);
  if (!act) return;
  deleteActivity(id);
  act.date = newDate;
  upsertActivity(act);
  renderCalendar();
  renderActivities();
}

// ---------- Search / Filters ----------
const searchInput = $("#searchInput");
const fromDate = $("#fromDate");
const toDate = $("#toDate");
const clearFilters = $("#clearFilters");

searchInput?.addEventListener("input", () => { state.filters.q = searchInput.value.trim().toLowerCase(); renderActivities(); });
fromDate?.addEventListener("change", () => { state.filters.from = fromDate.value; renderActivities(); });
toDate?.addEventListener("change", () => { state.filters.to = toDate.value; renderActivities(); });
clearFilters?.addEventListener("click", () => {
  state.filters = { ...state.filters, q: "", from: "", to: "" };
  searchInput.value = ""; fromDate.value = ""; toDate.value = "";
  renderActivities();
});

// ---------- Reminders (Browser Notifications) ----------
async function ensureNotificationPermission() {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission !== "denied") {
    const res = await Notification.requestPermission();
    return res === "granted";
  }
  return false;
}
function scheduleReminder(a) {
  cancelReminder(a.id);
  if (a.reminder === "none") return;

  const target = combineDateTime(a.date, a.time);
  let triggerAt = target.getTime();
  if (a.reminder !== "at") {
    const mins = parseInt(a.reminder, 10) || 0;
    triggerAt -= mins * 60000;
  }
  const delay = triggerAt - Date.now();
  if (delay <= 0) return; // in the past

  const timeoutId = setTimeout(async () => {
    if (await ensureNotificationPermission()) {
      new Notification("Activity Reminder", {
        body: `${a.title} — ${a.time || "No time"} (${a.date})`,
        tag: a.id,
      });
    }
    state.reminderTimers.delete(a.id);
  }, clamp(delay, 0, 2_147_483_000)); // ~24.8 days max setTimeout
  state.reminderTimers.set(a.id, timeoutId);
}
function cancelReminder(id) {
  const t = state.reminderTimers.get(id);
  if (t) clearTimeout(t);
  state.reminderTimers.delete(id);
}
function rescheduleAllReminders() {
  state.reminderTimers.forEach((t) => clearTimeout(t));
  state.reminderTimers.clear();
  Object.values(state.activities).flat().forEach(scheduleReminder);
}
// Fallback minutely sweep for longer delays
setInterval(rescheduleAllReminders, 60_000);

// ---------- Export / Import ----------
const exportJsonBtn = $("#exportJson");
const exportCsvBtn = $("#exportCsv");
const importFile = $("#importFile");

exportJsonBtn?.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state.activities, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "activities.json";
  a.click();
  URL.revokeObjectURL(a.href);
});

exportCsvBtn?.addEventListener("click", () => {
  const rows = [["id","title","date","time","reminder","completed","notes"]];
  Object.values(state.activities).forEach(list => {
    list.forEach(a => rows.push([
      a.id, csvEscape(a.title), a.date, a.time || "", a.reminder, a.completed ? "1" : "0", csvEscape(a.notes || "")
    ]));
  });
  const csv = rows.map(r => r.map(csvCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "activities.csv";
  a.click();
  URL.revokeObjectURL(a.href);
});
function csvEscape(s) { return (s || "").replace(/"/g, '""'); }
function csvCell(s) {
  const needsQuote = /[",\n]/.test(s);
  return needsQuote ? `"${s}"` : s;
}

importFile?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  try {
    let imported = {};
    if (file.name.endsWith(".json")) {
      const data = JSON.parse(text);
      imported = normalizeImported(data);
    } else {
      imported = parseCsv(text);
    }
    // merge
    Object.entries(imported).forEach(([date, arr]) => {
      if (!state.activities[date]) state.activities[date] = [];
      arr.forEach(a => {
        // Avoid duplicate IDs; if exists, create new ID
        if (getActivityById(a.id)) a.id = uid();
        state.activities[date].push(a);
      });
    });
    saveState();
    renderCalendar();
    renderActivities();
    alert("Import complete.");
  } catch (err) {
    alert("Import failed. Check your file.");
  } finally {
    e.target.value = "";
  }
});
function normalizeImported(data) {
  // If array: convert to map by date
  if (Array.isArray(data)) {
    const map = {};
    data.forEach(a => {
      const date = a.date || fmtDateKey(new Date());
      if (!map[date]) map[date] = [];
      map[date].push({
        id: a.id || uid(),
        title: a.title || "Untitled",
        date,
        time: a.time || "",
        notes: a.notes || "",
        reminder: a.reminder || "none",
        completed: !!a.completed,
      });
    });
    return map;
  }
  // If object: assume correct shape
  return data;
}
function parseCsv(csv) {
  const lines = csv.split(/\r?\n/).filter(Boolean);
  const header = lines.shift().split(",").map(h => h.trim().toLowerCase());
  const idx = (name) => header.indexOf(name);
  const map = {};
  lines.forEach(line => {
    const cells = parseCsvLine(line);
    const a = {
      id: cells[idx("id")] || uid(),
      title: cells[idx("title")] || "Untitled",
      date: cells[idx("date")] || fmtDateKey(new Date()),
      time: cells[idx("time")] || "",
      reminder: cells[idx("reminder")] || "none",
      completed: cells[idx("completed")] === "1",
      notes: cells[idx("notes")] || "",
    };
    if (!map[a.date]) map[a.date] = [];
    map[a.date].push(a);
  });
  return map;
}
function parseCsvLine(line) {
  const out = [];
  let cur = "", inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i+1] === '"') { cur += '"'; i++; }
      else if (ch === '"') { inQ = false; }
      else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out;
}

// ---------- Confetti ----------
const confettiCanvas = $("#confettiCanvas");
const ctx = confettiCanvas.getContext("2d");
let confettiParticles = [];
function resizeCanvas() {
  confettiCanvas.width = window.innerWidth;
  confettiCanvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

function confettiBurst() {
  const colors = ["#f87171", "#34d399", "#60a5fa", "#fbbf24", "#a78bfa", "#22d3ee"];
  const count = 160;
  confettiParticles = Array.from({ length: count }).map(() => ({
    x: Math.random() * confettiCanvas.width,
    y: -10,
    vx: (Math.random() - 0.5) * 4,
    vy: Math.random() * 3 + 2,
    size: Math.random() * 6 + 3,
    color: colors[(Math.random() * colors.length) | 0],
    life: Math.random() * 80 + 60,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.2
  }));
}
function drawConfetti() {
  ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
  confettiParticles.forEach(p => {
    p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.rot += p.vr; p.life--;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.size/2, -p.size/2, p.size, p.size);
    ctx.restore();
  });
  confettiParticles = confettiParticles.filter(p => p.life > 0 && p.y < confettiCanvas.height + 20);
  requestAnimationFrame(drawConfetti);
}
requestAnimationFrame(drawConfetti);

// ---------- Init ----------
async function init() {
  loadState();
  updateAuthUI();
  state.selectedDate = fmtDateKey(new Date());
  renderCalendar(0);
  renderActivities();
  rescheduleAllReminders();

  // Hide loader
  await sleep(400);
  $("#loader").classList.add("hidden");
}
document.addEventListener("DOMContentLoaded", init);