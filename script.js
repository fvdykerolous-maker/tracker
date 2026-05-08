/* ═══════════════════════════════════════════════════════════
   HABIT.OS — Smart Habit Tracker — script.js
   Fully modular, LocalStorage-persisted, no external deps
   except Chart.js (loaded via CDN in HTML).
   ═══════════════════════════════════════════════════════════ */

'use strict';

/* ══════════════════════════════════════════════
   STATE — single source of truth
══════════════════════════════════════════════ */
let STATE = {
  habits: [],          // [{id, name, icon, category, order, createdAt}]
  checks: {},          // {"YYYY-MM-DD": {habitId: bool}}
  mood: {},            // {"YYYY-MM-DD": {mood, energy, focus, stress}}
  goals: [],           // [{id, title, desc, type, deadline, done, progress}]
  journal: {},         // {"YYYY-MM-DD": {notes, gratitude, lesson, tomorrow}}
  xp: 0,
  level: 1,
  achievements: {},    // {achievementId: bool}
  settings: {
    name: 'Explorer',
    theme: 'dark',
    accent: 'blue',
    animSpeed: 'normal',
    sound: true
  },
  currentMonth: new Date().getMonth(),
  currentYear: new Date().getFullYear(),
  editingHabitId: null
};

// Default habits
const DEFAULT_HABITS = [
  { name: 'Wake up at 6:00',    icon: '⏰', category: 'health' },
  { name: 'Meditation',         icon: '🧘', category: 'mind' },
  { name: 'Gym',                icon: '💪', category: 'health' },
  { name: 'Read 10 pages',      icon: '📚', category: 'mind' },
  { name: 'Learn a skill',      icon: '💡', category: 'productivity' },
  { name: 'No sugar',           icon: '🚫', category: 'health' },
  { name: 'No alcohol',         icon: '🍃', category: 'health' },
  { name: '1H social media',    icon: '📱', category: 'social' },
  { name: 'Planning',           icon: '📋', category: 'productivity' },
  { name: 'Sleep before 11 PM', icon: '🌙', category: 'health' }
];

// Achievement definitions
const ACHIEVEMENT_DEFS = [
  { id: 'first_check',    icon: '🌱', name: 'First Step',       desc: 'Complete your first habit',            xp: 10,  condition: s => totalChecks(s) >= 1 },
  { id: 'week_streak',    icon: '🔥', name: 'Week Warrior',     desc: '7-day streak on any habit',            xp: 50,  condition: s => getBestStreak(s) >= 7 },
  { id: 'month_streak',   icon: '🏅', name: 'Monthly Master',   desc: '30-day streak on any habit',           xp: 200, condition: s => getBestStreak(s) >= 30 },
  { id: 'ten_habits',     icon: '📋', name: 'Habit Builder',    desc: 'Create 10 habits',                     xp: 30,  condition: s => s.habits.length >= 10 },
  { id: 'consistency_80', icon: '💎', name: 'Diamond Mind',     desc: 'Achieve 80%+ consistency',             xp: 100, condition: s => getConsistencyScore(s) >= 80 },
  { id: 'perfect_day',    icon: '⭐', name: 'Perfect Day',      desc: 'Complete all habits in a single day',  xp: 75,  condition: s => hasPerfectDay(s) },
  { id: 'journal_5',      icon: '📔', name: 'Chronicler',       desc: 'Write 5 journal entries',              xp: 40,  condition: s => Object.keys(s.journal).length >= 5 },
  { id: 'goal_set',       icon: '🎯', name: 'Goal Setter',      desc: 'Set your first goal',                  xp: 20,  condition: s => s.goals.length >= 1 },
  { id: 'goal_done',      icon: '🏆', name: 'Goal Crusher',     desc: 'Complete a goal',                      xp: 80,  condition: s => s.goals.some(g => g.done) },
  { id: 'mood_tracked',   icon: '😊', name: 'Self-Aware',       desc: 'Track mood for 7 days',                xp: 35,  condition: s => Object.keys(s.mood).length >= 7 },
  { id: 'xp_500',         icon: '⚡', name: 'Power User',       desc: 'Earn 500 XP',                          xp: 0,   condition: s => s.xp >= 500 },
  { id: 'xp_1000',        icon: '🚀', name: 'Unstoppable',      desc: 'Earn 1000 XP',                         xp: 50,  condition: s => s.xp >= 1000 },
];

/* ══════════════════════════════════════════════
   STORAGE
══════════════════════════════════════════════ */
const LS_KEY = 'habitOS_v2';
function saveState() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(STATE)); } catch(e) {}
}
function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const loaded = JSON.parse(raw);
      STATE = { ...STATE, ...loaded };
    } else {
      // First run: seed default habits
      DEFAULT_HABITS.forEach((h, i) => {
        STATE.habits.push({ id: uid(), name: h.name, icon: h.icon, category: h.category, order: i, createdAt: todayStr() });
      });
      saveState();
    }
  } catch(e) {}
}

