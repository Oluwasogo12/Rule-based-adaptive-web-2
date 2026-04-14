/* ==========================================================
   DMA STORE — Shared Data Layer (localStorage)
   dma-store.js  |  Include BEFORE app.js on every page
   ==========================================================
   All pages read/write through DMAStore so that records
   are always in sync: quiz results flow into dashboard,
   reports, and profile automatically.
   New users start with zero activity — no fake numbers.
   ========================================================== */

'use strict';

const DMAStore = (function () {

  /* ─── KEYS ──────────────────────────────────────────────── */
  const K = {
    PROFILE:  'dma_profile',
    SESSIONS: 'dma_sessions',
    MASTERY:  'dma_mastery',
    STREAK:   'dma_streak',
    CAL:      'dma_calendar',
  };

  /* ─── DEFAULTS ───────────────────────────────────────────── */
  const defaultProfile = () => ({
    firstName:  '',
    lastName:   '',
    email:      '',
    phone:      '',
    matric:     '',
    department: '',
    examType:   'UTME',
    targetYear: '2026',
    targetUni:  '',
  });

  // All 11 subjects — every topic starts at 0%
  const defaultMastery = () => ({
    Mathematics:     { Algebra:0, Calculus:0, Statistics:0, Geometry:0, Trigonometry:0, 'Sequences & Series':0 },
    'English Language': { Comprehension:0, 'Essay Writing':0, Grammar:0, Summary:0, 'Oral Forms':0, 'Lexis & Structure':0 },
    Biology:         { 'Cell Biology':0, Genetics:0, Ecology:0, Physiology:0, Evolution:0, Classification:0 },
    Chemistry:       { 'Organic Chemistry':0, 'Acids & Bases':0, Bonding:0, Electrochemistry:0, Stoichiometry:0, Kinetics:0 },
    Physics:         { Mechanics:0, Waves:0, Electricity:0, Optics:0, 'Modern Physics':0, Thermodynamics:0 },
    'Computer Science': { Algorithms:0, 'Data Structures':0, Hardware:0, Software:0, Networking:0, Databases:0 },
    Government:      { Constitutions:0, Legislature:0, Executive:0, Judiciary:0, 'Political Parties':0, Elections:0 },
    'Civic Education': { Citizenship:0, 'Human Rights':0, Democracy:0, 'Rule of Law':0, 'National Values':0, 'Public Service':0 },
    Commerce:        { Trade:0, Banking:0, Insurance:0, Transportation:0, Warehousing:0, 'Home Trade':0 },
    Economics:       { Microeconomics:0, Macroeconomics:0, 'International Trade':0, 'Money & Banking':0, Production:0, 'Market Structures':0 },
    Geography:       { 'Map Reading':0, 'Climate & Weather':0, Population:0, Geomorphology:0, 'Economic Geography':0, Settlement:0 },
  });

  const defaultStreak = () => ({ current: 0, lastStudyDate: null });

  /* ─── LOW-LEVEL HELPERS ─────────────────────────────────── */
  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback();
    } catch (_) { return fallback(); }
  }
  function save(key, data) {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch (_) {}
  }

  /* ─── PUBLIC API ────────────────────────────────────────── */

  /* PROFILE -------------------------------------------------- */
  function getProfile()           { return load(K.PROFILE, defaultProfile); }
  function saveProfile(obj) {
    const cur = getProfile();
    save(K.PROFILE, Object.assign(cur, obj));
  }

  /* SESSIONS ------------------------------------------------- */
  function getSessions()          { return load(K.SESSIONS, () => []); }
  function addSession(session) {
    /* session shape:
       { date, subject, topic, score (0-100), correct, total,
         elapsed (secs), answers: [{q,chosen,correct}] }     */
    const list = getSessions();
    list.unshift(session);          // newest first
    if (list.length > 200) list.length = 200;
    save(K.SESSIONS, list);
    _updateMasteryFromSession(session);
    _updateStreakFromSession(session);
    _stampCalendar();
  }

  /* MASTERY -------------------------------------------------- */
  function getMastery()           { return load(K.MASTERY, defaultMastery); }
  function _updateMasteryFromSession(session) {
    const mastery = getMastery();
    const subj = session.subject;
    if (!mastery[subj]) return;
    const topic = session.topic;
    const existing = mastery[subj][topic] !== undefined ? mastery[subj][topic] : 0;
    // EMA: new = old*0.7 + score*0.3  (smooth update, doesn't spike on one attempt)
    const updated = Math.round(existing * 0.7 + session.score * 0.3);
    mastery[subj][topic] = Math.min(100, Math.max(0, updated));
    save(K.MASTERY, mastery);
  }

  /* STREAK --------------------------------------------------- */
  function getStreak()            { return load(K.STREAK, defaultStreak); }
  function _updateStreakFromSession() {
    const today = _dateStr(new Date());
    const s = getStreak();
    if (s.lastStudyDate === today) return;   // already studied today
    const yesterday = _dateStr(new Date(Date.now() - 864e5));
    s.current = (s.lastStudyDate === yesterday) ? s.current + 1 : 1;
    s.lastStudyDate = today;
    save(K.STREAK, s);
  }

  /* CALENDAR ------------------------------------------------- */
  function getCalendar()          { return load(K.CAL, () => ({})); }
  function _stampCalendar() {
    const cal = getCalendar();
    cal[_dateStr(new Date())] = true;
    save(K.CAL, cal);
  }

  /* COMPUTED STATS ------------------------------------------- */
  function getStats() {
    const sessions = getSessions();
    const mastery  = getMastery();
    const streak   = getStreak();

    const totalAnswered = sessions.reduce((s, x) => s + (x.total || 0), 0);
    const totalCorrect  = sessions.reduce((s, x) => s + (x.correct || 0), 0);
    const accuracy      = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;
    const totalSessions = sessions.length;

    // Time studied in minutes
    const totalSeconds  = sessions.reduce((s, x) => s + (x.elapsed || 0), 0);
    const timeStudied   = totalSeconds < 3600
      ? Math.round(totalSeconds / 60) + 'm'
      : Math.round(totalSeconds / 3600 * 10) / 10 + 'h';

    // Per-subject average mastery
    const subjectMastery = {};
    Object.entries(mastery).forEach(([subj, topics]) => {
      const vals = Object.values(topics);
      const avg  = vals.length ? Math.round(vals.reduce((a,b)=>a+b,0)/vals.length) : 0;
      subjectMastery[subj] = avg;
    });

    // Mastered topics (≥80%) and weak topics (<60%)
    let masteredTopics = 0, weakTopics = 0;
    Object.values(mastery).forEach(topics => {
      Object.values(topics).forEach(pct => {
        if (pct >= 80) masteredTopics++;
        else if (pct > 0 && pct < 60) weakTopics++;
      });
    });

    // Growth = accuracy of last 5 sessions minus previous 5
    const last5  = sessions.slice(0,5);
    const prev5  = sessions.slice(5,10);
    const avg5   = last5.length  ? Math.round(last5.reduce((s,x)=>s+(x.score||0),0)/last5.length)  : 0;
    const avgP5  = prev5.length  ? Math.round(prev5.reduce((s,x)=>s+(x.score||0),0)/prev5.length)  : 0;
    const growth = avg5 - avgP5;

    // Trend data per subject (last 10 sessions with that subject's scores)
    const trendBySubject = {};
    Object.keys(mastery).forEach(subj => {
      const subjSessions = sessions.filter(s => s.subject === subj).slice(0, 10).reverse();
      trendBySubject[subj] = subjSessions.length
        ? subjSessions.map(s => s.score)
        : [0,0,0,0,0,0,0,0,0,0];
    });

    return {
      totalAnswered, totalCorrect, accuracy, totalSessions,
      timeStudied, subjectMastery, masteredTopics, weakTopics,
      growth, streak: streak.current, trendBySubject,
    };
  }

  /* REGISTER / LOGIN helpers --------------------------------- */
  function getDisplayName() {
    const p = getProfile();
    const full = (p.firstName + ' ' + p.lastName).trim();
    return full || 'Student';
  }
  function getInitials() {
    const p = getProfile();
    return ((p.firstName[0]||'') + (p.lastName[0]||'')).toUpperCase() || '?';
  }
  function getSidebarName() {
    const p = getProfile();
    return p.firstName
      ? p.firstName + (p.lastName ? ' ' + p.lastName.charAt(0) + '.' : '')
      : 'Student';
  }

  /* UTILS ---------------------------------------------------- */
  function _dateStr(d) {
    return d.getFullYear() + '-' +
      String(d.getMonth()+1).padStart(2,'0') + '-' +
      String(d.getDate()).padStart(2,'0');
  }

  /* ── Register saves profile on sign-up ── */
  function registerUser(data) {
    saveProfile({
      firstName: data.firstName || '',
      lastName:  data.lastName  || '',
      email:     data.email     || '',
    });
  }

  /* CLEAR (logout) ------------------------------------------- */
  function clearAll() {
    [K.PROFILE, K.SESSIONS, K.MASTERY, K.STREAK, K.CAL].forEach(k => localStorage.removeItem(k));
  }

  /* ── Apply name everywhere on current page ── */
  function applyProfileToPage() {
    const name     = getDisplayName();
    const sidebar  = getSidebarName();
    const initials = getInitials();
    const p        = getProfile();

    // Sidebar bottom user block
    document.querySelectorAll('.su-name').forEach(el => { el.textContent = sidebar; });
    document.querySelectorAll('.su-type').forEach(el => {
      if (p.examType) el.textContent = p.examType + ' Student';
    });
    // Dashboard welcome banner
    const studentName = document.getElementById('studentName');
    if (studentName) studentName.textContent = name.split(' ')[0] || 'Student';
    // Profile display name
    const pdn = document.getElementById('profileDisplayName');
    if (pdn) pdn.textContent = name;
    // Big avatar initials
    const bigAv = document.querySelector('.big-avatar');
    if (bigAv && initials !== '?') bigAv.textContent = initials;
  }

  return {
    getProfile, saveProfile, registerUser,
    getSessions, addSession,
    getMastery,
    getStreak, getStats,
    getCalendar,
    getDisplayName, getSidebarName, getInitials,
    applyProfileToPage,
    clearAll,
    _dateStr,
  };
})();