/* ══════════════════════════════════════════════
   UTILS
══════════════════════════════════════════════ */
function uid() { return Math.random().toString(36).slice(2, 10); }
function todayStr() { return formatDate(new Date()); }
function formatDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,'0');
  const dd = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${dd}`;
}
function parseDate(str) { const [y,m,d] = str.split('-').map(Number); return new Date(y,m-1,d); }
function daysInMonth(year, month) { return new Date(year, month+1, 0).getDate(); }
function isFuture(dateStr) { return dateStr > todayStr(); }
function clamp(v,a,b) { return Math.max(a, Math.min(b, v)); }

// XP per level
function xpForLevel(lvl) { return lvl * 100; }
function recalcLevel(xp) {
  let lvl = 1, total = 0;
  while (total + xpForLevel(lvl) <= xp) { total += xpForLevel(lvl); lvl++; }
  return { level: lvl, xpInLevel: xp - total, xpNeeded: xpForLevel(lvl) };
}

/* ══════════════════════════════════════════════
   ANALYTICS HELPERS
══════════════════════════════════════════════ */
function totalChecks(s) {
  let count = 0;
  Object.values(s.checks).forEach(day => { count += Object.values(day).filter(Boolean).length; });
  return count;
}
function getHabitPct(habitId, year, month) {
  const days = daysInMonth(year, month);
  const today = new Date();
  const maxDay = (year === today.getFullYear() && month === today.getMonth()) ? today.getDate() : days;
  let done = 0;
  for (let d = 1; d <= maxDay; d++) {
    const key = `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    if (STATE.checks[key]?.[habitId]) done++;
  }
  return maxDay > 0 ? Math.round((done / maxDay) * 100) : 0;
}
function getCurrentStreak(habitId) {
  let streak = 0;
  const d = new Date();
  while (true) {
    const key = formatDate(d);
    if (STATE.checks[key]?.[habitId]) { streak++; d.setDate(d.getDate()-1); }
    else break;
    if (streak > 365) break;
  }
  return streak;
}
function getBestStreak(s) {
  // Global best streak across all habits
  let best = 0;
  s.habits.forEach(h => {
    let streak = 0, max = 0;
    const allDays = Object.keys(s.checks).sort();
    allDays.forEach(key => {
      if (s.checks[key]?.[h.id]) { streak++; max = Math.max(max, streak); }
      else streak = 0;
    });
    best = Math.max(best, max);
  });
  return best;
}
function getConsistencyScore(s) {
  if (!s.habits.length) return 0;
  const today = new Date();
  const allDays = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today); d.setDate(today.getDate() - i);
    allDays.push(formatDate(d));
  }
  let possible = allDays.length * s.habits.length;
  let done = 0;
  allDays.forEach(key => {
    s.habits.forEach(h => { if (s.checks[key]?.[h.id]) done++; });
  });
  return possible > 0 ? Math.round((done/possible)*100) : 0;
}
function hasPerfectDay(s) {
  return Object.keys(s.checks).some(key => {
    const dayChecks = s.checks[key];
    return s.habits.length > 0 && s.habits.every(h => dayChecks?.[h.id]);
  });
}
function getDayCompletionPct(dateStr) {
  if (!STATE.habits.length) return 0;
  const day = STATE.checks[dateStr] || {};
  const done = STATE.habits.filter(h => day[h.id]).length;
  return Math.round((done / STATE.habits.length) * 100);
}
function getWeakestHabit() {
  if (!STATE.habits.length) return null;
  return STATE.habits.reduce((w, h) => {
    const pct = getHabitPct(h.id, STATE.currentYear, STATE.currentMonth);
    return (!w || pct < getHabitPct(w.id, STATE.currentYear, STATE.currentMonth)) ? h : w;
  }, null);
}
function getStrongestHabit() {
  if (!STATE.habits.length) return null;
  return STATE.habits.reduce((s, h) => {
    const pct = getHabitPct(h.id, STATE.currentYear, STATE.currentMonth);
    return (!s || pct > getHabitPct(s.id, STATE.currentYear, STATE.currentMonth)) ? h : s;
  }, null);
}

/* ══════════════════════════════════════════════
   SOUND ENGINE
══════════════════════════════════════════════ */
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) { try { audioCtx = new AudioCtx(); } catch(e) {} }
  return audioCtx;
}
function playBeep(freq = 523, dur = 0.08, type = 'sine') {
  if (!STATE.settings.sound) return;
  try {
    const ctx = getAudioCtx(); if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = freq; osc.type = type;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.start(); osc.stop(ctx.currentTime + dur);
  } catch(e) {}
}
function playSuccess() { playBeep(659, 0.06); setTimeout(() => playBeep(784, 0.1), 80); }
function playCheck()   { playBeep(523, 0.05); }
function playError()   { playBeep(220, 0.15, 'sawtooth'); }

/* ══════════════════════════════════════════════
   CONFETTI
══════════════════════════════════════════════ */
function launchConfetti() {
  const canvas = document.getElementById('confetti-canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const pieces = Array.from({length: 80}, () => ({
    x: Math.random() * canvas.width,
    y: -10 - Math.random() * 100,
    r: 4 + Math.random() * 6,
    d: 2 + Math.random() * 2,
    color: ['#3b82f6','#22c55e','#f59e0b','#a855f7','#ef4444','#06b6d4'][Math.floor(Math.random()*6)],
    tilt: Math.random() * 10 - 5,
    spin: (Math.random() - 0.5) * 0.1
  }));
  let frame = 0;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach(p => {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.tilt);
      ctx.fillStyle = p.color; ctx.globalAlpha = 0.85;
      ctx.fillRect(-p.r/2, -p.r/2, p.r, p.r * 2);
      ctx.restore();
      p.y += p.d + Math.sin(frame * 0.02) * 1.5;
      p.x += Math.sin(frame * 0.01 + p.tilt) * 1.2;
      p.tilt += p.spin;
      if (p.y > canvas.height) { p.y = -10; p.x = Math.random() * canvas.width; }
    });
    frame++;
    if (frame < 180) requestAnimationFrame(draw);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  draw();
}

/* ══════════════════════════════════════════════
   TOAST
══════════════════════════════════════════════ */
let toastTimer = null;
function showToast(msg, duration = 2500) {
  const toast = document.getElementById('toast');
  document.getElementById('toast-msg').textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), duration);
}

/* ══════════════════════════════════════════════
   XP + GAMIFICATION
══════════════════════════════════════════════ */
function addXP(amount) {
  const before = STATE.xp;
  STATE.xp += amount;
  const lvBefore = recalcLevel(before).level;
  const lvAfter  = recalcLevel(STATE.xp).level;
  if (lvAfter > lvBefore) {
    STATE.level = lvAfter;
    showToast(`🎉 Level Up! You're now Level ${lvAfter}!`, 3500);
    launchConfetti();
    playSuccess();
  }
  updateXPDisplay();
  checkAchievements();
}
function updateXPDisplay() {
  const { level, xpInLevel, xpNeeded } = recalcLevel(STATE.xp);
  STATE.level = level;
  const pct = Math.min((xpInLevel / xpNeeded) * 100, 100);
  document.getElementById('xp-fill').style.width = pct + '%';
  document.getElementById('xp-display').textContent = STATE.xp;
  document.getElementById('avatar-level-badge').textContent = level;
  document.getElementById('sc-xp-val').textContent = STATE.xp;
  document.getElementById('sc-level-val').textContent = level;
  document.getElementById('ach-xp').textContent = STATE.xp;
  document.getElementById('ach-level').textContent = level;
  document.getElementById('xp-fill-big').style.width = pct + '%';
  document.getElementById('ach-curr-level').textContent = level;
  document.getElementById('ach-next-level').textContent = level + 1;
  document.getElementById('ach-xp-remaining').textContent = `${xpNeeded - xpInLevel} XP to next level`;
}

/* ══════════════════════════════════════════════
   ACHIEVEMENTS
══════════════════════════════════════════════ */
function checkAchievements() {
  let earned = false;
  ACHIEVEMENT_DEFS.forEach(def => {
    if (!STATE.achievements[def.id] && def.condition(STATE)) {
      STATE.achievements[def.id] = true;
      if (def.xp > 0) STATE.xp += def.xp;
      showToast(`🏅 Achievement: "${def.name}" +${def.xp}XP`, 3000);
      playSuccess();
      earned = true;
    }
  });
  if (earned) { renderAchievements(); updateXPDisplay(); }
}
function renderAchievements() {
  const grid = document.getElementById('achievements-grid');
  grid.innerHTML = '';
  ACHIEVEMENT_DEFS.forEach(def => {
    const unlocked = STATE.achievements[def.id] || false;
    const div = document.createElement('div');
    div.className = 'achievement-card' + (unlocked ? '' : ' locked');
    div.innerHTML = `
      <div class="ach-icon">${def.icon}</div>
      <div class="ach-name">${def.name}</div>
      <div class="ach-desc">${def.desc}</div>
      <div class="ach-xp-reward">${unlocked ? '✓ Unlocked' : `+${def.xp} XP`}</div>
    `;
    grid.appendChild(div);
  });
}

/* ══════════════════════════════════════════════
   INSIGHTS ENGINE
══════════════════════════════════════════════ */
function generateInsights() {
  const insights = [];
  const today = new Date();

  if (!STATE.habits.length) {
    insights.push({ icon: '💡', text: 'Add habits to get started on your journey!' });
    return insights;
  }

  // Productivity change week over week
  const thisWeekPct = getWeekPct(0);
  const lastWeekPct = getWeekPct(1);
  const weekChange = thisWeekPct - lastWeekPct;
  if (Math.abs(weekChange) > 3) {
    insights.push({
      icon: weekChange > 0 ? '📈' : '📉',
      text: `You are ${Math.abs(Math.round(weekChange))}% ${weekChange > 0 ? 'more' : 'less'} productive this week vs last week.`
    });
  }

  // Best streak
  const streak = getBestStreak(STATE);
  if (streak >= 3) insights.push({ icon: '🔥', text: `Your best streak is ${streak} days. Keep it going!` });

  // Weakest habit
  const weak = getWeakestHabit();
  if (weak) {
    const pct = getHabitPct(weak.id, today.getFullYear(), today.getMonth());
    if (pct < 50) insights.push({ icon: '⚠️', text: `"${weak.name}" needs attention — only ${pct}% this month.` });
  }

  // Strongest habit
  const strong = getStrongestHabit();
  if (strong) {
    const pct = getHabitPct(strong.id, today.getFullYear(), today.getMonth());
    if (pct >= 70) insights.push({ icon: '⭐', text: `"${strong.name}" is your strongest habit at ${pct}% this month!` });
  }

  // Mood correlation
  const moodDays = Object.keys(STATE.mood).length;
  if (moodDays >= 3) {
    const avgMood = Object.values(STATE.mood).reduce((s, v) => s + v.mood, 0) / moodDays;
    insights.push({ icon: '😊', text: `Your average mood score is ${avgMood.toFixed(1)}/10 over ${moodDays} days.` });
  }

  // Consistency
  const consistency = getConsistencyScore(STATE);
  if (consistency > 0) {
    insights.push({ icon: '💎', text: `Your 30-day consistency score is ${consistency}%.` });
  }

  if (insights.length === 0) {
    insights.push({ icon: '🚀', text: 'Keep tracking! Insights will appear as you build your habit history.' });
  }
  return insights;
}
function getWeekPct(weeksAgo) {
  if (!STATE.habits.length) return 0;
  const today = new Date();
  let done = 0, possible = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() - (weeksAgo * 7) - i);
    if (d > today) continue;
    const key = formatDate(d);
    possible += STATE.habits.length;
    STATE.habits.forEach(h => { if (STATE.checks[key]?.[h.id]) done++; });
  }
  return possible > 0 ? (done/possible)*100 : 0;
}
function renderInsights() {
  const list = document.getElementById('insights-list');
  const insights = generateInsights();
  list.innerHTML = insights.map(ins => `
    <div class="insight-item">
      <div class="insight-icon">${ins.icon}</div>
      <div class="insight-text">${ins.text}</div>
    </div>
  `).join('');
}

/* ══════════════════════════════════════════════
   HEATMAP
══════════════════════════════════════════════ */
function renderHeatmap() {
  const grid = document.getElementById('heatmap-grid');
  grid.innerHTML = '';
  const year = new Date().getFullYear();
  document.getElementById('heatmap-year-badge').textContent = year;

  const start = new Date(year, 0, 1);
  const end = new Date(year, 11, 31);
  // Fill empty cells to start on correct weekday
  const startDow = start.getDay();
  for (let i = 0; i < startDow; i++) {
    const empty = document.createElement('div');
    empty.className = 'heat-cell h0'; empty.style.opacity = '0';
    grid.appendChild(empty);
  }
  let d = new Date(start);
  while (d <= end) {
    const key = formatDate(d);
    const pct = getDayCompletionPct(key);
    let cls = 'h0';
    if (pct > 0 && pct < 25)  cls = 'h1';
    else if (pct >= 25 && pct < 50) cls = 'h2';
    else if (pct >= 50 && pct < 80) cls = 'h3';
    else if (pct >= 80) cls = 'h4';
    const cell = document.createElement('div');
    cell.className = `heat-cell ${cls}`;
    cell.title = `${key}: ${pct}%`;
    grid.appendChild(cell);
    d.setDate(d.getDate() + 1);
  }
}

/* ══════════════════════════════════════════════
   HABITS GRID RENDER
══════════════════════════════════════════════ */
function renderHabitsGrid() {
  const wrap = document.getElementById('habits-grid-wrap');
  const year = STATE.currentYear, month = STATE.currentMonth;
  const days = daysInMonth(year, month);
  const today = todayStr();
  const monthName = new Date(year, month, 1).toLocaleString('default', { month: 'long' });
  document.getElementById('month-label').textContent = `${monthName} ${year}`;

  if (!STATE.habits.length) {
    wrap.innerHTML = '<div class="empty-state" style="padding:40px">No habits yet. Click "Add Habit" to start!</div>';
    return;
  }

  // Build table
  let html = '<table class="habit-table"><thead><tr>';
  html += '<th style="min-width:170px;text-align:left;padding-left:14px">Habit</th>';
  for (let d = 1; d <= days; d++) {
    const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    const isToday = dateStr === today;
    const dow = ['Su','Mo','Tu','We','Th','Fr','Sa'][new Date(year,month,d).getDay()];
    html += `<th class="${isToday?'today-col':''}">${dow}<br>${d}</th>`;
  }
  html += '<th style="min-width:100px">Stats</th></tr></thead><tbody>';

  STATE.habits.slice().sort((a,b) => a.order - b.order).forEach(h => {
    html += `<tr class="habit-row">`;
    html += `<td class="habit-name-cell">
      <div class="habit-name-cell-inner">
        <span class="habit-emoji">${h.icon}</span>
        <span class="habit-label">${h.name}</span>
        <div class="habit-actions">
          <button class="habit-action-btn" onclick="openEditHabit('${h.id}')" title="Edit">✏️</button>
          <button class="habit-action-btn" onclick="deleteHabit('${h.id}')" title="Delete">🗑️</button>
        </div>
      </div>
    </td>`;
    for (let d = 1; d <= days; d++) {
      const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      const checked = STATE.checks[dateStr]?.[h.id] || false;
      const future  = isFuture(dateStr);
      const isToday = dateStr === today;
      const cls = [checked ? 'checked' : '', future ? 'future' : ''].filter(Boolean).join(' ');
      html += `<td class="habit-check-cell${isToday ? ' today-col' : ''}">
        <div class="habit-check ${cls}" 
          onclick="toggleHabit('${h.id}','${dateStr}',this)"
          data-habit="${h.id}" data-date="${dateStr}"
        >${checked ? '✓' : ''}</div>
      </td>`;
    }
    // Stats
    const streak = getCurrentStreak(h.id);
    const pct    = getHabitPct(h.id, year, month);
    html += `<td class="habit-stats-cell">
      <span class="streak-badge">🔥 ${streak}</span>
      <span class="pct-badge">${pct}%</span>
    </td>`;
    html += '</tr>';
  });

  html += '</tbody></table>';
  wrap.innerHTML = html;
}

/* ══════════════════════════════════════════════
   TOGGLE HABIT CHECK
══════════════════════════════════════════════ */
function toggleHabit(habitId, dateStr, el) {
  if (!STATE.checks[dateStr]) STATE.checks[dateStr] = {};
  const wasDone = STATE.checks[dateStr][habitId] || false;
  STATE.checks[dateStr][habitId] = !wasDone;

  // XP
  if (!wasDone) {
    addXP(5);
    playCheck();
    el.classList.add('checked');
    el.textContent = '✓';
  } else {
    el.classList.remove('checked');
    el.textContent = '';
  }

  saveState();
  updateDashboardStats();
  updateTodayHabits();
  renderHeatmap();
  renderInsights();
  checkAchievements();
  refreshCharts();
}

/* ══════════════════════════════════════════════
   ADD / EDIT / DELETE HABIT
══════════════════════════════════════════════ */
function openAddHabit() {
  STATE.editingHabitId = null;
  document.getElementById('habit-modal-title').textContent = 'Add Habit';
  document.getElementById('habit-name-input').value = '';
  document.getElementById('habit-icon-input').value = '';
  document.getElementById('habit-category-input').value = 'health';
  document.getElementById('habit-modal-overlay').classList.remove('hidden');
  document.getElementById('habit-name-input').focus();
}
function openEditHabit(id) {
  const h = STATE.habits.find(x => x.id === id);
  if (!h) return;
  STATE.editingHabitId = id;
  document.getElementById('habit-modal-title').textContent = 'Edit Habit';
  document.getElementById('habit-name-input').value = h.name;
  document.getElementById('habit-icon-input').value = h.icon;
  document.getElementById('habit-category-input').value = h.category;
  document.getElementById('habit-modal-overlay').classList.remove('hidden');
  document.getElementById('habit-name-input').focus();
}
function saveHabit() {
  const name = document.getElementById('habit-name-input').value.trim();
  const icon = document.getElementById('habit-icon-input').value.trim() || '✅';
  const category = document.getElementById('habit-category-input').value;
  if (!name) { showToast('Please enter a habit name'); playError(); return; }

  if (STATE.editingHabitId) {
    const h = STATE.habits.find(x => x.id === STATE.editingHabitId);
    if (h) { h.name = name; h.icon = icon; h.category = category; }
    showToast('Habit updated!');
  } else {
    STATE.habits.push({ id: uid(), name, icon, category, order: STATE.habits.length, createdAt: todayStr() });
    addXP(10);
    showToast('Habit added! +10 XP');
    playSuccess();
  }
  closeHabitModal();
  saveState();
  renderHabitsGrid();
  updateTodayHabits();
  checkAchievements();
}
function deleteHabit(id) {
  if (!confirm('Delete this habit and all its data?')) return;
  STATE.habits = STATE.habits.filter(h => h.id !== id);
  Object.values(STATE.checks).forEach(day => { delete day[id]; });
  saveState();
  renderHabitsGrid();
  updateTodayHabits();
  updateDashboardStats();
  showToast('Habit deleted');
}
function closeHabitModal() {
  document.getElementById('habit-modal-overlay').classList.add('hidden');
  STATE.editingHabitId = null;
}

/* ══════════════════════════════════════════════
   TODAY HABITS (dashboard quick view)
══════════════════════════════════════════════ */
function updateTodayHabits() {
  const list = document.getElementById('today-habits-list');
  const today = todayStr();
  const day = STATE.checks[today] || {};
  const total = STATE.habits.length;
  const done  = STATE.habits.filter(h => day[h.id]).length;
  document.getElementById('today-progress-text').textContent = `${done} / ${total}`;
  const pct = total > 0 ? (done/total)*100 : 0;
  document.getElementById('today-progress-fill').style.width = pct + '%';

  if (!total) {
    list.innerHTML = '<div class="empty-state">No habits yet. Add some in the Habits tab!</div>';
    return;
  }
  list.innerHTML = STATE.habits.map(h => {
    const isDone = day[h.id] || false;
    return `<div class="today-habit-item${isDone ? ' done' : ''}" onclick="quickToggle('${h.id}')">
      <div class="today-habit-check">${isDone ? '✓' : ''}</div>
      <span class="today-habit-emoji">${h.icon}</span>
      <span class="today-habit-name">${h.name}</span>
    </div>`;
  }).join('');
}
function quickToggle(habitId) {
  const today = todayStr();
  if (!STATE.checks[today]) STATE.checks[today] = {};
  const wasDone = STATE.checks[today][habitId] || false;
  STATE.checks[today][habitId] = !wasDone;
  if (!wasDone) { addXP(5); playCheck(); }
  saveState();
  updateTodayHabits();
  updateDashboardStats();
  renderHeatmap();
  renderInsights();
  checkAchievements();
  refreshCharts();
}

/* ══════════════════════════════════════════════
   DASHBOARD STATS
══════════════════════════════════════════════ */
function updateDashboardStats() {
  const today = todayStr();
  const day = STATE.checks[today] || {};
  const total = STATE.habits.length;
  const done  = STATE.habits.filter(h => day[h.id]).length;
  const streak = getBestStreak(STATE);
  const consistency = getConsistencyScore(STATE);
  const pct = total > 0 ? Math.round((done/total)*100) : 0;

  document.getElementById('sc-streak-val').textContent = streak;
  document.getElementById('sc-completed-val').textContent = done;
  document.getElementById('sc-completed-trend').textContent = pct + '%';
  document.getElementById('sc-consistency-val').textContent = consistency + '%';

  // Donut chart center
  const yearTotal = totalChecks(STATE);
  const yearPossible = STATE.habits.length * 365;
  const overallPct = yearPossible > 0 ? Math.round((yearTotal/yearPossible)*100) : 0;
  document.getElementById('donut-pct').textContent = pct + '%';
  document.getElementById('leg-completed').textContent = done;
  document.getElementById('leg-remaining').textContent = total - done;

  // Analytics metrics
  document.getElementById('m-productivity').textContent = Math.round(getWeekPct(0)) + '%';
  document.getElementById('m-consistency').textContent = consistency + '%';
  document.getElementById('m-best-streak').textContent = streak + ' days';
  const weak = getWeakestHabit();
  const strong = getStrongestHabit();
  document.getElementById('m-weakest').textContent = weak ? `${weak.icon} ${weak.name}` : '—';
  document.getElementById('m-strongest').textContent = strong ? `${strong.icon} ${strong.name}` : '—';
  document.getElementById('m-total').textContent = yearTotal;
  const daysTracked = Object.keys(STATE.checks).filter(k => Object.values(STATE.checks[k]).some(Boolean)).length;
  document.getElementById('m-days').textContent = daysTracked;
}

/* ══════════════════════════════════════════════
   CHART.JS CHARTS
══════════════════════════════════════════════ */
let charts = {};
function getAccentColor() {
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#3b82f6';
}
function chartDefaults() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  return {
    color: isDark ? '#94a3b8' : '#475569',
    gridColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)',
  };
}
function initCharts() {
  Chart.defaults.font.family = "'DM Sans', sans-serif";
  Chart.defaults.animation.duration = 600;
  createDailyChart();
  createDonutChart();
  createWeeklyChart();
  createMonthlyChart();
  createHabitBarChart();
  createMoodChart();
}
function destroyChart(id) { if (charts[id]) { charts[id].destroy(); delete charts[id]; } }

/* Daily Progress Bar Chart */
function createDailyChart() {
  destroyChart('daily');
  const ctx = document.getElementById('dailyChart').getContext('2d');
  const today = new Date();
  const { color, gridColor } = chartDefaults();
  const accent = getAccentColor();
  const labels = [], data = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today); d.setDate(today.getDate()-i);
    const key = formatDate(d);
    labels.push(d.getDate().toString());
    data.push(getDayCompletionPct(key));
  }
  charts['daily'] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: data.map(v => v >= 80 ? accent : v >= 50 ? accent + 'AA' : accent + '44'),
        borderRadius: 6, borderSkipped: false
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { color: gridColor }, ticks: { color, font: { size: 10, family: "'JetBrains Mono'" }, maxTicksLimit: 10 } },
        y: { grid: { color: gridColor }, ticks: { color, callback: v => v + '%' }, min: 0, max: 100 }
      }
    }
  });
}

/* Donut Chart */
function createDonutChart() {
  destroyChart('donut');
  const ctx = document.getElementById('donutChart').getContext('2d');
  const accent = getAccentColor();
  const today = todayStr();
  const day = STATE.checks[today] || {};
  const total = STATE.habits.length || 1;
  const done = STATE.habits.filter(h => day[h.id]).length;
  charts['donut'] = new Chart(ctx, {
    type: 'doughnut',
    data: {
      datasets: [{
        data: [done, Math.max(0, total - done)],
        backgroundColor: [accent, 'rgba(255,255,255,0.07)'],
        borderWidth: 0, hoverOffset: 4
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: true,
      cutout: '72%',
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      animation: { animateRotate: true, duration: 800 }
    }
  });
}

/* Weekly Bar Chart */
function createWeeklyChart() {
  destroyChart('weekly');
  const ctx = document.getElementById('weeklyChart').getContext('2d');
  const { color, gridColor } = chartDefaults();
  const accent = getAccentColor();
  const labels = [], data = [];
  for (let w = 7; w >= 0; w--) {
    labels.push(`Week -${w}`);
    let done = 0, possible = 0;
    for (let d = 0; d < 7; d++) {
      const dt = new Date(); dt.setDate(dt.getDate() - w*7 - d);
      if (dt > new Date()) continue;
      const key = formatDate(dt);
      possible += STATE.habits.length;
      STATE.habits.forEach(h => { if (STATE.checks[key]?.[h.id]) done++; });
    }
    data.push(possible > 0 ? Math.round((done/possible)*100) : 0);
  }
  charts['weekly'] = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets: [{ data, backgroundColor: accent + 'CC', borderRadius: 8, borderSkipped: false }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color, font: { size: 11 } } },
        y: { grid: { color: gridColor }, ticks: { color, callback: v => v + '%' }, min: 0, max: 100 }
      }
    }
  });
}

/* Monthly Line Chart */
function createMonthlyChart() {
  destroyChart('monthly');
  const ctx = document.getElementById('monthlyChart').getContext('2d');
  const { color, gridColor } = chartDefaults();
  const accent = getAccentColor();
  const labels = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const year = new Date().getFullYear();
  const data = labels.map((_, mi) => {
    const days = daysInMonth(year, mi);
    let done = 0, possible = 0;
    for (let d = 1; d <= days; d++) {
      const key = `${year}-${String(mi+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      if (key > todayStr()) continue;
      possible += STATE.habits.length;
      STATE.habits.forEach(h => { if (STATE.checks[key]?.[h.id]) done++; });
    }
    return possible > 0 ? Math.round((done/possible)*100) : null;
  });
  charts['monthly'] = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        data, borderColor: accent, pointBackgroundColor: accent,
        fill: true, tension: 0.4,
        backgroundColor: ctx => {
          const g = ctx.chart.ctx.createLinearGradient(0, 0, 0, 200);
          g.addColorStop(0, accent + '44'); g.addColorStop(1, accent + '00');
          return g;
        },
        pointRadius: 5, pointHoverRadius: 8
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      spanGaps: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { color: gridColor }, ticks: { color, font: { size: 11 } } },
        y: { grid: { color: gridColor }, ticks: { color, callback: v => v + '%' }, min: 0, max: 100 }
      }
    }
  });
}

/* Per-Habit Horizontal Bar Chart */
function createHabitBarChart() {
  destroyChart('habitBar');
  const ctx = document.getElementById('habitBarChart').getContext('2d');
  const { color, gridColor } = chartDefaults();
  const accent = getAccentColor();
  if (!STATE.habits.length) return;
  const today = new Date();
  const labels = STATE.habits.map(h => `${h.icon} ${h.name}`);
  const data   = STATE.habits.map(h => getHabitPct(h.id, today.getFullYear(), today.getMonth()));
  charts['habitBar'] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data, backgroundColor: data.map(v => v >= 70 ? accent : v >= 40 ? accent + 'AA' : accent + '55'),
        borderRadius: 8, borderSkipped: false
      }]
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { color: gridColor }, ticks: { color, callback: v => v + '%' }, min: 0, max: 100 },
        y: { grid: { display: false }, ticks: { color, font: { size: 11 } } }
      }
    }
  });
  // Top habits list
  renderTopHabits(data, labels);
}

function renderTopHabits(data, labels) {
  const sorted = data.map((v, i) => ({ v, l: labels[i] })).sort((a,b) => b.v - a.v).slice(0,10);
  const list = document.getElementById('top-habits-list');
  list.innerHTML = sorted.map((item, i) => `
    <div class="top-habit-row">
      <span class="top-habit-rank">${i+1}</span>
      <span style="font-size:0.8rem;flex:0 0 120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${item.l}</span>
      <div class="top-habit-bar-wrap"><div class="top-habit-bar-fill" style="width:${item.v}%"></div></div>
      <span class="top-habit-pct">${item.v}%</span>
    </div>
  `).join('');
}

/* Mood Line Chart */
function createMoodChart() {
  destroyChart('mood');
  const ctx = document.getElementById('moodChart').getContext('2d');
  const { color, gridColor } = chartDefaults();
  const accent = getAccentColor();
  const today = new Date();
  const labels = [], moodData = [], energyData = [], focusData = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today); d.setDate(today.getDate()-i);
    const key = formatDate(d);
    labels.push(d.toLocaleDateString('default', { month:'short', day:'numeric' }));
    const m = STATE.mood[key];
    moodData.push(m?.mood ?? null);
    energyData.push(m?.energy ?? null);
    focusData.push(m?.focus ?? null);
  }
  charts['mood'] = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'Mood', data: moodData, borderColor: accent, pointBackgroundColor: accent, tension: 0.4, spanGaps: true, pointRadius: 4 },
        { label: 'Energy', data: energyData, borderColor: '#f59e0b', pointBackgroundColor: '#f59e0b', tension: 0.4, spanGaps: true, pointRadius: 4 },
        { label: 'Focus', data: focusData, borderColor: '#22c55e', pointBackgroundColor: '#22c55e', tension: 0.4, spanGaps: true, pointRadius: 4 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color, font: { size: 11 } } } },
      scales: {
        x: { grid: { color: gridColor }, ticks: { color, font: { size: 10 }, maxTicksLimit: 7 } },
        y: { grid: { color: gridColor }, ticks: { color }, min: 1, max: 10 }
      }
    }
  });
}

function refreshCharts() {
  createDailyChart();
  createDonutChart();
  createWeeklyChart();
  createMonthlyChart();
  createHabitBarChart();
  createMoodChart();
}

/* ══════════════════════════════════════════════
   MOOD TRACKING
══════════════════════════════════════════════ */
function initMoodSliders() {
  ['mood', 'energy', 'focus', 'stress'].forEach(type => {
    const slider = document.getElementById(`${type}-slider`);
    const valEl  = document.getElementById(`${type}-val`);
    // Load today's saved value
    const today = todayStr();
    if (STATE.mood[today]) slider.value = STATE.mood[today][type] || 5;
    valEl.textContent = slider.value;
    slider.addEventListener('input', () => { valEl.textContent = slider.value; });
  });
}
function saveMood() {
  const today = todayStr();
  STATE.mood[today] = {
    mood:   +document.getElementById('mood-slider').value,
    energy: +document.getElementById('energy-slider').value,
    focus:  +document.getElementById('focus-slider').value,
    stress: +document.getElementById('stress-slider').value,
    date: today
  };
  saveState();
  addXP(5);
  showToast('Mood saved! +5 XP');
  playSuccess();
  renderMoodHistory();
  createMoodChart();
  checkAchievements();
}
function renderMoodHistory() {
  const list = document.getElementById('mood-history-list');
  const entries = Object.entries(STATE.mood).sort(([a],[b]) => b.localeCompare(a)).slice(0,20);
  if (!entries.length) { list.innerHTML = '<div class="empty-state">No mood data yet. Start tracking!</div>'; return; }
  list.innerHTML = entries.map(([date, m]) => `
    <div class="mood-history-item">
      <div class="mood-history-date">${date}</div>
      <div class="mood-scores">
        <span class="mood-score-pill">😊 ${m.mood}</span>
        <span class="mood-score-pill">⚡ ${m.energy}</span>
        <span class="mood-score-pill">🎯 ${m.focus}</span>
        <span class="mood-score-pill">😤 ${m.stress}</span>
      </div>
    </div>
  `).join('');
}

/* ══════════════════════════════════════════════
   GOALS
══════════════════════════════════════════════ */
function addGoal() {
  const title    = document.getElementById('goal-title').value.trim();
  const desc     = document.getElementById('goal-desc').value.trim();
  const type     = document.getElementById('goal-type').value;
  const deadline = document.getElementById('goal-deadline').value;
  if (!title) { showToast('Please enter a goal title'); playError(); return; }
  STATE.goals.push({ id: uid(), title, desc, type, deadline, done: false, progress: 0, createdAt: todayStr() });
  document.getElementById('goal-title').value = '';
  document.getElementById('goal-desc').value = '';
  saveState();
  addXP(15);
  showToast('Goal added! +15 XP');
  playSuccess();
  renderGoals();
  checkAchievements();
}
function renderGoals() {
  const list = document.getElementById('goals-list');
  if (!STATE.goals.length) { list.innerHTML = '<div class="empty-state">No goals yet. Set your first goal!</div>'; return; }
  list.innerHTML = STATE.goals.map(g => {
    const daysLeft = g.deadline ? Math.ceil((new Date(g.deadline) - new Date()) / 86400000) : null;
    return `<div class="goal-item${g.done ? ' done' : ''}">
      <div class="goal-header">
        <span class="goal-title-text">${g.done ? '✅ ' : ''}${g.title}</span>
        <span class="goal-type-badge">${g.type}</span>
        <button class="goal-delete-btn" onclick="deleteGoal('${g.id}')">✕</button>
      </div>
      ${g.desc ? `<div class="goal-desc-text">${g.desc}</div>` : ''}
      <div class="goal-progress-bar"><div class="goal-progress-fill" style="width:${g.done?100:g.progress}%"></div></div>
      <div class="goal-footer">
        <span>${daysLeft !== null ? (daysLeft > 0 ? `${daysLeft} days left` : 'Overdue') : 'No deadline'}</span>
        ${!g.done ? `<button class="goal-complete-btn" onclick="completeGoal('${g.id}')">Mark Done</button>` : '<span style="color:var(--accent)">Completed!</span>'}
      </div>
    </div>`;
  }).join('');
}
function completeGoal(id) {
  const g = STATE.goals.find(x => x.id === id);
  if (!g) return;
  g.done = true; g.progress = 100;
  saveState(); addXP(50);
  showToast('Goal completed! 🎉 +50 XP');
  launchConfetti(); playSuccess();
  renderGoals(); checkAchievements();
}
function deleteGoal(id) {
  STATE.goals = STATE.goals.filter(g => g.id !== id);
  saveState(); renderGoals(); showToast('Goal removed');
}

/* ══════════════════════════════════════════════
   JOURNAL
══════════════════════════════════════════════ */
function initJournal() {
  const today = todayStr();
  document.getElementById('journal-date-badge').textContent = today;
  const entry = STATE.journal[today] || {};
  document.getElementById('journal-notes').value     = entry.notes || '';
  document.getElementById('journal-gratitude').value = entry.gratitude || '';
  document.getElementById('journal-lesson').value    = entry.lesson || '';
  document.getElementById('journal-tomorrow').value  = entry.tomorrow || '';
}
function saveJournal() {
  const today = todayStr();
  const isNew = !STATE.journal[today];
  STATE.journal[today] = {
    notes:     document.getElementById('journal-notes').value,
    gratitude: document.getElementById('journal-gratitude').value,
    lesson:    document.getElementById('journal-lesson').value,
    tomorrow:  document.getElementById('journal-tomorrow').value,
    savedAt: new Date().toISOString()
  };
  saveState();
  if (isNew) addXP(10);
  showToast(`Journal saved!${isNew ? ' +10 XP' : ''}`);
  playSuccess();
  renderJournalEntries();
  checkAchievements();
}
function renderJournalEntries() {
  const list = document.getElementById('journal-entries-list');
  const entries = Object.entries(STATE.journal).sort(([a],[b]) => b.localeCompare(a)).slice(0,30);
  if (!entries.length) { list.innerHTML = '<div class="empty-state">No journal entries yet.</div>'; return; }
  list.innerHTML = entries.map(([date, e]) => `
    <div class="journal-entry">
      <div class="journal-entry-date">${date}</div>
      <div class="journal-entry-preview">${(e.notes || e.gratitude || '(empty entry)').slice(0, 120)}...</div>
    </div>
  `).join('');
}

/* ══════════════════════════════════════════════
   SETTINGS
══════════════════════════════════════════════ */
function initSettings() {
  const s = STATE.settings;
  document.getElementById('settings-name').value = s.name;
  // Theme toggle
  const themeBtn = document.getElementById('theme-toggle-settings');
  themeBtn.classList.toggle('on', s.theme === 'dark');
  // Accent swatches
  document.querySelectorAll('.swatch').forEach(sw => {
    sw.classList.toggle('active', sw.dataset.accent === s.accent);
  });
  // Animation speed
  document.getElementById('animation-speed').value = s.animSpeed || 'normal';
}
function saveName() {
  const name = document.getElementById('settings-name').value.trim();
  if (!name) return;
  STATE.settings.name = name;
  document.getElementById('user-name-display').textContent = name;
  document.getElementById('avatar-initials').textContent = name.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
  saveState();
  showToast('Name updated!');
}
function setTheme(theme) {
  STATE.settings.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  const themeBtn = document.getElementById('theme-toggle-settings');
  themeBtn.classList.toggle('on', theme === 'dark');
  saveState();
  setTimeout(refreshCharts, 100);
}
function setAccent(accent) {
  STATE.settings.accent = accent;
  document.documentElement.setAttribute('data-accent', accent);
  document.querySelectorAll('.swatch').forEach(sw => sw.classList.toggle('active', sw.dataset.accent === accent));
  saveState();
  setTimeout(refreshCharts, 100);
}
function setAnimSpeed(speed) {
  STATE.settings.animSpeed = speed;
  document.documentElement.setAttribute('data-anim', speed);
  saveState();
}

/* ══════════════════════════════════════════════
   EXPORT / IMPORT
══════════════════════════════════════════════ */
function exportJSON() {
  const blob = new Blob([JSON.stringify(STATE, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `habitOS_backup_${todayStr()}.json`;
  a.click(); URL.revokeObjectURL(url);
  showToast('Backup exported!');
}
function importJSON(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const imported = JSON.parse(e.target.result);
      STATE = { ...STATE, ...imported };
      saveState();
      renderAll();
      showToast('Data imported successfully!');
      playSuccess();
    } catch { showToast('Invalid file!'); playError(); }
  };
  reader.readAsText(file);
}
function resetData() {
  if (!confirm('⚠️ This will DELETE all your data. Are you sure?')) return;
  localStorage.removeItem(LS_KEY);
  location.reload();
}

/* ══════════════════════════════════════════════
   PARTICLES (welcome screen)
══════════════════════════════════════════════ */
function spawnParticles() {
  const container = document.getElementById('particles');
  for (let i = 0; i < 30; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    p.style.left = Math.random() * 100 + 'vw';
    p.style.setProperty('--dur', (3 + Math.random() * 4) + 's');
    p.style.setProperty('--delay', Math.random() * 4 + 's');
    p.style.width = p.style.height = (2 + Math.random() * 4) + 'px';
    container.appendChild(p);
  }
}

/* ══════════════════════════════════════════════
   VIEW ROUTER
══════════════════════════════════════════════ */
const VIEW_META = {
  dashboard:    { title: 'Dashboard',    subtitle: 'Welcome back — let\'s build better habits.' },
  habits:       { title: 'Habit Tracker', subtitle: 'Build consistency one day at a time.' },
  analytics:    { title: 'Analytics',    subtitle: 'Understand your patterns and progress.' },
  mood:         { title: 'Mood Tracker', subtitle: 'Track your mental state daily.' },
  goals:        { title: 'Goals',        subtitle: 'Set targets and crush them.' },
  journal:      { title: 'Journal',      subtitle: 'Reflect, learn, and plan.' },
  achievements: { title: 'Achievements', subtitle: 'Celebrate your milestones.' },
  settings:     { title: 'Settings',     subtitle: 'Customize your experience.' }
};
function switchView(view) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById(`view-${view}`).classList.add('active');
  document.querySelector(`.nav-item[data-view="${view}"]`)?.classList.add('active');
  const meta = VIEW_META[view] || {};
  document.getElementById('page-title').textContent = meta.title || '';
  document.getElementById('page-subtitle').textContent = meta.subtitle || '';
  // View-specific init
  if (view === 'habits') renderHabitsGrid();
  if (view === 'analytics') { createWeeklyChart(); createMonthlyChart(); createHabitBarChart(); }
  if (view === 'mood') { initMoodSliders(); renderMoodHistory(); createMoodChart(); }
  if (view === 'goals') renderGoals();
  if (view === 'journal') { initJournal(); renderJournalEntries(); }
  if (view === 'achievements') { renderAchievements(); updateXPDisplay(); }
  if (view === 'settings') initSettings();
  // Close mobile sidebar
  document.getElementById('sidebar').classList.remove('mobile-open');
}

/* ══════════════════════════════════════════════
   FULL RENDER
══════════════════════════════════════════════ */
function renderAll() {
  updateDashboardStats();
  updateTodayHabits();
  renderInsights();
  renderHeatmap();
  updateXPDisplay();
  renderAchievements();
  renderGoals();
  renderMoodHistory();
  renderJournalEntries();
  initSettings();
  const s = STATE.settings;
  document.documentElement.setAttribute('data-theme', s.theme);
  document.documentElement.setAttribute('data-accent', s.accent);
  document.documentElement.setAttribute('data-anim', s.animSpeed || 'normal');
  document.getElementById('user-name-display').textContent = s.name;
  document.getElementById('avatar-initials').textContent = s.name.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
}

/* ══════════════════════════════════════════════
   DATE DISPLAY
══════════════════════════════════════════════ */
function updateDateDisplay() {
  const now = new Date();
  document.getElementById('current-date-display').textContent = now.toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' });
  document.getElementById('journal-date-badge').textContent = todayStr();
}

/* ══════════════════════════════════════════════
   EVENT LISTENERS
══════════════════════════════════════════════ */
function bindEvents() {
  // Nav items
  document.querySelectorAll('.nav-item[data-view]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Sidebar toggle
  document.getElementById('sidebar-toggle').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('collapsed');
  });

  // Mobile menu
  document.getElementById('mobile-menu-btn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('mobile-open');
  });

  // Theme toggle (topbar)
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    setTheme(current === 'dark' ? 'light' : 'dark');
  });

  // Sound toggle
  document.getElementById('sound-toggle').addEventListener('click', () => {
    STATE.settings.sound = !STATE.settings.sound;
    saveState();
    document.querySelector('.sound-on').classList.toggle('hidden', !STATE.settings.sound);
    document.querySelector('.sound-off').classList.toggle('hidden', STATE.settings.sound);
    showToast(STATE.settings.sound ? '🔊 Sound on' : '🔇 Sound off');
  });

  // Export topbar
  document.getElementById('export-btn').addEventListener('click', exportJSON);

  // Habit modal
  document.getElementById('add-habit-btn').addEventListener('click', openAddHabit);
  document.getElementById('fab-btn').addEventListener('click', openAddHabit);
  document.getElementById('habit-modal-save').addEventListener('click', saveHabit);
  document.getElementById('habit-modal-cancel').addEventListener('click', closeHabitModal);
  document.getElementById('habit-modal-close').addEventListener('click', closeHabitModal);
  document.getElementById('habit-modal-overlay').addEventListener('click', e => {
    if (e.target === document.getElementById('habit-modal-overlay')) closeHabitModal();
  });
  document.getElementById('habit-name-input').addEventListener('keydown', e => { if (e.key === 'Enter') saveHabit(); });

  // Month nav
  document.getElementById('prev-month').addEventListener('click', () => {
    STATE.currentMonth--;
    if (STATE.currentMonth < 0) { STATE.currentMonth = 11; STATE.currentYear--; }
    renderHabitsGrid();
  });
  document.getElementById('next-month').addEventListener('click', () => {
    STATE.currentMonth++;
    if (STATE.currentMonth > 11) { STATE.currentMonth = 0; STATE.currentYear++; }
    renderHabitsGrid();
  });

  // Mood save
  document.getElementById('save-mood-btn').addEventListener('click', saveMood);

  // Goals
  document.getElementById('add-goal-btn').addEventListener('click', addGoal);

  // Journal save
  document.getElementById('save-journal-btn').addEventListener('click', saveJournal);

  // Settings
  document.getElementById('save-name-btn').addEventListener('click', saveName);
  document.getElementById('theme-toggle-settings').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    setTheme(current === 'dark' ? 'light' : 'dark');
  });
  document.querySelectorAll('.swatch').forEach(sw => {
    sw.addEventListener('click', () => setAccent(sw.dataset.accent));
  });
  document.getElementById('animation-speed').addEventListener('change', e => setAnimSpeed(e.target.value));
  document.getElementById('export-json-btn').addEventListener('click', exportJSON);
  document.getElementById('import-file-input').addEventListener('change', e => {
    if (e.target.files[0]) importJSON(e.target.files[0]);
  });
  document.getElementById('reset-data-btn').addEventListener('click', resetData);

  // Sound init button state
  document.querySelector('.sound-on').classList.toggle('hidden', !STATE.settings.sound);
  document.querySelector('.sound-off').classList.toggle('hidden', STATE.settings.sound);

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    const views = ['dashboard','habits','analytics','mood','goals','journal','achievements'];
    if (/^[1-7]$/.test(e.key)) switchView(views[+e.key - 1]);
    if (e.key === 't' || e.key === 'T') document.getElementById('theme-toggle').click();
    if (e.key === 'n' || e.key === 'N') openAddHabit();
    if (e.key === 'Escape') closeHabitModal();
  });
}

/* ══════════════════════════════════════════════
   BOOT SEQUENCE
══════════════════════════════════════════════ */
window.addEventListener('DOMContentLoaded', () => {
  spawnParticles();
  loadState();
  updateDateDisplay();

  // Welcome screen → app reveal
  setTimeout(() => {
    const ws = document.getElementById('welcome-screen');
    ws.classList.add('fade-out');
    setTimeout(() => {
      ws.style.display = 'none';
      const app = document.getElementById('app');
      app.classList.remove('hidden');
      // Apply stored settings
      const s = STATE.settings;
      document.documentElement.setAttribute('data-theme',  s.theme || 'dark');
      document.documentElement.setAttribute('data-accent', s.accent || 'blue');
      document.documentElement.setAttribute('data-anim',   s.animSpeed || 'normal');
      // Render everything
      renderAll();
      initCharts();
      bindEvents();
      switchView('dashboard');
      checkAchievements();
    }, 650);
  }, 2200);
});
