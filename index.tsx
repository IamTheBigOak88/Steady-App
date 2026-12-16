import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";

/* ==========================================================================
   Steady v5 — Agency Modernism · Grounded Ambition
   Complete single-file React application with:
   - Effort-calibrated point economy (5 / 10 / 15 pts + scaled Smaller Wins)
   - Guardrailed Quick-Win treats (Intentional Treat, Rest Day Pass, Milestone Bank)
   - Explicit daily-to-weekly link badges + collapsible weekly momentum on Today
   - Optional 1-tap Weekly Outcome Check-In (connecting inputs to felt results)
   - Dual localStorage + IndexedDB persistence + milestone backup nudges
   ========================================================================== */

const STORAGE_PREFIX = "steady:";
const IDB_NAME = "SteadyDB";
const IDB_STORE = "state";
const SEASON_WEEKS = 8;
const QUICK_WIN_STEP = 75;
const STEADY_WEEK_THRESHOLD = 60;
const STEADY_WEEK_BONUS = 20;

const CATEGORY_META = {
  movement: { label: "Movement", color: "#387A58" },
  workout: { label: "Strength & Training", color: "#D98257" },
  food: { label: "Nutrition & Hydration", color: "#D4A349" },
  recovery: { label: "Sleep & Recovery", color: "#52675B" },
  fun: { label: "Play & Outdoors", color: "#203B32" }
};

const GOAL_OPTIONS = [
  { id: "energy", label: "Build steady daily energy" },
  { id: "strength", label: "Move more & feel physically capable" },
  { id: "recovery", label: "Sleep deeper & recover from stress" },
  { id: "posture", label: "Ease desk stiffness & build mobility" }
];

const ACTIVITY_OPTIONS = [
  { id: "starter", label: "Starting fresh — mostly sedentary right now" },
  { id: "light", label: "Lightly active — 1–2 intentional sessions a week" },
  { id: "moderate", label: "Moderately active — 3+ sessions a week" }
];

const AGE_OPTIONS = [
  { id: "unspecified", label: "Prefer not to say" },
  { id: "18-29", label: "18 – 29" },
  { id: "30-44", label: "30 – 44" },
  { id: "45-59", label: "45 – 59" },
  { id: "60+", label: "60+" }
];

const QUICK_WIN_PRESETS = [
  "Guilt-free lazy evening with zero chores",
  "Specialty coffee or pastry saved for milestone days",
  "1 uninterrupted hour for a book, game, or album",
  "Favourite takeaway dinner without cooking"
];

const OUTCOME_OPTIONS = [
  { id: "better", label: "Noticeably better", summary: "Energy & ease are clearly up" },
  { id: "steadier", label: "Slightly steadier", summary: "Subtle improvement in daily rhythm" },
  { id: "same", label: "About the same", summary: "Holding steady without backsliding" },
  { id: "heavy", label: "Having a heavy week", summary: "High load — prioritizing gentle pacing" }
];

// ---------- Pure Date & Storage Helpers ----------
function localDateStr(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysToDateStr(baseDateStr, offsetDays) {
  const [y, m, d] = (baseDateStr || localDateStr()).split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + (offsetDays || 0));
  return localDateStr(dt);
}

function daysBetween(startStr, endStr) {
  if (!startStr || !endStr) return 0;
  const [sy, sm, sd] = startStr.split("-").map(Number);
  const [ey, em, ed] = endStr.split("-").map(Number);
  const a = Date.UTC(sy, sm - 1, sd);
  const b = Date.UTC(ey, em - 1, ed);
  return Math.max(0, Math.floor((b - a) / 86400000));
}

function formatDisplayDate(dateStr) {
  const [y, m, d] = (dateStr || localDateStr()).split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

function getWeekdayNarrow(dateStr) {
  const [y, m, d] = (dateStr || localDateStr()).split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString(undefined, { weekday: "narrow" });
}

function readStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch (e) {}
}

// ---------- IndexedDB Mirror Layer ----------
function openSteadyIDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function writeSnapshotToIDB(snapshot) {
  try {
    const db = await openSteadyIDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(snapshot, "seasonSnapshot");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (e) {}
}

async function readSnapshotFromIDB() {
  try {
    const db = await openSteadyIDB();
    const data = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get("seasonSnapshot");
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return data;
  } catch (e) {
    return null;
  }
}

function pickRandom(arr, n, excludeTitles = new Set()) {
  const filtered = arr.filter((x) => !excludeTitles.has(x.title));
  const pool = (filtered.length >= n ? filtered : arr).slice();
  const out = [];
  while (out.length < n && pool.length) {
    const idx = Math.floor(Math.random() * pool.length);
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

function getSmallerWinPoints(fullPoints) {
  return Number(fullPoints) >= 15 ? 5 : 3;
}

function getEffortTierLabel(points) {
  const p = Number(points) || 10;
  if (p >= 15) return "High-effort · 15 pts";
  if (p <= 5) return "Micro-habit · 5 pts";
  return "Standard anchor · 10 pts";
}

// ---------- Baseline-Calibrated Habit Pools (Effort-Calibrated 5/10/15 pts) ----------
function getCalibrationSpecs(activity = "light") {
  if (activity === "starter") {
    return {
      steps: "3,500",
      walkMin: 15,
      longWalkMin: 25,
      mobilityMin: 10,
      workoutMin: 20,
      weeklyMoveMin: 75,
      weeklyMobMin: 40,
      weeklyWorkouts: 2
    };
  }
  if (activity === "moderate") {
    return {
      steps: "6,500",
      walkMin: 30,
      longWalkMin: 40,
      mobilityMin: 20,
      workoutMin: 40,
      weeklyMoveMin: 150,
      weeklyMobMin: 75,
      weeklyWorkouts: 4
    };
  }
  return {
    steps: "5,000",
    walkMin: 25,
    longWalkMin: 30,
    mobilityMin: 15,
    workoutMin: 30,
    weeklyMoveMin: 120,
    weeklyMobMin: 60,
    weeklyWorkouts: 3
  };
}

function getAnchorThemes(activity = "light") {
  const s = getCalibrationSpecs(activity);
  return [
    {
      id: "steps",
      label: "Daily Walking & Steps",
      desc: `Calibrated to ${s.steps} steps (10 pts) & ${s.longWalkMin}-min brisk walks (15 pts).`,
      category: "movement",
      linkTag: "steps",
      variations: [
        { title: `Reach ${s.steps} steps across the day`, points: 10 },
        { title: `Take a ${s.longWalkMin}-minute brisk walk outdoors`, points: 15 },
        { title: "Walk for 15 minutes right after a meal", points: 10 },
        { title: "Take one phone call or audio listen while walking", points: 10 },
        { title: `Explore a ${s.longWalkMin}-minute walking route somewhere new`, points: 15 }
      ]
    },
    {
      id: "water",
      label: "Consistent Hydration",
      desc: "Rotates morning hydration (5 pts) and full daily targets (10 pts).",
      category: "food",
      linkTag: "water",
      variations: [
        { title: "Drink a full glass of water within 30 minutes of waking", points: 5 },
        { title: "Reach your personal daily water target", points: 10 },
        { title: "Fill and finish two full water bottles before dinner", points: 10 },
        { title: "Swap one sugary or extra caffeinated drink for water", points: 5 }
      ]
    },
    {
      id: "mobility",
      label: "Mobility & Desk Reset",
      desc: `Calibrated to ${s.mobilityMin}-minute spine, hip & posture sessions (10–15 pts).`,
      category: "recovery",
      linkTag: "mobility",
      variations: [
        { title: `Complete ${s.mobilityMin} minutes of gentle spine and hip mobility`, points: 10 },
        { title: "Take three 5-minute standing stretch breaks between work blocks", points: 10 },
        { title: `Spend ${s.mobilityMin + 5} minutes stretching on the floor before evening`, points: 15 },
        { title: "Do a 10-minute upper-back and neck release routine after work", points: 10 }
      ]
    },
    {
      id: "workouts",
      label: "Intentional Strength & Training",
      desc: `Calibrated to ${s.workoutMin}-minute resistance sessions (15 pts) & starter circuits (10 pts).`,
      category: "workout",
      linkTag: "workouts",
      variations: [
        { title: `Complete a ${s.workoutMin}-minute strength or resistance session`, points: 15 },
        { title: `Do a ${Math.max(15, s.workoutMin - 10)}-minute bodyweight circuit at home`, points: 15 },
        { title: "Put on training gear and complete 2 focused working sets", points: 10 },
        { title: `Complete a ${s.workoutMin}-minute lower-body or core session`, points: 15 }
      ]
    },
    {
      id: "sleep",
      label: "Evening Wind-Down & Sleep",
      desc: "Rotates screen curfews (10 pts), bedroom prep (5 pts), and 7.5+ hr sleep targets (10 pts).",
      category: "recovery",
      linkTag: "sleep",
      variations: [
        { title: "Follow a 30-minute screen-free wind-down before bed", points: 10 },
        { title: "Protect at least 7.5 hours of sleep opportunity tonight", points: 10 },
        { title: "Dim lights and park your phone outside the bedroom 30 min early", points: 10 },
        { title: "Write tomorrow's top 3 priorities so your mind can switch off", points: 5 }
      ]
    }
  ];
}

function getCalibratedPools(activity = "light") {
  const s = getCalibrationSpecs(activity);
  const dailyPool = [
    { title: `Reach ${s.steps} steps across the day`, category: "movement", points: 10, linkTag: "steps" },
    { title: `Take a ${s.longWalkMin}-minute brisk walk outdoors`, category: "movement", points: 15, linkTag: "steps" },
    { title: "Take a 5-minute movement reset between tasks", category: "movement", points: 5 },
    { title: "Reach your personal daily water target", category: "food", points: 10, linkTag: "water" },
    { title: "Include whole vegetables or fruit in two meals", category: "food", points: 10, linkTag: "fruit" },
    { title: "Eat one meal away from screens and devices", category: "food", points: 5 },
    { title: `Complete a ${s.workoutMin}-minute strength or home workout`, category: "workout", points: 15, linkTag: "workouts" },
    { title: `Complete ${s.mobilityMin} minutes of mobility and stretching`, category: "recovery", points: 10, linkTag: "mobility" },
    { title: "Follow a 30-minute screen-free wind-down before bed", category: "recovery", points: 10, linkTag: "sleep" },
    { title: "Step outside into natural daylight for 20 minutes", category: "fun", points: 10 },
    { title: "Do 20 minutes of movement purely for enjoyment", category: "fun", points: 15 }
  ];

  const weeklyPool = [
    { title: "Hit your step or walking goal on 4 days", category: "movement", points: 25, format: "xofy", target: 4, linkTag: "steps" },
    { title: `Accumulate ${s.weeklyMoveMin} minutes of intentional movement`, category: "movement", points: 30, format: "total", target: s.weeklyMoveMin, step: 25, linkTag: "steps" },
    { title: `Complete ${s.weeklyWorkouts} structured workouts this week`, category: "workout", points: 30, format: "repeated", target: s.weeklyWorkouts, linkTag: "workouts" },
    { title: `Accumulate ${s.weeklyMobMin} minutes of mobility across the week`, category: "recovery", points: 25, format: "total", target: s.weeklyMobMin, step: 15, linkTag: "mobility" },
    { title: "Hit your water target on 5 out of 7 days", category: "food", points: 25, format: "xofy", target: 5, linkTag: "water" },
    { title: "Prepare 3 balanced home meals", category: "food", points: 25, format: "repeated", target: 3 },
    { title: "Follow your bedtime wind-down on 4 nights", category: "recovery", points: 25, format: "xofynights", target: 4, linkTag: "sleep" },
    { title: "Spend at least 60 minutes outdoors unplugged", category: "fun", points: 20, format: "single", target: 1 }
  ];

  return { dailyPool, weeklyPool };
}

function buildTailoredMilestones(profile, anchorIds) {
  const goal = profile?.goal || "energy";
  const primaryAnchor = (anchorIds && anchorIds[0]) || "steps";
  const map = {
    energy: [
      { name: "Steady Start", points: 250, reward: "Fresh insulated bottle or morning pour-over setup" },
      { name: "Mid-Season Momentum", points: 550, reward: "Half-day unplugged nature walk & brunch" },
      { name: "Season Finale", points: 900, reward: "Weekend day-trip or restorative spa session" }
    ],
    strength: [
      { name: "Steady Start", points: 250, reward: "Upgraded training socks, chalk, or mobility ball" },
      { name: "Mid-Season Momentum", points: 550, reward: "Sports massage or new activewear piece" },
      { name: "Season Finale", points: 900, reward: "New running/training shoes or kettlebell upgrade" }
    ],
    recovery: [
      { name: "Steady Start", points: 250, reward: "New hardcover book & herbal evening tea" },
      { name: "Mid-Season Momentum", points: 550, reward: "Sauna / float session or linen pillow upgrade" },
      { name: "Season Finale", points: 900, reward: "Full guilt-free rest day & favourite dinner out" }
    ],
    posture: [
      { name: "Steady Start", points: 250, reward: "Cork massage ball or desk timer" },
      { name: "Mid-Season Momentum", points: 550, reward: "60-minute deep-tissue physio or massage" },
      { name: "Season Finale", points: 900, reward: "Ergonomic workspace upgrade or yoga retreat pass" }
    ]
  };
  const base = (map[goal] || map.energy).map((t) => ({ ...t }));
  if (primaryAnchor === "water") {
    base[0].reward = "Insulated stainless water bottle you enjoy carrying";
  }
  return base;
}

// ---------- Task 'i' Guide Synthesizer ----------
function synthesizeLocalGuide(task) {
  const tag = task?.linkTag || "";
  const titleLower = (task?.title || "").toLowerCase();

  if (tag === "sleep" || titleLower.includes("wind-down") || titleLower.includes("bed") || titleLower.includes("sleep") || titleLower.includes("screen")) {
    return {
      why: "Bright screen light and late scrolling keep cortisol elevated and delay natural melatonin release, fragmenting deep sleep even when total hours look adequate.",
      routine: [
        "Set a gentle alarm 35 minutes before your target bedtime.",
        "Plug your phone in across the room and switch to warm lamp light.",
        "Spend 15–20 minutes reading paper pages, stretching, or writing tomorrow's top 3 priorities."
      ],
      fallback: "5-minute version: Put your phone on Do Not Disturb 10 minutes before sleep and take 6 slow breaths in the dark."
    };
  }
  if (tag === "steps" || titleLower.includes("step") || titleLower.includes("walk")) {
    return {
      why: "Light rhythmic walking improves insulin sensitivity, clears mental fatigue, and builds baseline cardiovascular endurance without taxing recovery.",
      routine: [
        "Pair a 10–15 minute walk with an existing daily anchor (morning coffee or lunch).",
        "Keep comfortable shoes visible by the door so starting requires zero friction.",
        "Use phone calls or podcasts as your cue to step outside."
      ],
      fallback: "5-minute version: Walk briskly around the block or up and down stairs for 5 minutes."
    };
  }
  if (tag === "mobility" || titleLower.includes("mobility") || titleLower.includes("stretch") || titleLower.includes("back") || titleLower.includes("posture")) {
    return {
      why: "Prolonged sitting stiffens thoracic rotation and hip flexors. Brief, frequent decompression restores joint range of motion far better than one long weekly session.",
      routine: [
        "Start with 5 slow cat-cow spinal waves on the floor or hands-on-desk.",
        "Hold a gentle hip-flexor lunge for 45 seconds per side.",
        "Finish with 5 deep nasal breaths expanding your lower ribs."
      ],
      fallback: "5-minute version: Stand up, reach overhead, fold forward softly, and roll shoulders for 3 minutes."
    };
  }
  if (tag === "water" || titleLower.includes("water") || titleLower.includes("hydrat")) {
    return {
      why: "Even mild 1–2% dehydration measurably reduces focus and increases perceived effort during ordinary tasks.",
      routine: [
        "Leave a filled glass or bottle next to your kettle or coffee maker tonight.",
        "Drink that first glass before checking messages in the morning.",
        "Refill once at midday so your afternoon target is effortless."
      ],
      fallback: "5-minute version: Drink one full glass of water right now."
    };
  }
  if (titleLower.includes("breath") || titleLower.includes("meditat") || titleLower.includes("calm") || titleLower.includes("read")) {
    return {
      why: "Deliberate down-regulation shifts your nervous system out of reactive alertness, improving sustained focus and emotional steadiness.",
      routine: [
        "Silence notifications and sit comfortably with feet grounded.",
        "Start with a clearly bounded 5–10 minute timer so there is no clock-watching.",
        "Close by noting one tangible next action before resuming your day."
      ],
      fallback: "5-minute version: Take 5 slow physiological sighs (double inhale through nose, long exhale)."
    };
  }
  if (tag === "workouts" || task?.category === "workout" || titleLower.includes("swim") || titleLower.includes("strength") || titleLower.includes("run")) {
    return {
      why: "Consistent mechanical load preserves lean muscle, joint resilience, and metabolic health—showing up at 70% intensity beats skipping entirely.",
      routine: [
        "Warm up joints for 3 minutes (arm circles, bodyweight squats, hip hinges).",
        "Focus on smooth, controlled repetitions stopping 2 reps before form degrades.",
        "Log the session immediately to reinforce the habit loop."
      ],
      fallback: "5-minute version: Put on training clothes and complete 2 light warm-up sets."
    };
  }
  return {
    why: `Practicing "${task?.title || "this commitment"}" consistently builds personal agency—turning intention into concrete evidence of follow-through.`,
    routine: [
      "Anchor this commitment to a specific cue or time window today.",
      "Lower the friction so starting takes under 60 seconds.",
      "Log completion immediately once finished."
    ],
    fallback: "5-minute version: Complete a scaled-down 5-minute version and claim Smaller Win credit."
  };
}

function getTaskGuide(task) {
  if (task && task.customInfo) return task.customInfo;
  return synthesizeLocalGuide(task);
}

// ---------- On-Device AI Helpers ----------
async function getOnDeviceLanguageModel() {
  const api =
    (typeof self !== "undefined" && self.LanguageModel) ||
    (typeof window !== "undefined" && window.ai && window.ai.languageModel);
  if (!api) return { api: null, status: "Smart local coach" };

  try {
    if (typeof api.availability === "function") {
      const avail = await api.availability();
      if (avail === "available" || avail === "readily") {
        return { api, status: "On-device AI active" };
      }
      if (avail === "downloading" || avail === "downloadable" || avail === "after-download") {
        return { api: null, status: "AI model downloading · local engine active" };
      }
    } else if (typeof api.capabilities === "function") {
      const caps = await api.capabilities();
      if (caps?.available === "readily") {
        return { api, status: "On-device AI active" };
      }
    }
  } catch (e) {}
  return { api: null, status: "Smart local coach" };
}

async function generateTaskGuideWithAI(title, category, profile) {
  const { api } = await getOnDeviceLanguageModel();
  if (api) {
    let session = null;
    try {
      session = await api.create({
        temperature: 0.7,
        topK: 30,
        systemPrompt:
          "You are Steady, a calm, grounded wellness and habit instrument. Return strictly valid JSON with keys: why (2 calm sentences on physiological/behavioral mechanism), routine (array of 3 short concrete starter steps), fallback (1 short 5-minute low-energy alternative). No markdown."
      });
      const raw = await session.prompt(
        `Create a practical guide for habit: "${title}" (category: ${category}, user goal: ${profile?.goal || "energy"}, activity: ${profile?.activity || "light"}). JSON only.`
      );
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed.why && Array.isArray(parsed.routine) && parsed.routine.length) {
          return {
            why: String(parsed.why),
            routine: parsed.routine.slice(0, 3).map(String),
            fallback: String(parsed.fallback || "5-minute version: Start with a 5-minute scaled version.")
          };
        }
      }
    } catch (e) {
    } finally {
      if (session && typeof session.destroy === "function") {
        try {
          session.destroy();
        } catch (e) {}
      }
    }
  }
  return synthesizeLocalGuide({ title, category });
}

const EXPANDED_COACH_BANK = [
  {
    tags: ["back", "stiff", "spine", "neck", "shoulder", "desk", "sit", "tight"],
    title: "10-minute floor spinal decompression & cat-cow flow",
    freq: "daily",
    category: "recovery",
    points: 10,
    customInfo: {
      why: "Gentle spinal flexion and extension lubricates intervertebral discs and releases paraspinal guarding caused by prolonged sitting.",
      routine: [
        "Kneel on a mat or carpet and move slowly through 8 cat-cow breaths.",
        "Hold child's pose with arms extended forward for 45 seconds.",
        "Lie on your back with knees bent and gently drop knees side to side."
      ],
      fallback: "5-minute version: Stand up, place hands on lower back, gently extend backward, and roll shoulders 10 times."
    }
  },
  {
    tags: ["back", "stiff", "hip", "hamstring", "tight", "walk"],
    title: "15-minute gentle flat walk with relaxed arm swing",
    freq: "daily",
    category: "movement",
    points: 10,
    customInfo: {
      why: "Easy, unhurried walking increases blood flow to stiff lower-back muscles without compressive loading.",
      routine: [
        "Choose a flat, predictable path with no steep inclines.",
        "Keep your stride slightly shorter than usual and let arms swing naturally.",
        "Stop immediately if anything pinches—keep effort conversational."
      ],
      fallback: "5-minute version: Walk slowly around your home or garden for 5 minutes."
    }
  },
  {
    tags: ["back", "stiff", "desk", "posture", "work"],
    title: "Complete 3 micro-posture resets during work hours",
    freq: "weekly",
    category: "recovery",
    points: 20,
    format: "repeated",
    target: 3,
    customInfo: {
      why: "Interrupting static posture every few hours prevents stiffness from accumulating into end-of-day soreness.",
      routine: [
        "Set a midday reminder to stand up from your chair.",
        "Clasp hands behind your back and open your chest for 30 seconds.",
        "Take 10 slow steps before sitting back down."
      ],
      fallback: "5-minute version: Do one 2-minute standing stretch right now."
    }
  },
  {
    tags: ["back", "neck", "shoulder", "desk", "stiff"],
    title: "8-minute thoracic wall angels & doorway chest opener",
    freq: "daily",
    category: "recovery",
    points: 10,
    customInfo: {
      why: "Counteracts rounded-shoulder desk posture by gently lengthening pectoral muscles and activating mid-back stabilizers.",
      routine: [
        "Stand with forearms on a doorframe and lean forward gently for 30 seconds.",
        "Stand with back against a wall and slide arms overhead slowly 8 times.",
        "Finish with 5 slow chin tucks."
      ],
      fallback: "5-minute version: Do two 20-second doorway chest stretches."
    }
  },
  {
    tags: ["tired", "exhausted", "low", "energy", "slump", "overwhelmed"],
    title: "Step outside for 10 minutes of natural daylight",
    freq: "daily",
    category: "recovery",
    points: 5,
    customInfo: {
      why: "Natural outdoor light anchors circadian alertness signals and lowers mental fatigue without requiring physical exertion.",
      routine: [
        "Leave sunglasses off for the first 5 minutes outside (never look directly at the sun).",
        "Breathe at a slow, unhurried pace.",
        "Return indoors with one clear next task."
      ],
      fallback: "5-minute version: Open a window and stand by natural daylight for 3 minutes."
    }
  },
  {
    tags: ["tired", "low", "energy", "slump", "afternoon"],
    title: "Drink a tall glass of water before afternoon caffeine",
    freq: "daily",
    category: "food",
    points: 5,
    customInfo: {
      why: "Afternoon sluggishness is frequently mild dehydration disguised as fatigue; rehydrating restores cognitive clarity cleanly.",
      routine: [
        "Fill a 400ml glass of cool water.",
        "Drink it steadily over 5 minutes away from your screen.",
        "Wait 10 minutes before deciding if you still want coffee or tea."
      ],
      fallback: "5-minute version: Drink half a glass of water right now."
    }
  },
  {
    tags: ["tired", "low", "energy", "rest", "pace"],
    title: "12-minute legs-up-the-wall or flat floor rest",
    freq: "daily",
    category: "recovery",
    points: 10,
    customInfo: {
      why: "Non-sleep deep rest reduces sympathetic nervous system arousal and restores subjective energy without grogginess.",
      routine: [
        "Lie flat on a rug or bed with calves supported on a chair or wall.",
        "Set a 12-minute gentle timer and place one hand on your abdomen.",
        "Let exhales lengthen naturally without forcing."
      ],
      fallback: "5-minute version: Close your eyes seated for 5 minutes with slow nasal breathing."
    }
  },
  {
    tags: ["sleep", "insomnia", "screen", "night", "rest"],
    title: "20-minute dim-light reading & phone-free buffer before bed",
    freq: "daily",
    category: "recovery",
    points: 10,
    customInfo: {
      why: "Removing blue light and incoming notifications lowers cognitive arousal so sleep onset happens naturally.",
      routine: [
        "Put your phone on charge across the room 25 minutes before sleep.",
        "Switch to a warm bedside lamp.",
        "Read 5–10 pages of a physical book or magazine."
      ],
      fallback: "5-minute version: Put your phone away 10 minutes early and take 6 slow breaths."
    }
  },
  {
    tags: ["rain", "indoor", "home", "weather", "strength"],
    title: "20-minute indoor bodyweight mobility & tempo squat circuit",
    freq: "daily",
    category: "workout",
    points: 15,
    customInfo: {
      why: "Controlled tempo bodyweight movements build lower-body endurance and joint warmth in a small indoor space.",
      routine: [
        "Perform 8 slow bodyweight squats (3 seconds down, 1 second up).",
        "Follow with 8 incline push-ups against a counter or wall.",
        "Repeat smoothly for 3 rounds with unhurried rest."
      ],
      fallback: "5-minute version: Complete 1 slow round of 8 squats and 8 wall push-ups."
    }
  },
  {
    tags: ["stress", "anxious", "busy", "focus", "calm"],
    title: "5-minute physiological sigh & unhurried water break",
    freq: "daily",
    category: "recovery",
    points: 5,
    customInfo: {
      why: "Double nasal inhales followed by a long exhale rapidly offload carbon dioxide and engage parasympathetic calm.",
      routine: [
        "Pour a glass of water and sit upright with feet flat.",
        "Inhale deeply through the nose, take a second top-up sip of air, then exhale slowly through the mouth.",
        "Repeat for 5 cycles."
      ],
      fallback: "5-minute version: Do 3 slow physiological sighs right where you are."
    }
  },
  {
    tags: ["general", "habit", "consistency", "walk", "meal"],
    title: "15-minute brisk walk after your largest meal today",
    freq: "daily",
    category: "movement",
    points: 10,
    customInfo: {
      why: "Post-meal walking blunts blood-glucose spikes and pairs movement automatically with an existing daily routine.",
      routine: [
        "Keep walking shoes visible near your dining area.",
        "Head out within 15 minutes of finishing your meal.",
        "Walk at a comfortable, conversational pace."
      ],
      fallback: "5-minute version: Walk for 5 minutes around the block or indoors."
    }
  },
  {
    tags: ["general", "food", "hydration", "nutrition"],
    title: "Add one serving of protein or greens to lunch",
    freq: "daily",
    category: "food",
    points: 10,
    customInfo: {
      why: "Front-loading nutrient density at midday stabilizes afternoon energy and reduces late-evening cravings.",
      routine: [
        "Pick one easy addition (handful of spinach, eggs, legumes, or berries).",
        "Plate it before serving the rest of your meal.",
        "Eat without scrolling on your phone."
      ],
      fallback: "5-minute version: Eat one piece of whole fruit alongside a glass of water."
    }
  },
  {
    tags: ["strength", "core", "posture", "workout"],
    title: "25-minute dead-bug, bird-dog & glute bridge core stability session",
    freq: "daily",
    category: "workout",
    points: 15,
    customInfo: {
      why: "Low-load anti-rotation core work builds trunk stability and protects lower-back resilience without spinal compression.",
      routine: [
        "Perform 6 slow bird-dogs per side, pausing 2 seconds at extension.",
        "Follow with 12 controlled glute bridges and 6 slow dead-bugs per side.",
        "Complete 3 unhurried rounds."
      ],
      fallback: "5-minute version: Do 5 slow bird-dogs per side on a mat or carpet."
    }
  }
];

// ---------- Editorial Trajectory Artwork (Inline SVG) ----------
function EditorialTrajectoryArtwork({ opacity = 0.25 }) {
  return (
    <svg
      viewBox="0 0 640 240"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        opacity,
        pointerEvents: "none"
      }}
    >
      <rect width="640" height="240" fill="#203B32" />
      <circle cx="460" cy="70" r="145" fill="none" stroke="#94A69A" strokeWidth="18" strokeDasharray="190 90" />
      <circle cx="460" cy="70" r="102" fill="none" stroke="#C9E67E" strokeWidth="14" strokeDasharray="140 160" />
      <circle cx="460" cy="70" r="46" fill="#D98257" />
      <path
        d="M-20 220 C 120 210, 180 120, 320 120 C 440 120, 490 55, 660 40"
        fill="none"
        stroke="#F5F3EB"
        strokeWidth="22"
        strokeLinecap="round"
      />
      <path
        d="M-20 236 C 130 224, 190 136, 330 136 C 450 136, 500 72, 660 58"
        fill="none"
        stroke="#C9E67E"
        strokeWidth="10"
        strokeLinecap="round"
      />
      <ellipse cx="145" cy="186" rx="44" ry="20" fill="#94A69A" />
    </svg>
  );
}

// ---------- Outlined SVG Icons ----------
function IconToday() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15 14" />
    </svg>
  );
}

function IconProgress() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
    </svg>
  );
}

function IconGoals() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" />
    </svg>
  );
}

function IconYou() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.8-4 14.2-4 16 0" />
    </svg>
  );
}

function IconInfo() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

function IconSpark() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z" />
    </svg>
  );
}

function IconSwap() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="17 1 21 5 17 9" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <polyline points="7 23 3 19 7 15" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function IconShield() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

// ==========================================================================
// Main Component
// ==========================================================================
export default function App() {
  const [darkMode, setDarkMode] = useState(() => readStorage("darkMode", false));
  const [seasonStarted, setSeasonStarted] = useState(() => readStorage("seasonStarted", false));
  const [seasonStartDate, setSeasonStartDate] = useState(() => readStorage("seasonStartDate", localDateStr()));
  const [dayOffset, setDayOffset] = useState(() => readStorage("dayOffset", 0));
  const [lastGeneratedDay, setLastGeneratedDay] = useState(() => readStorage("lastGeneratedDay", 0));
  const [lastGeneratedWeek, setLastGeneratedWeek] = useState(() => readStorage("lastGeneratedWeek", 1));

  const [profile, setProfile] = useState(() =>
    readStorage("profile", { goal: "energy", activity: "light", age: "unspecified" })
  );
  const [anchorThemes, setAnchorThemes] = useState(() => readStorage("anchorThemes", ["steps", "water"]));
  const [quickWinReward, setQuickWinReward] = useState(() =>
    readStorage("quickWinReward", QUICK_WIN_PRESETS[0])
  );
  const [claimedQuickWins, setClaimedQuickWins] = useState(() => readStorage("claimedQuickWins", []));
  const [tiers, setTiers] = useState(() =>
    readStorage("tiers", buildTailoredMilestones({ goal: "energy" }, ["steps", "water"]))
  );
  const [points, setPoints] = useState(() => readStorage("points", 0));
  const [dailySet, setDailySet] = useState(() => readStorage("dailySet", []));
  const [allWeekly, setAllWeekly] = useState(() => readStorage("allWeekly", []));
  const [customChallenges, setCustomChallenges] = useState(() => readStorage("customChallenges", []));
  const [activityLog, setActivityLog] = useState(() => readStorage("activityLog", []));
  const [steadyWeekAwarded, setSteadyWeekAwarded] = useState(() => readStorage("steadyWeekAwarded", {}));
  const [outcomeCheckIns, setOutcomeCheckIns] = useState(() => readStorage("outcomeCheckIns", {}));
  const [backupDismissedAtPts, setBackupDismissedAtPts] = useState(() => readStorage("backupDismissedAtPts", 0));

  // UI state
  const [tab, setTab] = useState("today");
  const [onboardingStep, setOnboardingStep] = useState(1);
  const [anchorHint, setAnchorHint] = useState("");
  const [weekTab, setWeekTab] = useState(1);
  const [goalFilter, setGoalFilter] = useState("All");
  const [showTodayWeekly, setShowTodayWeekly] = useState(false);
  const [toast, setToast] = useState(null);
  const [activeModal, setActiveModal] = useState(null);
  const [idbReady, setIdbReady] = useState(false);

  // Coach state
  const [coachInput, setCoachInput] = useState("");
  const [coachReply, setCoachReply] = useState("");
  const [coachSuggestions, setCoachSuggestions] = useState([]);
  const [coachEngine, setCoachEngine] = useState("Smart local coach");
  const [coachLoading, setCoachLoading] = useState(false);
  const [shownSuggestionTitles, setShownSuggestionTitles] = useState([]);
  const [pendingWeeklySwap, setPendingWeeklySwap] = useState(null);
  const [regeneratingGuide, setRegeneratingGuide] = useState(false);

  const toastTimerRef = useRef(null);

  // Google Fonts injection
  useEffect(() => {
    if (!document.getElementById("steady-fonts")) {
      const link = document.createElement("link");
      link.id = "steady-fonts";
      link.rel = "stylesheet";
      link.href =
        "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Manrope:wght@400;500;600;700&display=swap";
      document.head.appendChild(link);
    }
  }, []);

  // Hydrate from IndexedDB if localStorage was cleared
  useEffect(() => {
    let mounted = true;
    (async () => {
      const idbSnap = await readSnapshotFromIDB();
      if (!mounted) return;
      if (!localStorage.getItem(STORAGE_PREFIX + "seasonStarted") && idbSnap?.seasonStarted) {
        setSeasonStarted(Boolean(idbSnap.seasonStarted));
        if (idbSnap.seasonStartDate) setSeasonStartDate(idbSnap.seasonStartDate);
        if (typeof idbSnap.dayOffset === "number") setDayOffset(idbSnap.dayOffset);
        if (typeof idbSnap.lastGeneratedDay === "number") setLastGeneratedDay(idbSnap.lastGeneratedDay);
        if (typeof idbSnap.lastGeneratedWeek === "number") setLastGeneratedWeek(idbSnap.lastGeneratedWeek);
        if (idbSnap.profile) setProfile(idbSnap.profile);
        if (Array.isArray(idbSnap.anchorThemes)) setAnchorThemes(idbSnap.anchorThemes);
        if (idbSnap.quickWinReward) setQuickWinReward(idbSnap.quickWinReward);
        if (Array.isArray(idbSnap.claimedQuickWins)) setClaimedQuickWins(idbSnap.claimedQuickWins);
        if (Array.isArray(idbSnap.tiers)) setTiers(idbSnap.tiers);
        if (typeof idbSnap.points === "number") setPoints(idbSnap.points);
        if (Array.isArray(idbSnap.dailySet)) setDailySet(idbSnap.dailySet);
        if (Array.isArray(idbSnap.allWeekly)) setAllWeekly(idbSnap.allWeekly);
        if (Array.isArray(idbSnap.customChallenges)) setCustomChallenges(idbSnap.customChallenges);
        if (Array.isArray(idbSnap.activityLog)) setActivityLog(idbSnap.activityLog);
        if (idbSnap.steadyWeekAwarded) setSteadyWeekAwarded(idbSnap.steadyWeekAwarded);
        if (idbSnap.outcomeCheckIns) setOutcomeCheckIns(idbSnap.outcomeCheckIns);
      }
      setIdbReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Dual persist to localStorage + IndexedDB
  useEffect(() => {
    writeStorage("darkMode", darkMode);
    writeStorage("seasonStarted", seasonStarted);
    writeStorage("seasonStartDate", seasonStartDate);
    writeStorage("dayOffset", dayOffset);
    writeStorage("lastGeneratedDay", lastGeneratedDay);
    writeStorage("lastGeneratedWeek", lastGeneratedWeek);
    writeStorage("profile", profile);
    writeStorage("anchorThemes", anchorThemes);
    writeStorage("quickWinReward", quickWinReward);
    writeStorage("claimedQuickWins", claimedQuickWins);
    writeStorage("tiers", tiers);
    writeStorage("points", points);
    writeStorage("dailySet", dailySet);
    writeStorage("allWeekly", allWeekly);
    writeStorage("customChallenges", customChallenges);
    writeStorage("activityLog", activityLog);
    writeStorage("steadyWeekAwarded", steadyWeekAwarded);
    writeStorage("outcomeCheckIns", outcomeCheckIns);
    writeStorage("backupDismissedAtPts", backupDismissedAtPts);

    if (idbReady && seasonStarted) {
      writeSnapshotToIDB({
        seasonStarted,
        seasonStartDate,
        dayOffset,
        lastGeneratedDay,
        lastGeneratedWeek,
        profile,
        anchorThemes,
        quickWinReward,
        claimedQuickWins,
        tiers,
        points,
        dailySet,
        allWeekly,
        customChallenges,
        activityLog,
        steadyWeekAwarded,
        outcomeCheckIns
      });
    }
  }, [
    idbReady,
    darkMode,
    seasonStarted,
    seasonStartDate,
    dayOffset,
    lastGeneratedDay,
    lastGeneratedWeek,
    profile,
    anchorThemes,
    quickWinReward,
    claimedQuickWins,
    tiers,
    points,
    dailySet,
    allWeekly,
    customChallenges,
    activityLog,
    steadyWeekAwarded,
    outcomeCheckIns,
    backupDismissedAtPts
  ]);

  const dayIndex = useMemo(
    () => daysBetween(seasonStartDate, localDateStr()) + (dayOffset || 0),
    [seasonStartDate, dayOffset]
  );
  const currentWeek = useMemo(
    () => Math.min(SEASON_WEEKS, Math.floor(dayIndex / 7) + 1),
    [dayIndex]
  );
  const activeDateStr = useMemo(
    () => addDaysToDateStr(seasonStartDate, dayIndex),
    [seasonStartDate, dayIndex]
  );

  const currentWeekPoints = useMemo(() => {
    const startDay = (currentWeek - 1) * 7;
    const endDay = currentWeek * 7 - 1;
    return activityLog
      .filter((e) => e.dayIndex >= startDay && e.dayIndex <= endDay)
      .reduce((sum, e) => sum + (Number(e.points) || 0), 0);
  }, [activityLog, currentWeek]);

  const showToast = useCallback((msg, undoFn = null) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ msg, undoFn });
    toastTimerRef.current = setTimeout(() => setToast(null), 5500);
  }, []);

  // ---------- Generators ----------
  const buildDailySet = useCallback(
    (targetDayIdx, activityLvl, anchorsList, customList) => {
      const themes = getAnchorThemes(activityLvl);
      const { dailyPool } = getCalibratedPools(activityLvl);
      const usedTitles = new Set();
      const result = [];

      (anchorsList || []).slice(0, 2).forEach((themeId, idx) => {
        const theme = themes.find((t) => t.id === themeId);
        if (theme) {
          const pickedVar = theme.variations[(targetDayIdx + idx) % theme.variations.length];
          usedTitles.add(pickedVar.title);
          result.push({
            id: `d-${targetDayIdx}-a${idx}-${Math.random().toString(36).slice(2, 6)}`,
            title: pickedVar.title,
            category: theme.category,
            points: Number(pickedVar.points) || 10,
            linkTag: theme.linkTag,
            isAnchor: true,
            status: "open",
            earnedPoints: 0,
            linkCredits: [],
            activityEntryId: null
          });
        }
      });

      const customDailies = (customList || []).filter((c) => c.freq === "daily");
      const remaining = Math.max(1, 3 - result.length);
      const extras = pickRandom([...dailyPool, ...customDailies], remaining, usedTitles);

      extras.forEach((item, idx) => {
        result.push({
          id: `d-${targetDayIdx}-w${idx}-${Math.random().toString(36).slice(2, 6)}`,
          title: item.title,
          category: item.category,
          points: Number(item.points) || 10,
          linkTag: item.linkTag || null,
          customInfo: item.customInfo || null,
          isAnchor: false,
          status: "open",
          earnedPoints: 0,
          linkCredits: [],
          activityEntryId: null
        });
      });

      return result;
    },
    []
  );

  const buildWeeklySet = useCallback((wkNum, activityLvl, anchorsList, customList) => {
    const themes = getAnchorThemes(activityLvl);
    const { weeklyPool } = getCalibratedPools(activityLvl);
    const usedTitles = new Set();
    const picks = [];

    (anchorsList || []).slice(0, 2).forEach((themeId) => {
      const theme = themes.find((t) => t.id === themeId);
      if (theme) {
        const match = weeklyPool.find((w) => w.linkTag === theme.linkTag && !usedTitles.has(w.title));
        if (match) {
          usedTitles.add(match.title);
          picks.push(match);
        }
      }
    });

    const customWeeklies = (customList || []).filter((c) => c.freq === "weekly");
    const needed = Math.max(0, 4 - picks.length);
    picks.push(...pickRandom([...weeklyPool, ...customWeeklies], needed, usedTitles));

    return picks.slice(0, 4).map((w, idx) => ({
      id: `w-${wkNum}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      title: w.title,
      category: w.category,
      points: Number(w.points) || 25,
      format: w.format || "single",
      target: Number(w.target) || 1,
      step: Number(w.step) || 1,
      linkTag: w.linkTag || null,
      customInfo: w.customInfo || null,
      progress: 0,
      completed: false,
      dismissed: false,
      originWeek: wkNum,
      needsRolloverReview: false,
      isBonus: false,
      creditedDays: []
    }));
  }, []);

  // Calendar rollover sync
  useEffect(() => {
    if (!seasonStarted) return;
    if (dayIndex > lastGeneratedDay || dailySet.length === 0) {
      setDailySet(buildDailySet(dayIndex, profile.activity, anchorThemes, customChallenges));
      setLastGeneratedDay(dayIndex);
    }
    if (currentWeek > lastGeneratedWeek) {
      setAllWeekly((prev) => {
        let updated = prev.map((g) =>
          !g.completed && !g.dismissed && g.originWeek < currentWeek
            ? { ...g, needsRolloverReview: true }
            : g
        );
        for (let wk = lastGeneratedWeek + 1; wk <= currentWeek; wk++) {
          updated = [...updated, ...buildWeeklySet(wk, profile.activity, anchorThemes, customChallenges)];
        }
        return updated;
      });
      setLastGeneratedWeek(currentWeek);
      setWeekTab(currentWeek);
    }
  }, [
    seasonStarted,
    dayIndex,
    currentWeek,
    lastGeneratedDay,
    lastGeneratedWeek,
    dailySet.length,
    profile.activity,
    anchorThemes,
    customChallenges,
    buildDailySet,
    buildWeeklySet
  ]);

  // ---------- Activity Ledger & Steady Week Bonus ----------
  const recordActivity = useCallback(
    (targetDayIdx, targetDateStr, pts, label, category) => {
      const entryId = `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setActivityLog((prev) => {
        const next = [
          ...prev,
          { id: entryId, date: targetDateStr, dayIndex: targetDayIdx, points: pts, label, category }
        ];
        const wk = Math.min(SEASON_WEEKS, Math.floor(targetDayIdx / 7) + 1);
        const startDay = (wk - 1) * 7;
        const endDay = wk * 7 - 1;
        const weekTotal = next
          .filter((e) => e.dayIndex >= startDay && e.dayIndex <= endDay)
          .reduce((sum, e) => sum + (Number(e.points) || 0), 0);

        setSteadyWeekAwarded((awardedMap) => {
          if (!awardedMap[wk] && weekTotal >= STEADY_WEEK_THRESHOLD) {
            setPoints((p) => p + STEADY_WEEK_BONUS);
            showToast(`Steady Week reached (${STEADY_WEEK_THRESHOLD}+ pts) — +${STEADY_WEEK_BONUS} bonus points.`);
            return { ...awardedMap, [wk]: true };
          }
          return awardedMap;
        });
        return next;
      });
      return entryId;
    },
    [showToast]
  );

  const removeActivityById = useCallback((entryId, targetDayIdx) => {
    if (!entryId) return;
    setActivityLog((prev) => {
      const next = prev.filter((e) => e.id !== entryId);
      const wk = Math.min(SEASON_WEEKS, Math.floor(targetDayIdx / 7) + 1);
      const startDay = (wk - 1) * 7;
      const endDay = wk * 7 - 1;
      const weekTotal = next
        .filter((e) => e.dayIndex >= startDay && e.dayIndex <= endDay)
        .reduce((sum, e) => sum + (Number(e.points) || 0), 0);

      setSteadyWeekAwarded((awardedMap) => {
        if (awardedMap[wk] && weekTotal < STEADY_WEEK_THRESHOLD) {
          setPoints((p) => Math.max(0, p - STEADY_WEEK_BONUS));
          const copy = { ...awardedMap };
          delete copy[wk];
          return copy;
        }
        return awardedMap;
      });
      return next;
    });
  }, []);

  // ---------- Daily & Weekly Handlers ----------
  const handleCompleteDaily = useCallback(
    (id, mode = "done") => {
      const item = dailySet.find((d) => d.id === id);
      if (!item || item.status !== "open") return;

      const awarded = mode === "smaller" ? getSmallerWinPoints(item.points) : item.points;
      const credits = [];
      let bonusWeeklyPts = 0;

      if (mode === "done" && item.linkTag) {
        setAllWeekly((prev) =>
          prev.map((w) => {
            if (w.completed || w.dismissed || w.originWeek !== currentWeek || w.linkTag !== item.linkTag) {
              return w;
            }
            const isDayCountFormat = w.format === "xofy" || w.format === "xofynights";
            const creditedDays = Array.isArray(w.creditedDays) ? w.creditedDays : [];
            if (isDayCountFormat && creditedDays.includes(dayIndex)) {
              return w;
            }
            const step = w.format === "total" ? w.step || 15 : 1;
            const nextProg = Math.min(w.target, w.progress + step);
            const actualDelta = nextProg - w.progress;
            if (actualDelta <= 0) return w;

            const completedByThis = nextProg >= w.target;
            if (completedByThis) bonusWeeklyPts += w.points;
            credits.push({
              weeklyId: w.id,
              delta: actualDelta,
              completedByThis,
              points: completedByThis ? w.points : 0,
              dayIndex
            });
            return {
              ...w,
              progress: nextProg,
              completed: completedByThis,
              creditedDays: isDayCountFormat ? [...creditedDays, dayIndex] : creditedDays
            };
          })
        );
      }

      const totalAdded = awarded + bonusWeeklyPts;
      const entryId = recordActivity(
        dayIndex,
        activeDateStr,
        totalAdded,
        `${mode === "smaller" ? "Smaller win: " : ""}${item.title}`,
        item.category
      );

      setDailySet((prev) =>
        prev.map((d) =>
          d.id === id
            ? { ...d, status: mode, earnedPoints: awarded, linkCredits: credits, activityEntryId: entryId }
            : d
        )
      );
      setPoints((p) => p + totalAdded);

      showToast(
        bonusWeeklyPts > 0
          ? `Commitment logged (+${awarded} pts) + weekly goal complete (+${bonusWeeklyPts} pts).`
          : `${mode === "smaller" ? "Smaller win logged" : "Commitment complete"} · +${awarded} pts.`,
        () => handleUndoDaily(id, awarded, credits, entryId, dayIndex)
      );
    },
    [dailySet, currentWeek, dayIndex, activeDateStr, recordActivity, showToast]
  );

  const handleUndoDaily = useCallback(
    (id, awardedPts, credits, entryId, loggedDayIdx) => {
      let weeklyPtsToRevert = 0;
      if (Array.isArray(credits) && credits.length) {
        setAllWeekly((prev) =>
          prev.map((w) => {
            const cr = credits.find((c) => c.weeklyId === w.id);
            if (!cr) return w;
            if (cr.completedByThis && w.completed) weeklyPtsToRevert += cr.points || 0;
            return {
              ...w,
              progress: Math.max(0, w.progress - cr.delta),
              completed: cr.completedByThis ? false : w.completed,
              creditedDays: (w.creditedDays || []).filter((d) => d !== cr.dayIndex)
            };
          })
        );
      }
      setPoints((p) => Math.max(0, p - (awardedPts || 0) - weeklyPtsToRevert));
      removeActivityById(entryId, loggedDayIdx);
      setDailySet((prev) =>
        prev.map((d) =>
          d.id === id
            ? { ...d, status: "open", earnedPoints: 0, linkCredits: [], activityEntryId: null }
            : d
        )
      );
      setToast(null);
    },
    [removeActivityById]
  );

  const handleSwapDaily = useCallback(
    (id) => {
      const { dailyPool } = getCalibratedPools(profile.activity);
      const currentTitles = new Set(dailySet.map((d) => d.title));
      const candidates = [...dailyPool, ...customChallenges.filter((c) => c.freq === "daily")].filter(
        (c) => !currentTitles.has(c.title)
      );
      if (!candidates.length) {
        showToast("No alternate daily ideas available right now.");
        return;
      }
      const replacement = candidates[Math.floor(Math.random() * candidates.length)];
      setDailySet((prev) =>
        prev.map((d) =>
          d.id === id
            ? {
                ...d,
                title: replacement.title,
                category: replacement.category,
                points: Number(replacement.points) || 10,
                linkTag: replacement.linkTag || null,
                customInfo: replacement.customInfo || null,
                isAnchor: false
              }
            : d
        )
      );
      showToast("Swapped for an alternate commitment.");
    },
    [profile.activity, dailySet, customChallenges, showToast]
  );

  const handleIncrementWeekly = useCallback(
    (id) => {
      const w = allWeekly.find((x) => x.id === id);
      if (!w || w.completed || w.dismissed) return;

      const step = w.format === "total" ? w.step || 15 : 1;
      const nextProg = Math.min(w.target, w.progress + step);
      const delta = nextProg - w.progress;
      if (delta <= 0) return;

      const completedNow = nextProg >= w.target;
      const isDayCount = w.format === "xofy" || w.format === "xofynights";
      let entryId = null;

      if (completedNow) {
        entryId = recordActivity(dayIndex, activeDateStr, w.points, w.title, w.category);
        setPoints((p) => p + w.points);
      }

      setAllWeekly((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                progress: nextProg,
                completed: completedNow,
                lastEntryId: entryId || item.lastEntryId,
                creditedDays:
                  isDayCount && !(item.creditedDays || []).includes(dayIndex)
                    ? [...(item.creditedDays || []), dayIndex]
                    : item.creditedDays || []
              }
            : item
        )
      );

      if (completedNow) {
        showToast(`Weekly goal complete · +${w.points} pts.`, () =>
          handleDecrementWeekly(id, delta, true, entryId, dayIndex)
        );
      } else {
        showToast(`Progress logged (${nextProg} of ${w.target}).`, () =>
          handleDecrementWeekly(id, delta, false, null, dayIndex)
        );
      }
    },
    [allWeekly, dayIndex, activeDateStr, recordActivity, showToast]
  );

  const handleDecrementWeekly = useCallback(
    (id, delta, revertPts, entryId, loggedDayIdx) => {
      const w = allWeekly.find((x) => x.id === id);
      if (!w) return;
      if (revertPts && w.completed) {
        setPoints((p) => Math.max(0, p - w.points));
        removeActivityById(entryId || w.lastEntryId, loggedDayIdx);
      }
      setAllWeekly((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                progress: Math.max(0, item.progress - delta),
                completed: false,
                creditedDays: (item.creditedDays || []).filter((d) => d !== loggedDayIdx)
              }
            : item
        )
      );
      setToast(null);
    },
    [allWeekly, removeActivityById]
  );

  const nextTier = tiers.find((tr) => points < tr.points) || tiers[tiers.length - 1];
  const prevThreshold = tiers.filter((tr) => points >= tr.points).pop()?.points || 0;
  const milestonePct =
    points >= nextTier.points
      ? 100
      : Math.min(100, ((points - prevThreshold) / Math.max(1, nextTier.points - prevThreshold)) * 100);

  const handleClaimQuickWin = useCallback(
    (choiceMode = "treat") => {
      const unlocked = Math.floor(points / QUICK_WIN_STEP);
      if (claimedQuickWins.length >= unlocked) return;

      let label = quickWinReward;
      if (choiceMode === "rest") {
        label = "Rest Day Pass (guilt-free recovery day)";
      } else if (choiceMode === "bank") {
        label = `Banked toward ${nextTier.name} (+10 milestone pts)`;
        setPoints((p) => p + 10);
      }

      setClaimedQuickWins((prev) => [
        ...prev,
        {
          number: prev.length + 1,
          reward: label,
          date: activeDateStr,
          pointsAtClaim: points
        }
      ]);
      showToast(
        choiceMode === "bank"
          ? "Banked toward your next milestone (+10 pts)."
          : "Reward logged — enjoy it intentionally."
      );
    },
    [points, claimedQuickWins.length, quickWinReward, nextTier.name, activeDateStr, showToast]
  );

  // ---------- Adaptive Motivation Insights (Incorporating Felt Outcome Check-Ins) ----------
  const seasonInsights = useMemo(() => {
    const recentLogs = activityLog.filter((l) => dayIndex - l.dayIndex <= 2);
    const totalSessions = activityLog.length;
    const movementCount = activityLog.filter(
      (l) => l.category === "movement" || l.category === "workout"
    ).length;
    const hydrationCount = activityLog.filter((l) => l.category === "food").length;
    const recoveryCount = activityLog.filter((l) => l.category === "recovery").length;

    const unlockedTreats = Math.floor(points / QUICK_WIN_STEP);
    const hasUnclaimedTreat = unlockedTreats > claimedQuickWins.length;
    const ptsToTreat = QUICK_WIN_STEP - (points % QUICK_WIN_STEP);
    const latestOutcomeId = outcomeCheckIns[currentWeek] || outcomeCheckIns[currentWeek - 1];
    const latestOutcome = OUTCOME_OPTIONS.find((o) => o.id === latestOutcomeId);

    let mode = "steady";
    let badge = "Steady baseline";
    let headline = "Intentional progress, one commitment at a time.";
    let body =
      totalSessions > 0
        ? `You have logged ${totalSessions} intentional actions (${points} points) so far in Season 1. Focus on today's anchor habits—nothing needs to be rushed.`
        : "Your season is set. Complete even one small commitment today to establish your first concrete point of evidence.";

    if (latestOutcomeId === "heavy") {
      mode = "quiet";
      badge = "Heavy week · Gentle pacing";
      headline = "Protect your baseline, skip the pressure.";
      body = `You noted a heavy week. Use Smaller Wins (+3/+5 pts) or swap high-effort tasks today so your ${totalSessions} logged sessions stay intact without burnout.`;
    } else if (dayIndex >= 2 && recentLogs.length === 0) {
      mode = "quiet";
      badge = "Quiet stretch · Zero penalty";
      headline = "Pick up right where you are.";
      body =
        totalSessions > 0
          ? `A quiet couple of days does not erase the ${totalSessions} commitments and ${points} points you have already built. Take a 5-minute reset today to rebuild traction.`
          : "Starting is the hardest part. Choose the smallest item below or take a 5-minute Smaller Win to get moving.";
    } else if (hasUnclaimedTreat || ptsToTreat <= 15) {
      mode = "proximity";
      badge = hasUnclaimedTreat ? "Reward unlocked" : "Within reach";
      headline = hasUnclaimedTreat
        ? `You've earned "${quickWinReward}".`
        : `${ptsToTreat} points away from your next Quick-Win treat.`;
      body = `You've accumulated ${points} points across ${totalSessions} logged actions.${
        latestOutcome ? ` Your latest check-in notes: ${latestOutcome.summary.toLowerCase()}.` : ""
      }`;
    } else if (currentWeekPoints >= STEADY_WEEK_THRESHOLD || recentLogs.length >= 3) {
      mode = "momentum";
      badge = "Steady momentum";
      headline =
        latestOutcomeId === "better" || latestOutcomeId === "steadier"
          ? "Your habits are showing up in how you feel."
          : "Your consistency is compounding.";
      body = `You've earned ${currentWeekPoints} points this week and logged ${movementCount} movement/training sessions and ${
        hydrationCount + recoveryCount
      } nutrition/recovery actions this season.`;
    }

    return {
      mode,
      badge,
      headline,
      body,
      totalSessions,
      movementCount,
      hydrationCount,
      recoveryCount
    };
  }, [
    activityLog,
    dayIndex,
    points,
    claimedQuickWins.length,
    quickWinReward,
    currentWeekPoints,
    outcomeCheckIns,
    currentWeek
  ]);

  // ---------- Steady Coach Generator ----------
  const handleRunCoach = useCallback(
    async (overrideQuery) => {
      const queryText = (overrideQuery !== undefined ? overrideQuery : coachInput).trim();
      setCoachLoading(true);
      setPendingWeeklySwap(null);

      const activeTitles = new Set([
        ...dailySet.map((d) => d.title),
        ...allWeekly.filter((w) => !w.completed && !w.dismissed).map((w) => w.title)
      ]);
      const excludeSet = new Set([...activeTitles, ...shownSuggestionTitles]);

      const { api, status } = await getOnDeviceLanguageModel();
      if (api) {
        let session = null;
        try {
          session = await api.create({
            temperature: 0.85,
            topK: 40,
            systemPrompt:
              "You are Steady, a calm, grounded personal habit coach. Avoid hype, exclamation marks, or guilt. Return strictly valid JSON with keys: reply (1-2 calm sentences acknowledging the user's context), suggestions (array of 3 distinct objects with keys: title, freq ('daily' or 'weekly'), category ('movement'|'workout'|'food'|'recovery'|'fun'), points (5 for 2-5 min micro-habit, 10 for standard daily, 15 for high-effort session, 25 for weekly), target (1 for daily, 1-5 for weekly), why (2 calm sentences), routine (array of 3 short concrete steps), fallback (1 short 5-minute alternative))."
          });
          const raw = await session.prompt(
            `Goal: ${profile.goal}. Activity level: ${profile.activity}. User context: "${
              queryText || "Steady sustainable habit momentum"
            }". Never repeat any of these titles: ${Array.from(excludeSet).slice(0, 18).join("; ")}. JSON only.`
          );
          const match = raw.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            if (Array.isArray(parsed.suggestions) && parsed.suggestions.length) {
              const formatted = parsed.suggestions.slice(0, 3).map((item, idx) => ({
                id: `sug-${Date.now()}-${idx}`,
                title: String(item.title || "Take a 10-minute reset walk"),
                freq: item.freq === "weekly" ? "weekly" : "daily",
                category: CATEGORY_META[item.category] ? item.category : "recovery",
                points:
                  item.freq === "weekly"
                    ? 25
                    : [5, 10, 15].includes(Number(item.points))
                    ? Number(item.points)
                    : 10,
                format: Number(item.target) > 1 ? "repeated" : "single",
                target: item.freq === "weekly" ? Math.max(1, Math.min(7, Number(item.target) || 1)) : 1,
                customInfo: {
                  why: String(item.why || "Small intentional steps restore ease and reinforce agency."),
                  routine:
                    Array.isArray(item.routine) && item.routine.length
                      ? item.routine.slice(0, 3).map(String)
                      : ["Choose a clear 10-minute window.", "Move slowly with zero pressure.", "Log completion."],
                  fallback: String(item.fallback || "5-minute version: Take 6 slow breaths and stretch gently.")
                }
              }));
              setCoachEngine(status);
              setCoachReply(
                String(
                  parsed.reply ||
                    "Here are three grounded options calibrated to your current pace and context."
                )
              );
              setCoachSuggestions(formatted);
              setShownSuggestionTitles((prev) => [...prev, ...formatted.map((s) => s.title)]);
              setCoachLoading(false);
              return;
            }
          }
        } catch (e) {
        } finally {
          if (session && typeof session.destroy === "function") {
            try {
              session.destroy();
            } catch (e) {}
          }
        }
      }

      const tokens = queryText.toLowerCase().split(/\W+/).filter(Boolean);
      const availablePool = EXPANDED_COACH_BANK.filter((item) => !activeTitles.has(item.title));
      const unseenPool = availablePool.filter((item) => !excludeSet.has(item.title));
      const workingPool = unseenPool.length >= 3 ? unseenPool : availablePool;

      const scored = workingPool
        .map((item) => {
          let score = 0;
          tokens.forEach((tok) => {
            if (item.tags.some((tg) => tg.includes(tok) || tok.includes(tg))) score += 6;
            if (item.title.toLowerCase().includes(tok)) score += 3;
          });
          score += Math.random() * 2.2;
          return { item, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

      const formatted = scored.map(({ item }, idx) => ({
        id: `sug-${Date.now()}-${idx}`,
        title: item.title,
        freq: item.freq,
        category: item.category,
        points: item.points,
        format: item.format || "single",
        target: item.target || 1,
        customInfo: item.customInfo
      }));

      let replyText = "Here are three practical adjustments matched to your current baseline.";
      if (tokens.some((t) => ["back", "stiff", "neck", "shoulder", "desk"].includes(t))) {
        replyText =
          "When your back or posture feels stiff, gentle decompression and short movement breaks work far better than pushing through intensity.";
      } else if (tokens.some((t) => ["tired", "exhausted", "low", "energy", "slump"].includes(t))) {
        replyText =
          "On low-energy days, protect your momentum with restorative resets that give energy back rather than draining it.";
      } else if (tokens.some((t) => ["sleep", "night", "screen", "insomnia"].includes(t))) {
        replyText =
          "Better sleep usually starts 30 minutes before bed by lowering light and cognitive stimulation.";
      }

      setCoachEngine(status);
      setCoachReply(replyText);
      setCoachSuggestions(formatted);
      setShownSuggestionTitles((prev) => {
        const next = [...prev, ...formatted.map((s) => s.title)];
        return next.length >= EXPANDED_COACH_BANK.length ? formatted.map((s) => s.title) : next;
      });
      setCoachLoading(false);
    },
    [coachInput, dailySet, allWeekly, shownSuggestionTitles, profile]
  );

  const handleAddSuggestion = useCallback(
    (sug, forceBonus = false) => {
      if (!sug) return;

      setCustomChallenges((prev) =>
        prev.some((c) => c.title === sug.title)
          ? prev
          : [
              ...prev,
              {
                id: `cust-${Date.now()}`,
                title: sug.title,
                freq: sug.freq,
                category: sug.category,
                points: sug.points,
                target: sug.target || 1,
                customInfo: sug.customInfo
              }
            ]
      );

      if (sug.freq === "daily") {
        setDailySet((prev) => [
          ...prev,
          {
            id: `d-${dayIndex}-coach-${Math.random().toString(36).slice(2, 6)}`,
            title: sug.title,
            category: sug.category,
            points: sug.points,
            linkTag: null,
            customInfo: sug.customInfo,
            isAnchor: false,
            status: "open",
            earnedPoints: 0,
            linkCredits: [],
            activityEntryId: null
          }
        ]);
        setCoachSuggestions((prev) => prev.filter((s) => s.id !== sug.id));
        showToast("Added to Today's commitments.");
        return;
      }

      const activeWeekGoals = allWeekly.filter(
        (w) => w.originWeek === currentWeek && !w.completed && !w.dismissed
      );
      if (activeWeekGoals.length >= 4 && !forceBonus) {
        setPendingWeeklySwap(sug);
        return;
      }

      const tgt = Math.max(1, Number(sug.target) || 1);
      setAllWeekly((prev) => [
        ...prev,
        {
          id: `w-${currentWeek}-coach-${Math.random().toString(36).slice(2, 6)}`,
          title: sug.title,
          category: sug.category,
          points: sug.points,
          format: tgt > 1 ? "repeated" : "single",
          target: tgt,
          step: 1,
          linkTag: null,
          customInfo: sug.customInfo,
          progress: 0,
          completed: false,
          dismissed: false,
          originWeek: currentWeek,
          needsRolloverReview: false,
          isBonus: forceBonus,
          creditedDays: []
        }
      ]);
      setCoachSuggestions((prev) => prev.filter((s) => s.id !== sug.id));
      setPendingWeeklySwap(null);
      showToast(
        forceBonus
          ? `Added as bonus goal (${activeWeekGoals.length + 1} active).`
          : "Added to this week's Goals."
      );
    },
    [dayIndex, allWeekly, currentWeek, showToast]
  );

  const handleSwapWeeklyGoal = useCallback(
    (oldGoalId) => {
      if (!pendingWeeklySwap) return;
      setAllWeekly((prev) =>
        prev.map((w) => (w.id === oldGoalId ? { ...w, dismissed: true } : w))
      );
      const sug = pendingWeeklySwap;
      setPendingWeeklySwap(null);
      handleAddSuggestion(sug, false);
    },
    [pendingWeeklySwap, handleAddSuggestion]
  );

  const handleAddCustomDirect = useCallback(
    async ({ title, freq, category, effortPts, targetCount }) => {
      const cleanTitle = (title || "").trim();
      if (!cleanTitle) {
        showToast("Enter a commitment title first.");
        return;
      }
      const guide = await generateTaskGuideWithAI(cleanTitle, category, profile);
      const sug = {
        id: `custom-${Date.now()}`,
        title: cleanTitle,
        freq,
        category,
        points: freq === "weekly" ? 25 : Number(effortPts) || 10,
        target: freq === "weekly" ? Math.max(1, Math.min(7, Number(targetCount) || 1)) : 1,
        customInfo: guide
      };
      handleAddSuggestion(sug, false);
    },
    [profile, handleAddSuggestion, showToast]
  );

  // ---------- Backup & Calendar Exports (Including File System Access API) ----------
  const buildBackupJsonString = useCallback(() => {
    const payload = {
      app: "steady",
      version: 5,
      exportedAt: new Date().toISOString(),
      data: {
        seasonStarted,
        seasonStartDate,
        dayOffset,
        lastGeneratedDay,
        lastGeneratedWeek,
        profile,
        anchorThemes,
        quickWinReward,
        claimedQuickWins,
        tiers,
        points,
        dailySet,
        allWeekly,
        customChallenges,
        activityLog,
        steadyWeekAwarded,
        outcomeCheckIns
      }
    };
    return JSON.stringify(payload, null, 2);
  }, [
    seasonStarted,
    seasonStartDate,
    dayOffset,
    lastGeneratedDay,
    lastGeneratedWeek,
    profile,
    anchorThemes,
    quickWinReward,
    claimedQuickWins,
    tiers,
    points,
    dailySet,
    allWeekly,
    customChallenges,
    activityLog,
    steadyWeekAwarded,
    outcomeCheckIns
  ]);

  const handleExportJson = useCallback(async () => {
    const jsonText = buildBackupJsonString();
    const filename = `steady-backup-${localDateStr()}.json`;

    if (typeof window !== "undefined" && typeof window.showSaveFilePicker === "function") {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: "Steady JSON Backup", accept: { "application/json": [".json"] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(jsonText);
        await writable.close();
        setBackupDismissedAtPts(points);
        showToast("Backup saved directly to your chosen folder.");
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }

    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setBackupDismissedAtPts(points);
    showToast("Season backup downloaded.");
  }, [buildBackupJsonString, points, showToast]);

  const handleImportJson = useCallback(
    (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const parsed = JSON.parse(ev.target.result);
          if (parsed?.app !== "steady" || !parsed.data) throw new Error("Invalid backup");
          const d = parsed.data;
          setSeasonStarted(Boolean(d.seasonStarted));
          setSeasonStartDate(d.seasonStartDate || localDateStr());
          setDayOffset(Number(d.dayOffset) || 0);
          setLastGeneratedDay(Number(d.lastGeneratedDay) || 0);
          setLastGeneratedWeek(Number(d.lastGeneratedWeek) || 1);
          if (d.profile) setProfile(d.profile);
          if (Array.isArray(d.anchorThemes)) setAnchorThemes(d.anchorThemes);
          if (d.quickWinReward) setQuickWinReward(d.quickWinReward);
          if (Array.isArray(d.claimedQuickWins)) setClaimedQuickWins(d.claimedQuickWins);
          if (Array.isArray(d.tiers)) setTiers(d.tiers);
          setPoints(Number(d.points) || 0);
          if (Array.isArray(d.dailySet)) setDailySet(d.dailySet);
          if (Array.isArray(d.allWeekly)) setAllWeekly(d.allWeekly);
          if (Array.isArray(d.customChallenges)) setCustomChallenges(d.customChallenges);
          if (Array.isArray(d.activityLog)) setActivityLog(d.activityLog);
          if (d.steadyWeekAwarded) setSteadyWeekAwarded(d.steadyWeekAwarded);
          if (d.outcomeCheckIns) setOutcomeCheckIns(d.outcomeCheckIns);
          showToast("Season backup restored.");
        } catch (err) {
          showToast("Could not read that backup file.");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    },
    [showToast]
  );

  const handleDownloadIcs = useCallback(
    (timeStr) => {
      const [hh, mm] = (timeStr || "08:00").split(":");
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, "0");
      const d = String(now.getDate()).padStart(2, "0");
      const dtStart = `${y}${m}${d}T${hh || "08"}${mm || "00"}00`;
      const ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Steady//Personal Agency//EN",
        "BEGIN:VEVENT",
        `UID:steady-checkin-${Date.now()}@steady.local`,
        `DTSTAMP:${dtStart}Z`,
        `DTSTART:${dtStart}`,
        "DURATION:PT10M",
        "RRULE:FREQ=DAILY",
        "SUMMARY:Steady — Daily Check-In",
        "DESCRIPTION:Review your 3 daily commitments and take one intentional step.",
        "END:VEVENT",
        "END:VCALENDAR"
      ].join("\r\n");

      const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "steady-daily-checkin.ics";
      a.click();
      URL.revokeObjectURL(url);
      showToast("Daily calendar reminder (.ics) downloaded.");
    },
    [showToast]
  );

  // ---------- Design Tokens ----------
  const t = darkMode
    ? {
        bg: "#14251F",
        surface: "#203B32",
        surfaceSubtle: "#2C453A",
        text: "#F5F3EB",
        textSub: "#B4C4B8",
        border: "#3B5145",
        navBg: "rgba(20, 37, 31, 0.94)"
      }
    : {
        bg: "#F5F3EB",
        surface: "#FFFFFF",
        surfaceSubtle: "#E9E8DE",
        text: "#203B32",
        textSub: "#52675B",
        border: "#D8DDD2",
        navBg: "rgba(245, 243, 235, 0.94)"
      };

  const primaryBtnStyle = {
    background: "#C9E67E",
    color: "#203B32",
    border: "1px solid rgba(32, 59, 50, 0.14)",
    borderRadius: 12,
    padding: "12px 18px",
    minHeight: 48,
    fontSize: 14,
    fontWeight: 700,
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8
  };

  const secondaryBtnStyle = {
    background: t.surface,
    color: t.text,
    border: `1px solid ${t.border}`,
    borderRadius: 12,
    padding: "10px 14px",
    minHeight: 44,
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6
  };

  const settingsRowStyle = {
    width: "100%",
    textAlign: "left",
    background: t.surface,
    color: t.text,
    border: `1px solid ${t.border}`,
    borderRadius: 14,
    padding: "14px 16px",
    marginBottom: 8,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    cursor: "pointer",
    minHeight: 56
  };

  // ---------- Render: Onboarding ----------
  if (!seasonStarted) {
    const calibratedThemes = getAnchorThemes(profile.activity);
    return (
      <div
        style={{
          minHeight: "100vh",
          background: t.bg,
          color: t.text,
          fontFamily: "'Manrope', -apple-system, sans-serif",
          padding: "20px 20px 64px"
        }}
      >
        <style>{`
          .serif { font-family: 'Instrument Serif', Georgia, serif; font-weight: 400; letter-spacing: -0.01em; }
          .tabular { font-variant-numeric: tabular-nums; }
        `}</style>
        <div style={{ maxWidth: 520, margin: "0 auto" }}>
          <div
            style={{
              position: "relative",
              overflow: "hidden",
              background: "#203B32",
              color: "#F5F3EB",
              borderRadius: 20,
              padding: 22,
              marginBottom: 16
            }}
          >
            <EditorialTrajectoryArtwork opacity={0.28} />
            <div style={{ position: "relative", zIndex: 2 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: "#C9E67E",
                  marginBottom: 8
                }}
              >
                Steady · Season 01
              </div>
              <h1 className="serif" style={{ fontSize: 38, lineHeight: 1.08, margin: "0 0 8px" }}>
                I am not simply tracking my life. I am building it.
              </h1>
              <p style={{ fontSize: 14, color: "#B4C4B8", margin: 0 }}>
                8 weeks of steady, realistic commitments. No broken-streak guilt.
              </p>
            </div>
          </div>

          <div
            style={{
              background: t.surface,
              border: `1px solid ${t.border}`,
              borderRadius: 16,
              padding: 18
            }}
          >
            {onboardingStep === 1 && (
              <div>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
                    color: "#D98257",
                    marginBottom: 6
                  }}
                >
                  Step 1 of 3 · Your Baseline
                </div>
                <h2 className="serif" style={{ fontSize: 30, margin: "0 0 8px" }}>
                  Calibrate your starting pace.
                </h2>
                <p style={{ fontSize: 14, color: t.textSub, margin: "0 0 16px" }}>
                  Your activity baseline scales step targets, workout durations, and effort-weighted points automatically.
                </p>

                <label htmlFor="ob-goal" style={{ display: "block", fontSize: 12, fontWeight: 700, color: t.textSub, marginBottom: 6 }}>
                  Primary focus for this 8-week season
                </label>
                <select
                  id="ob-goal"
                  value={profile.goal}
                  onChange={(e) => {
                    const nextProfile = { ...profile, goal: e.target.value };
                    setProfile(nextProfile);
                    setTiers(buildTailoredMilestones(nextProfile, anchorThemes));
                  }}
                  style={{
                    width: "100%",
                    background: t.surface,
                    color: t.text,
                    border: `1px solid ${t.border}`,
                    borderRadius: 12,
                    padding: "12px 14px",
                    fontSize: 14,
                    minHeight: 46,
                    marginBottom: 12
                  }}
                >
                  {GOAL_OPTIONS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>

                <label htmlFor="ob-activity" style={{ display: "block", fontSize: 12, fontWeight: 700, color: t.textSub, marginBottom: 6 }}>
                  Current activity baseline
                </label>
                <select
                  id="ob-activity"
                  value={profile.activity}
                  onChange={(e) => setProfile({ ...profile, activity: e.target.value })}
                  style={{
                    width: "100%",
                    background: t.surface,
                    color: t.text,
                    border: `1px solid ${t.border}`,
                    borderRadius: 12,
                    padding: "12px 14px",
                    fontSize: 14,
                    minHeight: 46,
                    marginBottom: 12
                  }}
                >
                  {ACTIVITY_OPTIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>

                <label htmlFor="ob-age" style={{ display: "block", fontSize: 12, fontWeight: 700, color: t.textSub, marginBottom: 6 }}>
                  Age range (optional)
                </label>
                <select
                  id="ob-age"
                  value={profile.age}
                  onChange={(e) => setProfile({ ...profile, age: e.target.value })}
                  style={{
                    width: "100%",
                    background: t.surface,
                    color: t.text,
                    border: `1px solid ${t.border}`,
                    borderRadius: 12,
                    padding: "12px 14px",
                    fontSize: 14,
                    minHeight: 46,
                    marginBottom: 18
                  }}
                >
                  {AGE_OPTIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setOnboardingStep(2)}
                  style={{ ...primaryBtnStyle, width: "100%" }}
                >
                  Continue to anchors
                </button>
              </div>
            )}

            {onboardingStep === 2 && (
              <div>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
                    color: "#D98257",
                    marginBottom: 6
                  }}
                >
                  Step 2 of 3 · Anchor Habit Themes
                </div>
                <h2 className="serif" style={{ fontSize: 30, margin: "0 0 8px" }}>
                  Pick 1 or 2 anchor themes.
                </h2>
                <p style={{ fontSize: 14, color: t.textSub, margin: "0 0 12px" }}>
                  Anchors rotate varied daily expressions calibrated to your effort tier (5 / 10 / 15 pts).
                </p>

                {anchorHint && (
                  <div style={{ fontSize: 12, color: "#D98257", fontWeight: 600, marginBottom: 10 }}>
                    {anchorHint}
                  </div>
                )}

                {calibratedThemes.map((theme) => {
                  const selected = anchorThemes.includes(theme.id);
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => {
                        if (selected) {
                          if (anchorThemes.length <= 1) {
                            setAnchorHint("Keep at least 1 anchor theme selected.");
                            return;
                          }
                          setAnchorHint("");
                          setAnchorThemes(anchorThemes.filter((x) => x !== theme.id));
                        } else if (anchorThemes.length >= 2) {
                          setAnchorHint("Replaced your oldest selection (maximum 2 anchors).");
                          setAnchorThemes([anchorThemes[1], theme.id]);
                        } else {
                          setAnchorHint("");
                          setAnchorThemes([...anchorThemes, theme.id]);
                        }
                      }}
                      style={{
                        ...settingsRowStyle,
                        borderColor: selected ? "#203B32" : t.border,
                        background: selected ? "rgba(201, 230, 126, 0.22)" : t.surface
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{theme.label}</div>
                        <div style={{ fontSize: 12, color: t.textSub, marginTop: 2 }}>{theme.desc}</div>
                      </div>
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          padding: "4px 8px",
                          borderRadius: 6,
                          background: selected ? "#C9E67E" : t.surfaceSubtle,
                          color: "#203B32"
                        }}
                      >
                        {selected ? "Selected" : "Select"}
                      </span>
                    </button>
                  );
                })}

                <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                  <button type="button" onClick={() => setOnboardingStep(1)} style={secondaryBtnStyle}>
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTiers(buildTailoredMilestones(profile, anchorThemes));
                      setOnboardingStep(3);
                    }}
                    style={{ ...primaryBtnStyle, flex: 1 }}
                  >
                    Continue to rewards
                  </button>
                </div>
              </div>
            )}

            {onboardingStep === 3 && (
              <div>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
                    color: "#D98257",
                    marginBottom: 6
                  }}
                >
                  Step 3 of 3 · Guardrailed Rewards
                </div>
                <h2 className="serif" style={{ fontSize: 30, margin: "0 0 8px" }}>
                  Choose treats worth earning.
                </h2>
                <p style={{ fontSize: 14, color: t.textSub, margin: "0 0 14px" }}>
                  Pick something you wouldn&apos;t automatically give yourself today. Every <strong>75 points</strong> lets you claim it, take a <strong>Rest Day Pass</strong>, or bank +10 pts toward your next milestone.
                </p>

                <label htmlFor="ob-qw" style={{ display: "block", fontSize: 12, fontWeight: 700, color: t.textSub, marginBottom: 6 }}>
                  Intentional Quick-Win Treat (every 75 pts)
                </label>
                <input
                  id="ob-qw"
                  value={quickWinReward}
                  onChange={(e) => setQuickWinReward(e.target.value)}
                  style={{
                    width: "100%",
                    background: t.surface,
                    color: t.text,
                    border: `1px solid ${t.border}`,
                    borderRadius: 12,
                    padding: "12px 14px",
                    fontSize: 14,
                    minHeight: 46,
                    marginBottom: 8
                  }}
                />
                <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8, marginBottom: 10 }}>
                  {QUICK_WIN_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuickWinReward(preset)}
                      style={{
                        border: `1px solid ${t.border}`,
                        background: t.surfaceSubtle,
                        color: t.text,
                        borderRadius: 8,
                        padding: "6px 10px",
                        fontSize: 12,
                        fontWeight: 600,
                        whiteSpace: "nowrap",
                        cursor: "pointer"
                      }}
                    >
                      {preset.slice(0, 24)}…
                    </button>
                  ))}
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: t.textSub }}>
                    Season Milestones (250 / 550 / 900 pts)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const altSets = [
                        buildTailoredMilestones(profile, anchorThemes),
                        [
                          { name: "Steady Start", points: 250, reward: "Favourite weekend coffee & unhurried walk" },
                          { name: "Mid-Season Momentum", points: 550, reward: "New gear or book aligned with your anchor habit" },
                          { name: "Season Finale", points: 900, reward: "Planned day trip or restorative experience" }
                        ],
                        [
                          { name: "Steady Start", points: 250, reward: "Guilt-free evening off with your favourite meal" },
                          { name: "Mid-Season Momentum", points: 550, reward: "Sauna, massage, or live event ticket" },
                          { name: "Season Finale", points: 900, reward: "Meaningful personal purchase you have planned" }
                        ]
                      ];
                      const pick = altSets[Math.floor(Math.random() * altSets.length)];
                      setTiers((prev) => prev.map((tier, idx) => ({ ...tier, reward: pick[idx]?.reward || tier.reward })));
                    }}
                    style={{
                      background: "transparent",
                      border: `1px solid ${t.border}`,
                      borderRadius: 8,
                      padding: "6px 10px",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5
                    }}
                  >
                    <IconSpark /> Refresh ideas
                  </button>
                </div>

                {tiers.map((tier, idx) => (
                  <div
                    key={tier.name}
                    style={{
                      border: `1px solid ${t.border}`,
                      borderRadius: 12,
                      padding: 12,
                      marginBottom: 8
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#D98257", marginBottom: 4 }}>
                      {tier.name} · {tier.points} pts
                    </div>
                    <input
                      value={tier.reward}
                      aria-label={`${tier.name} reward`}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTiers((prev) => prev.map((item, i) => (i === idx ? { ...item, reward: val } : item)));
                      }}
                      style={{
                        width: "100%",
                        background: t.surface,
                        color: t.text,
                        border: `1px solid ${t.border}`,
                        borderRadius: 10,
                        padding: "10px 12px",
                        fontSize: 13
                      }}
                    />
                  </div>
                ))}

                <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                  <button type="button" onClick={() => setOnboardingStep(2)} style={secondaryBtnStyle}>
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const today = localDateStr();
                      setSeasonStarted(true);
                      setSeasonStartDate(today);
                      setDayOffset(0);
                      setLastGeneratedDay(0);
                      setLastGeneratedWeek(1);
                      setDailySet(buildDailySet(0, profile.activity, anchorThemes, customChallenges));
                      setAllWeekly(buildWeeklySet(1, profile.activity, anchorThemes, customChallenges));
                      if (navigator.storage && navigator.storage.persist) {
                        navigator.storage.persist().catch(() => {});
                      }
                      showToast("Season 1 has begun.");
                    }}
                    style={{ ...primaryBtnStyle, flex: 1 }}
                  >
                    Begin Season 1
                  </button>
                </div>
              </div>
            )}
          </div>

          <div style={{ textAlign: "center", marginTop: 16 }}>
            <label
              style={{
                border: `1px solid ${t.border}`,
                borderRadius: 10,
                padding: "8px 14px",
                fontSize: 12,
                fontWeight: 600,
                color: t.textSub,
                cursor: "pointer",
                display: "inline-block"
              }}
            >
              Restore from JSON backup
              <input type="file" accept=".json,application/json" onChange={handleImportJson} style={{ display: "none" }} />
            </label>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Computed View Values ----------
  const unlockedTreats = Math.floor(points / QUICK_WIN_STEP);
  const unclaimedTreats = Math.max(0, unlockedTreats - claimedQuickWins.length);

  // Show gentle backup nudge at 75 pts or 250+ pts if not backed up since that threshold
  const showBackupNudge =
    (points >= 75 && backupDismissedAtPts < 75) ||
    (points >= 250 && backupDismissedAtPts < 250);

  const currentWeekActiveGoals = allWeekly.filter(
    (w) => !w.completed && !w.dismissed && w.originWeek === currentWeek
  );

  const currentWeekOutcome = outcomeCheckIns[currentWeek] || "";

  // ---------- Render: Active App ----------
  return (
    <div
      style={{
        minHeight: "100vh",
        background: t.bg,
        color: t.text,
        fontFamily: "'Manrope', -apple-system, sans-serif",
        transition: "background-color 0.2s ease, color 0.2s ease"
      }}
    >
      <style>{`
        .serif { font-family: 'Instrument Serif', Georgia, serif; font-weight: 400; letter-spacing: -0.01em; }
        .tabular { font-variant-numeric: tabular-nums; }
        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after { transition: none !important; animation: none !important; }
        }
      `}</style>

      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            top: 14,
            left: "50%",
            transform: "translateX(-50%)",
            background: "#203B32",
            color: "#F5F3EB",
            border: "1px solid rgba(201, 230, 126, 0.35)",
            borderRadius: 12,
            padding: "10px 16px",
            fontSize: 13,
            fontWeight: 600,
            zIndex: 60,
            display: "flex",
            alignItems: "center",
            gap: 12,
            maxWidth: "92vw"
          }}
        >
          <span>{toast.msg}</span>
          {toast.undoFn && (
            <button
              type="button"
              onClick={toast.undoFn}
              style={{
                background: "#C9E67E",
                color: "#203B32",
                border: "none",
                borderRadius: 8,
                padding: "5px 10px",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}

      <div style={{ maxWidth: 520, margin: "0 auto", padding: "14px 20px 104px" }}>
        {/* Persistent Header */}
        <header
          style={{
            position: "sticky",
            top: 10,
            zIndex: 20,
            background: t.surface,
            border: `1px solid ${t.border}`,
            borderRadius: 16,
            padding: "12px 16px",
            marginBottom: 18
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 15 }}>
              <span
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 6,
                  background: "#203B32",
                  color: "#C9E67E",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <path d="M3 15c3 0 3-6 6-6s3 6 6 6 3-6 6-6" />
                </svg>
              </span>
              <span>Steady</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span
                className="tabular"
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: t.textSub,
                  background: t.surfaceSubtle,
                  padding: "3px 8px",
                  borderRadius: 8
                }}
              >
                Week {currentWeek}/{SEASON_WEEKS}
              </span>
              <span
                className="tabular"
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  background: "#203B32",
                  color: "#C9E67E",
                  padding: "3px 9px",
                  borderRadius: 8
                }}
              >
                {points} pts
              </span>
            </div>
          </div>

          <div
            style={{
              width: "100%",
              height: 6,
              background: t.surfaceSubtle,
              borderRadius: 999,
              overflow: "hidden"
            }}
          >
            <div
              style={{
                width: `${milestonePct}%`,
                height: "100%",
                background: "#C9E67E",
                transition: "width 0.45s ease"
              }}
            />
          </div>

          <div
            className="tabular"
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 11,
              color: t.textSub,
              marginTop: 6
            }}
          >
            <span>
              Steady Week: {Math.min(STEADY_WEEK_THRESHOLD, currentWeekPoints)}/{STEADY_WEEK_THRESHOLD} pts
              {steadyWeekAwarded[currentWeek] ? " (Bonus earned)" : ""}
            </span>
            <span>Next treat: {QUICK_WIN_STEP - (points % QUICK_WIN_STEP)} pts</span>
          </div>
        </header>

        {/* ================= TODAY SCREEN ================= */}
        {tab === "today" && (
          <main>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 14 }}>
              <div>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
                    color: t.textSub
                  }}
                >
                  {formatDisplayDate(activeDateStr)} · Day {dayIndex + 1}
                </div>
                <h1 className="serif" style={{ fontSize: 32, lineHeight: 1.15, margin: "4px 0 0" }}>
                  Today
                </h1>
              </div>
              <div className="tabular" style={{ textAlign: "right" }}>
                <div style={{ fontSize: 24, fontWeight: 700, lineHeight: 1 }}>
                  {dailySet.filter((d) => d.status !== "open").length}/{dailySet.length || 3}
                </div>
                <div style={{ fontSize: 11, color: t.textSub }}>logged today</div>
              </div>
            </div>

            {/* Level-3 Deep Forest Adaptive Motivation Panel */}
            <section
              style={{
                position: "relative",
                overflow: "hidden",
                background: "#203B32",
                color: "#F5F3EB",
                border: "1px solid rgba(201, 230, 126, 0.22)",
                borderRadius: 20,
                padding: 20,
                marginBottom: 16
              }}
            >
              <EditorialTrajectoryArtwork opacity={0.18} />
              <div style={{ position: "relative", zIndex: 2 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
                    color: seasonInsights.mode === "quiet" ? "#D98257" : "#C9E67E",
                    marginBottom: 6
                  }}
                >
                  {seasonInsights.badge}
                </div>
                <h2 className="serif" style={{ fontSize: 26, lineHeight: 1.18, margin: "0 0 8px" }}>
                  {seasonInsights.headline}
                </h2>
                <p style={{ fontSize: 13, lineHeight: 1.5, color: "#B4C4B8", margin: "0 0 14px" }}>
                  {seasonInsights.body}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal({ type: "coach" });
                    setPendingWeeklySwap(null);
                    if (coachSuggestions.length === 0) handleRunCoach("");
                  }}
                  style={{ ...primaryBtnStyle, minHeight: 42, padding: "9px 14px", fontSize: 13 }}
                >
                  <IconSpark /> Open Steady Coach
                </button>
              </div>
            </section>

            {/* Guardrailed Quick-Win Claimable Banner */}
            {unclaimedTreats > 0 && (
              <div
                style={{
                  background: "rgba(217, 130, 87, 0.14)",
                  border: "1px solid #D98257",
                  borderRadius: 16,
                  padding: 16,
                  marginBottom: 14
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
                    color: "#D98257",
                    marginBottom: 4
                  }}
                >
                  Quick-Win Reward Ready ({unclaimedTreats} available)
                </div>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{quickWinReward}</div>
                <p style={{ fontSize: 12, color: t.textSub, margin: "0 0 12px" }}>
                  Claim your chosen treat, take a guilt-free Rest Day Pass, or bank +10 pts toward {nextTier.name}.
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <button type="button" onClick={() => handleClaimQuickWin("treat")} style={primaryBtnStyle}>
                    I took my treat
                  </button>
                  <button type="button" onClick={() => handleClaimQuickWin("rest")} style={secondaryBtnStyle}>
                    Rest Day Pass
                  </button>
                  <button type="button" onClick={() => handleClaimQuickWin("bank")} style={secondaryBtnStyle}>
                    Bank +10 pts
                  </button>
                </div>
              </div>
            )}

            {/* Milestone-Triggered Backup Nudge */}
            {showBackupNudge && (
              <div
                style={{
                  background: t.surfaceSubtle,
                  border: `1px solid ${t.border}`,
                  borderRadius: 14,
                  padding: "12px 14px",
                  marginBottom: 14,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                  <IconShield />
                  <span>You&apos;ve built {points} pts of evidence. Save a portable backup?</span>
                </div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    style={{
                      background: "#C9E67E",
                      color: "#203B32",
                      border: "none",
                      borderRadius: 8,
                      padding: "6px 10px",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setBackupDismissedAtPts(points)}
                    style={{
                      background: "transparent",
                      border: `1px solid ${t.border}`,
                      borderRadius: 8,
                      padding: "6px 8px",
                      fontSize: 12,
                      cursor: "pointer"
                    }}
                  >
                    Later
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "18px 0 10px" }}>
              <span style={{ fontSize: 17, fontWeight: 700 }}>Today&apos;s commitments</span>
              <span style={{ fontSize: 12, color: t.textSub }}>Effort-weighted (5 / 10 / 15 pts)</span>
            </div>

            {dailySet.map((d) => {
              const isDone = d.status !== "open";
              const cat = CATEGORY_META[d.category] || CATEGORY_META.movement;
              const smallerPts = getSmallerWinPoints(d.points);
              const linkedGoal = d.linkTag
                ? currentWeekActiveGoals.find((w) => w.linkTag === d.linkTag)
                : null;

              return (
                <article
                  key={d.id}
                  style={{
                    background: isDone ? "rgba(201, 230, 126, 0.14)" : t.surface,
                    border: `1px solid ${isDone ? "#387A58" : t.border}`,
                    borderRadius: 16,
                    padding: 16,
                    marginBottom: 10
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          fontSize: 11,
                          fontWeight: 600,
                          color: t.textSub,
                          background: t.surfaceSubtle,
                          padding: "3px 8px",
                          borderRadius: 6,
                          marginBottom: 6
                        }}
                      >
                        <span style={{ width: 7, height: 7, borderRadius: "50%", background: cat.color }} />
                        {cat.label}
                        {d.isAnchor ? " · Anchor" : ""}
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.35 }}>{d.title}</div>
                      <div className="tabular" style={{ fontSize: 12, color: t.textSub, marginTop: 3 }}>
                        {isDone
                          ? `${d.status === "smaller" ? "Smaller win logged" : "Completed"} · +${d.earnedPoints} pts`
                          : `${getEffortTierLabel(d.points)} · or +${smallerPts} pts Smaller Win`}
                      </div>

                      {linkedGoal && !isDone && (
                        <div
                          style={{
                            display: "inline-block",
                            marginTop: 6,
                            fontSize: 11,
                            fontWeight: 600,
                            color: "#387A58",
                            background: "rgba(56, 122, 88, 0.1)",
                            padding: "2px 8px",
                            borderRadius: 6
                          }}
                        >
                          Counts toward: {linkedGoal.title} ({linkedGoal.progress}/{linkedGoal.target})
                        </div>
                      )}
                    </div>

                    <div style={{ display: "flex", gap: 6 }}>
                      {!isDone && (
                        <button
                          type="button"
                          onClick={() => handleSwapDaily(d.id)}
                          aria-label={`Swap ${d.title}`}
                          title="Swap commitment"
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 8,
                            border: `1px solid ${t.border}`,
                            background: t.surfaceSubtle,
                            color: t.textSub,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer"
                          }}
                        >
                          <IconSwap />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveModal({ type: "info", payload: { kind: "daily", id: d.id } })}
                        aria-label={`Explanation and routine for ${d.title}`}
                        title="Why & starter routine"
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          border: `1px solid ${t.border}`,
                          background: t.surfaceSubtle,
                          color: t.textSub,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer"
                        }}
                      >
                        <IconInfo />
                      </button>
                    </div>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                    {isDone ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleUndoDaily(d.id, d.earnedPoints, d.linkCredits, d.activityEntryId, dayIndex)
                        }
                        style={secondaryBtnStyle}
                      >
                        <IconCheck /> Undo
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleCompleteDaily(d.id, "done")}
                          style={{ ...primaryBtnStyle, flex: 1 }}
                        >
                          Complete (+{d.points})
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCompleteDaily(d.id, "smaller")}
                          style={secondaryBtnStyle}
                        >
                          Smaller win (+{smallerPts})
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}

            {/* Optional 1-Tap Weekly Outcome Check-In */}
            <div
              style={{
                background: t.surface,
                border: `1px solid ${t.border}`,
                borderRadius: 16,
                padding: 16,
                marginTop: 16,
                marginBottom: 12
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: "#D98257",
                  marginBottom: 4
                }}
              >
                Week {currentWeek} Outcome Check-In (Optional)
              </div>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>
                How are your energy &amp; physical ease compared to Week 1?
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                {OUTCOME_OPTIONS.map((opt) => {
                  const selected = currentWeekOutcome === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setOutcomeCheckIns((prev) => ({ ...prev, [currentWeek]: opt.id }));
                        showToast("Weekly check-in logged.");
                      }}
                      style={{
                        border: `1px solid ${selected ? "#203B32" : t.border}`,
                        background: selected ? "rgba(201, 230, 126, 0.25)" : t.surfaceSubtle,
                        color: t.text,
                        borderRadius: 10,
                        padding: "9px 10px",
                        fontSize: 12,
                        fontWeight: selected ? 700 : 600,
                        textAlign: "left",
                        cursor: "pointer"
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Week X Momentum (Collapsed by default so Today stays calm) */}
            {currentWeekActiveGoals.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <button
                  type="button"
                  onClick={() => setShowTodayWeekly((prev) => !prev)}
                  style={{
                    width: "100%",
                    background: t.surfaceSubtle,
                    border: `1px solid ${t.border}`,
                    borderRadius: 12,
                    padding: "11px 14px",
                    fontSize: 13,
                    fontWeight: 600,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    cursor: "pointer"
                  }}
                >
                  <span>
                    {showTodayWeekly ? "Hide" : "Show"} Week {currentWeek} goals ({currentWeekActiveGoals.length} active)
                  </span>
                  <span>{showTodayWeekly ? "▴" : "▾"}</span>
                </button>

                {showTodayWeekly && (
                  <div style={{ marginTop: 10 }}>
                    {currentWeekActiveGoals.slice(0, 2).map((w) => (
                      <div
                        key={w.id}
                        style={{
                          background: t.surface,
                          border: `1px solid ${t.border}`,
                          borderRadius: 14,
                          padding: 14,
                          marginBottom: 8,
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 10
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>{w.title}</div>
                          <div className="tabular" style={{ fontSize: 12, color: t.textSub, marginTop: 2 }}>
                            {w.progress} of {w.target}
                            {w.format === "total" ? " min" : ""} · +{w.points} pts
                          </div>
                        </div>
                        <button type="button" onClick={() => handleIncrementWeekly(w.id)} style={secondaryBtnStyle}>
                          + Log
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </main>
        )}

        {/* ================= PROGRESS SCREEN ================= */}
        {tab === "progress" && (
          <main>
            <h1 className="serif" style={{ fontSize: 32, lineHeight: 1.15, margin: "4px 0 6px" }}>
              Progress
            </h1>
            <p style={{ fontSize: 13, color: t.textSub, margin: "0 0 16px" }}>
              Accumulated evidence across Season 1 · {Math.max(0, SEASON_WEEKS * 7 - dayIndex)} days remaining
            </p>

            <div
              style={{
                position: "relative",
                overflow: "hidden",
                background: "#203B32",
                color: "#F5F3EB",
                borderRadius: 20,
                padding: 20,
                marginBottom: 16
              }}
            >
              <EditorialTrajectoryArtwork opacity={0.85} />
              <div style={{ position: "relative", zIndex: 2 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
                    color: "#C9E67E"
                  }}
                >
                  Season 01 Total
                </div>
                <div className="tabular" style={{ fontSize: 52, fontWeight: 700, lineHeight: 1.05, margin: "4px 0" }}>
                  {points} <span style={{ fontSize: 18, fontWeight: 500, color: "#B4C4B8" }}>pts</span>
                </div>
                <div style={{ fontSize: 13 }}>
                  Week {currentWeek} of {SEASON_WEEKS} · {seasonInsights.totalSessions} intentional actions logged
                </div>
              </div>
            </div>

            {/* 7-Day Consistency Chart */}
            <div
              style={{
                background: t.surface,
                border: `1px solid ${t.border}`,
                borderRadius: 16,
                padding: 16,
                marginBottom: 14
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>Last 7 days consistency</span>
                <span className="tabular" style={{ fontSize: 12, color: t.textSub }}>
                  Steady Week: {STEADY_WEEK_THRESHOLD} pts
                </span>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(7, 1fr)",
                  gap: 8,
                  alignItems: "end",
                  height: 86,
                  marginTop: 12
                }}
              >
                {[6, 5, 4, 3, 2, 1, 0].map((offset) => {
                  const targetDay = dayIndex - offset;
                  const targetDate = addDaysToDateStr(seasonStartDate, targetDay);
                  const pts =
                    targetDay < 0
                      ? 0
                      : activityLog
                          .filter((l) => l.dayIndex === targetDay)
                          .reduce((s, l) => s + (Number(l.points) || 0), 0);
                  const pct = Math.min(100, Math.max(12, Math.round((pts / 40) * 100)));
                  return (
                    <div
                      key={offset}
                      title={`${formatDisplayDate(targetDate)}: ${pts} pts`}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 6,
                        height: "100%",
                        justifyContent: "flex-end"
                      }}
                    >
                      <div
                        style={{
                          width: "100%",
                          height: `${pts > 0 ? pct : 12}%`,
                          borderRadius: 6,
                          background: pts > 0 ? "#C9E67E" : t.surfaceSubtle,
                          outline: offset === 0 ? "2px solid #D98257" : "none",
                          outlineOffset: 1
                        }}
                      />
                      <span style={{ fontSize: 11, fontWeight: 600, color: t.textSub }}>
                        {getWeekdayNarrow(targetDate)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ fontSize: 17, fontWeight: 700, margin: "18px 0 10px" }}>What your effort amounts to</div>
            <div
              style={{
                background: t.surface,
                border: `1px solid ${t.border}`,
                borderRadius: 16,
                padding: 16,
                marginBottom: 14,
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 10,
                textAlign: "center"
              }}
            >
              <div style={{ background: t.surfaceSubtle, padding: "12px 8px", borderRadius: 12 }}>
                <div className="tabular" style={{ fontSize: 22, fontWeight: 700 }}>
                  {seasonInsights.movementCount}
                </div>
                <div style={{ fontSize: 11, color: t.textSub }}>Movement &amp; training</div>
              </div>
              <div style={{ background: t.surfaceSubtle, padding: "12px 8px", borderRadius: 12 }}>
                <div className="tabular" style={{ fontSize: 22, fontWeight: 700 }}>
                  {seasonInsights.hydrationCount}
                </div>
                <div style={{ fontSize: 11, color: t.textSub }}>Hydration &amp; fuel</div>
              </div>
              <div style={{ background: t.surfaceSubtle, padding: "12px 8px", borderRadius: 12 }}>
                <div className="tabular" style={{ fontSize: 22, fontWeight: 700 }}>
                  {seasonInsights.recoveryCount}
                </div>
                <div style={{ fontSize: 11, color: t.textSub }}>Sleep &amp; mobility</div>
              </div>
            </div>

            {/* Felt Outcome History (Connecting Inputs to Results) */}
            {Object.keys(outcomeCheckIns).length > 0 && (
              <>
                <div style={{ fontSize: 17, fontWeight: 700, margin: "18px 0 10px" }}>
                  Felt outcome check-ins
                </div>
                <div
                  style={{
                    background: t.surface,
                    border: `1px solid ${t.border}`,
                    borderRadius: 16,
                    padding: 14,
                    marginBottom: 14
                  }}
                >
                  {Object.entries(outcomeCheckIns)
                    .sort((a, b) => Number(b[0]) - Number(a[0]))
                    .map(([wkKey, val]) => {
                      const opt = OUTCOME_OPTIONS.find((o) => o.id === val);
                      return (
                        <div
                          key={wkKey}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            fontSize: 13,
                            padding: "6px 0",
                            borderBottom: `1px solid ${t.border}`
                          }}
                        >
                          <span style={{ fontWeight: 700 }}>Week {wkKey}</span>
                          <span style={{ color: t.textSub }}>{opt?.label || val}</span>
                        </div>
                      );
                    })}
                </div>
              </>
            )}

            <div style={{ fontSize: 17, fontWeight: 700, margin: "18px 0 10px" }}>Season milestones</div>
            {tiers.map((tier) => {
              const reached = points >= tier.points;
              const pct = Math.min(100, Math.round((points / tier.points) * 100));
              return (
                <div
                  key={tier.name}
                  style={{
                    background: t.surface,
                    border: `1px solid ${reached ? "#D98257" : t.border}`,
                    borderRadius: 16,
                    padding: 16,
                    marginBottom: 10
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <span style={{ fontWeight: 700, fontSize: 15 }}>{tier.name}</span>
                    <span
                      className="tabular"
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: reached ? "#D98257" : t.textSub
                      }}
                    >
                      {reached ? "Reached" : `${tier.points} pts`}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: t.textSub, marginBottom: 8 }}>{tier.reward}</div>
                  <div
                    style={{
                      width: "100%",
                      height: 6,
                      background: t.surfaceSubtle,
                      borderRadius: 999,
                      overflow: "hidden"
                    }}
                  >
                    <div
                      style={{
                        width: `${pct}%`,
                        height: "100%",
                        background: reached ? "#D98257" : "#C9E67E"
                      }}
                    />
                  </div>
                </div>
              );
            })}

            {claimedQuickWins.length > 0 && (
              <>
                <div style={{ fontSize: 17, fontWeight: 700, margin: "18px 0 10px" }}>
                  Claimed quick-win treats ({claimedQuickWins.length})
                </div>
                <div
                  style={{
                    background: t.surfaceSubtle,
                    border: `1px solid ${t.border}`,
                    borderRadius: 16,
                    padding: 14,
                    marginBottom: 12
                  }}
                >
                  {claimedQuickWins
                    .slice()
                    .reverse()
                    .map((c) => (
                      <div
                        key={c.number}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: 13,
                          padding: "6px 0",
                          borderBottom: `1px solid ${t.border}`
                        }}
                      >
                        <span>
                          #{c.number} · {c.reward}
                        </span>
                        <span className="tabular" style={{ color: t.textSub }}>
                          {c.date}
                        </span>
                      </div>
                    ))}
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                const text = `Steady — Week ${currentWeek} of ${SEASON_WEEKS}: ${points} pts across ${activityLog.length} intentional commitments.`;
                if (navigator.share) {
                  navigator.share({ title: "Steady Progress", text }).catch(() => {});
                } else if (navigator.clipboard) {
                  navigator.clipboard.writeText(text).then(() => showToast("Progress summary copied to clipboard."));
                }
              }}
              style={{ ...secondaryBtnStyle, width: "100%", marginTop: 8 }}
            >
              Share season summary
            </button>
          </main>
        )}

        {/* ================= GOALS SCREEN ================= */}
        {tab === "goals" &&
          (() => {
            const selectedWk = Math.min(currentWeek, weekTab || currentWeek);
            const weeksList = Array.from({ length: currentWeek }, (_, i) => i + 1);
            const rolloverPending = allWeekly.filter(
              (w) => w.needsRolloverReview && !w.completed && !w.dismissed
            );
            const weekItems = allWeekly.filter((w) => w.originWeek === selectedWk && !w.dismissed);
            const filtered =
              goalFilter === "All"
                ? weekItems
                : weekItems.filter((w) => (CATEGORY_META[w.category]?.label || "") === goalFilter);
            const active = filtered.filter((w) => !w.completed);
            const completed = filtered.filter((w) => w.completed);
            const cats = ["All", ...Object.values(CATEGORY_META).map((c) => c.label)];

            return (
              <main>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 12 }}>
                  <div>
                    <h1 className="serif" style={{ fontSize: 32, lineHeight: 1.15, margin: "4px 0 4px" }}>
                      Goals
                    </h1>
                    <div style={{ fontSize: 13, color: t.textSub }}>
                      Bounded 4-goal weekly focus · No backlog guilt
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal({ type: "coach" });
                      setPendingWeeklySwap(null);
                      if (coachSuggestions.length === 0) handleRunCoach("");
                    }}
                    style={{
                      background: "transparent",
                      border: `1px solid ${t.border}`,
                      borderRadius: 10,
                      padding: "8px 12px",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6
                    }}
                  >
                    <IconSpark /> Add goal
                  </button>
                </div>

                {rolloverPending.length > 0 && (
                  <div
                    style={{
                      background: "rgba(212, 163, 73, 0.14)",
                      border: "1px solid #D4A349",
                      borderRadius: 16,
                      padding: 16,
                      marginBottom: 14
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.08em",
                        color: "#D4A349",
                        marginBottom: 6
                      }}
                    >
                      Monday Check-In · Keep or Let Go
                    </div>
                    <p style={{ fontSize: 13, color: t.textSub, margin: "0 0 10px" }}>
                      Choose whether to carry unfinished goals forward with existing progress or clear them cleanly.
                    </p>
                    {rolloverPending.map((r) => (
                      <div
                        key={r.id}
                        style={{
                          background: t.surface,
                          border: `1px solid ${t.border}`,
                          borderRadius: 12,
                          padding: 12,
                          marginBottom: 8
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{r.title}</div>
                        <div className="tabular" style={{ fontSize: 12, color: t.textSub, margin: "2px 0 10px" }}>
                          Progress: {r.progress} of {r.target}
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            onClick={() =>
                              setAllWeekly((prev) =>
                                prev.map((w) => (w.id === r.id ? { ...w, needsRolloverReview: false } : w))
                              )
                            }
                            style={{ ...primaryBtnStyle, minHeight: 40, padding: "8px 12px", fontSize: 12 }}
                          >
                            Keep working on it
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAllWeekly((prev) =>
                                prev.map((w) =>
                                  w.id === r.id ? { ...w, needsRolloverReview: false, dismissed: true } : w
                                )
                              )
                            }
                            style={{ ...secondaryBtnStyle, minHeight: 40, padding: "8px 12px", fontSize: 12 }}
                          >
                            Let it go
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 6, marginBottom: 10 }}>
                  {weeksList.map((wk) => {
                    const isSel = wk === selectedWk;
                    return (
                      <button
                        key={wk}
                        type="button"
                        onClick={() => setWeekTab(wk)}
                        style={{
                          border: `1px solid ${isSel ? "#203B32" : t.border}`,
                          background: isSel ? (darkMode ? "#C9E67E" : "#203B32") : t.surface,
                          color: isSel ? (darkMode ? "#203B32" : "#F5F3EB") : t.textSub,
                          borderRadius: 8,
                          padding: "8px 12px",
                          fontSize: 13,
                          fontWeight: 600,
                          whiteSpace: "nowrap",
                          cursor: "pointer"
                        }}
                      >
                        Week {wk}
                        {wk === currentWeek ? " · Now" : ""}
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 6, marginBottom: 14 }}>
                  {cats.map((c) => {
                    const isSel = goalFilter === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setGoalFilter(c)}
                        style={{
                          border: `1px solid ${isSel ? "#203B32" : t.border}`,
                          background: isSel ? (darkMode ? "#C9E67E" : "#203B32") : t.surface,
                          color: isSel ? (darkMode ? "#203B32" : "#F5F3EB") : t.textSub,
                          borderRadius: 8,
                          padding: "7px 11px",
                          fontSize: 12,
                          fontWeight: 600,
                          whiteSpace: "nowrap",
                          cursor: "pointer"
                        }}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>

                {active.length === 0 && completed.length === 0 && (
                  <div
                    style={{
                      background: t.surfaceSubtle,
                      border: `1px solid ${t.border}`,
                      borderRadius: 16,
                      padding: 16,
                      fontSize: 13,
                      color: t.textSub
                    }}
                  >
                    No goals in this filter for Week {selectedWk}.
                  </div>
                )}

                {active.map((w) => {
                  const cat = CATEGORY_META[w.category] || CATEGORY_META.movement;
                  const segments = Math.min(8, Math.max(1, w.target));
                  const filledCount = Math.round((w.progress / Math.max(1, w.target)) * segments);
                  return (
                    <article
                      key={w.id}
                      style={{
                        background: t.surface,
                        border: `1px solid ${t.border}`,
                        borderRadius: 16,
                        padding: 16,
                        marginBottom: 10
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                        <div style={{ flex: 1 }}>
                          <div
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              fontSize: 11,
                              fontWeight: 600,
                              color: t.textSub,
                              background: t.surfaceSubtle,
                              padding: "3px 8px",
                              borderRadius: 6,
                              marginBottom: 6
                            }}
                          >
                            <span style={{ width: 7, height: 7, borderRadius: "50%", background: cat.color }} />
                            {cat.label}
                            {w.isBonus ? " · Bonus" : ""}
                          </div>
                          <div style={{ fontWeight: 700, fontSize: 15 }}>{w.title}</div>
                          <div className="tabular" style={{ fontSize: 12, color: t.textSub, marginTop: 3 }}>
                            {w.progress} of {w.target}
                            {w.format === "total" ? " min" : ""} · +{w.points} pts
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setActiveModal({ type: "info", payload: { kind: "weekly", id: w.id } })}
                          aria-label={`Explanation and routine for ${w.title}`}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 8,
                            border: `1px solid ${t.border}`,
                            background: t.surfaceSubtle,
                            color: t.textSub,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer"
                          }}
                        >
                          <IconInfo />
                        </button>
                      </div>

                      <div style={{ display: "flex", gap: 4, margin: "10px 0 12px" }}>
                        {Array.from({ length: segments }, (_, i) => (
                          <div
                            key={i}
                            style={{
                              flex: 1,
                              height: 7,
                              borderRadius: 4,
                              background: i < filledCount ? "#C9E67E" : t.surfaceSubtle
                            }}
                          />
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleIncrementWeekly(w.id)}
                        style={{ ...primaryBtnStyle, width: "100%" }}
                      >
                        {w.format === "total"
                          ? `Add ${w.step || 15} min`
                          : w.target === 1
                          ? "Complete goal"
                          : "Add progress"}
                      </button>
                    </article>
                  );
                })}

                {completed.length > 0 && (
                  <>
                    <div style={{ fontSize: 17, fontWeight: 700, margin: "18px 0 10px" }}>
                      Completed ({completed.length})
                    </div>
                    {completed.map((w) => (
                      <div
                        key={w.id}
                        style={{
                          background: "rgba(201, 230, 126, 0.14)",
                          border: "1px solid #387A58",
                          borderRadius: 16,
                          padding: 14,
                          marginBottom: 10,
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 10
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>{w.title}</div>
                          <div className="tabular" style={{ fontSize: 12, color: t.textSub }}>
                            +{w.points} pts earned
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleDecrementWeekly(
                              w.id,
                              w.format === "total" ? w.step || 15 : 1,
                              true,
                              w.lastEntryId,
                              dayIndex
                            )
                          }
                          style={secondaryBtnStyle}
                        >
                          Undo
                        </button>
                      </div>
                    ))}
                  </>
                )}
              </main>
            );
          })()}

        {/* ================= YOU SCREEN ================= */}
        {tab === "you" && (
          <main>
            <h1 className="serif" style={{ fontSize: 32, lineHeight: 1.15, margin: "4px 0 6px" }}>
              You
            </h1>
            <p style={{ fontSize: 13, color: t.textSub, margin: "0 0 16px" }}>
              Focus: {GOAL_OPTIONS.find((g) => g.id === profile.goal)?.label || "Build steady daily energy"}
            </p>

            <button
              type="button"
              onClick={() => {
                setActiveModal({ type: "coach" });
                setPendingWeeklySwap(null);
                if (coachSuggestions.length === 0) handleRunCoach("");
              }}
              style={settingsRowStyle}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Steady Coach &amp; Custom Commitments</div>
                <div style={{ fontSize: 12, color: t.textSub }}>
                  Generate tailored tasks from your context or create your own
                </div>
              </div>
              <span>›</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveModal({ type: "baseline" })}
              style={settingsRowStyle}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Baseline &amp; Pace Calibration</div>
                <div style={{ fontSize: 12, color: t.textSub }}>
                  {ACTIVITY_OPTIONS.find((a) => a.id === profile.activity)?.label}
                </div>
              </div>
              <span>›</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveModal({ type: "tiers" })}
              style={settingsRowStyle}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Rewards &amp; Season Milestones</div>
                <div style={{ fontSize: 12, color: t.textSub }}>
                  Edit your 75-pt quick-win treat and 3 season milestones
                </div>
              </div>
              <span>›</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveModal({ type: "reminder" })}
              style={settingsRowStyle}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Daily Check-In Calendar Reminder (.ics)</div>
                <div style={{ fontSize: 12, color: t.textSub }}>
                  Download a recurring calendar prompt without push notifications
                </div>
              </div>
              <span>›</span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              style={settingsRowStyle}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Canvas Appearance</div>
                <div style={{ fontSize: 12, color: t.textSub }}>
                  Currently {darkMode ? "Dark Forest (#14251F)" : "Warm Chalk (#F5F3EB)"}
                </div>
              </div>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  background: t.surfaceSubtle,
                  padding: "4px 9px",
                  borderRadius: 8
                }}
              >
                {darkMode ? "Switch to Light" : "Switch to Dark"}
              </span>
            </button>

            <button type="button" onClick={handleExportJson} style={settingsRowStyle}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Save / Export Season Backup (JSON)</div>
                <div style={{ fontSize: 12, color: t.textSub }}>
                  Dual-saved locally in IndexedDB; save a file to a cloud folder for cross-device backup
                </div>
              </div>
              <span>›</span>
            </button>

            <label style={{ ...settingsRowStyle, cursor: "pointer" }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Import Season Backup (JSON)</div>
                <div style={{ fontSize: 12, color: t.textSub }}>
                  Restore progress from a previously saved file
                </div>
              </div>
              <span>›</span>
              <input type="file" accept=".json,application/json" onChange={handleImportJson} style={{ display: "none" }} />
            </label>

            <button
              type="button"
              onClick={() => setActiveModal({ type: "test" })}
              style={settingsRowStyle}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Test Mode (Time Travel)</div>
                <div style={{ fontSize: 12, color: t.textSub }}>
                  Day {dayIndex + 1} · Week {currentWeek} — simulate future days or weeks
                </div>
              </div>
              <span>›</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveModal({ type: "reset" })}
              style={{ ...settingsRowStyle, borderColor: "rgba(185, 86, 86, 0.45)" }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, color: "#B95656" }}>Reset Season</div>
                <div style={{ fontSize: 12, color: t.textSub }}>
                  Clear local progress and return to onboarding
                </div>
              </div>
              <span style={{ color: "#B95656" }}>›</span>
            </button>
          </main>
        )}
      </div>

      {/* Bottom Navigation */}
      <nav
        aria-label="Primary navigation"
        style={{
          position: "fixed",
          bottom: 0,
          left: 0,
          right: 0,
          background: t.navBg,
          backdropFilter: "blur(8px)",
          borderTop: `1px solid ${t.border}`,
          display: "flex",
          justifyContent: "center",
          zIndex: 30
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 520,
            display: "grid",
            gridTemplateColumns: "repeat(4, 1fr)",
            padding: "8px 12px 12px"
          }}
        >
          {[
            { key: "today", label: "Today", icon: <IconToday /> },
            { key: "progress", label: "Progress", icon: <IconProgress /> },
            { key: "goals", label: "Goals", icon: <IconGoals /> },
            { key: "you", label: "You", icon: <IconYou /> }
          ].map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: active ? t.text : t.textSub,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 12,
                  fontWeight: active ? 700 : 600,
                  minHeight: 48,
                  justifyContent: "center"
                }}
              >
                <span
                  style={{
                    width: 22,
                    height: 3,
                    borderRadius: 2,
                    background: active ? "#C9E67E" : "transparent"
                  }}
                />
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ================= MODALS ================= */}
      {activeModal?.type === "info" &&
        (() => {
          const task =
            activeModal.payload.kind === "daily"
              ? dailySet.find((d) => d.id === activeModal.payload.id)
              : allWeekly.find((w) => w.id === activeModal.payload.id);
          if (!task) return null;
          const guide = getTaskGuide(task);

          return (
            <ModalShell theme={t} onClose={() => setActiveModal(null)}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: "#D98257",
                  marginBottom: 6
                }}
              >
                Explanation &amp; Starter Routine
              </div>
              <h2 className="serif" style={{ fontSize: 28, lineHeight: 1.15, margin: "0 0 12px" }}>
                {task.title}
              </h2>

              <div
                style={{
                  background: t.surfaceSubtle,
                  border: `1px solid ${t.border}`,
                  borderRadius: 14,
                  padding: 14,
                  marginBottom: 12
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Why this matters</div>
                <p style={{ fontSize: 13, color: t.textSub, margin: 0 }}>{guide.why}</p>
              </div>

              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Suggested 3-step routine</div>
              <ol style={{ margin: "0 0 14px", paddingLeft: 20, fontSize: 13, lineHeight: 1.6 }}>
                {guide.routine.map((step, i) => (
                  <li key={i} style={{ marginBottom: 6 }}>
                    {step}
                  </li>
                ))}
              </ol>

              <div
                style={{
                  background: t.surface,
                  border: "1px solid #94A69A",
                  borderRadius: 14,
                  padding: 14,
                  marginBottom: 14
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 3 }}>Low-energy alternative</div>
                <div style={{ fontSize: 13, color: t.textSub }}>{guide.fallback}</div>
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  disabled={regeneratingGuide}
                  onClick={async () => {
                    setRegeneratingGuide(true);
                    const freshGuide = await generateTaskGuideWithAI(task.title, task.category, profile);
                    if (activeModal.payload.kind === "daily") {
                      setDailySet((prev) =>
                        prev.map((d) => (d.id === task.id ? { ...d, customInfo: freshGuide } : d))
                      );
                    } else {
                      setAllWeekly((prev) =>
                        prev.map((w) => (w.id === task.id ? { ...w, customInfo: freshGuide } : w))
                      );
                    }
                    setRegeneratingGuide(false);
                  }}
                  style={secondaryBtnStyle}
                >
                  <IconSpark /> {regeneratingGuide ? "Updating…" : "Regenerate guide"}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  style={{ ...primaryBtnStyle, flex: 1 }}
                >
                  Got it
                </button>
              </div>
            </ModalShell>
          );
        })()}

      {activeModal?.type === "coach" && (
        <CoachModal
          theme={t}
          coachInput={coachInput}
          setCoachInput={setCoachInput}
          coachReply={coachReply}
          coachSuggestions={coachSuggestions}
          coachEngine={coachEngine}
          coachLoading={coachLoading}
          pendingWeeklySwap={pendingWeeklySwap}
          activeWeekGoals={allWeekly.filter(
            (w) => w.originWeek === currentWeek && !w.completed && !w.dismissed
          )}
          customChallenges={customChallenges}
          onRunCoach={handleRunCoach}
          onAddSuggestion={handleAddSuggestion}
          onSwapWeeklyGoal={handleSwapWeeklyGoal}
          onAddCustomDirect={handleAddCustomDirect}
          onDeleteCustom={(id) =>
            setCustomChallenges((prev) => prev.filter((c) => c.id !== id))
          }
          onClose={() => {
            setActiveModal(null);
            setPendingWeeklySwap(null);
          }}
        />
      )}

      {activeModal?.type === "baseline" && (
        <BaselineModal
          theme={t}
          profile={profile}
          onSave={(nextProfile) => {
            setProfile(nextProfile);
            setActiveModal(null);
            showToast("Baseline updated for upcoming days and weeks.");
          }}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal?.type === "tiers" && (
        <TiersModal
          theme={t}
          quickWinReward={quickWinReward}
          tiers={tiers}
          profile={profile}
          anchorThemes={anchorThemes}
          onSave={(nextQw, nextTiers) => {
            setQuickWinReward(nextQw);
            setTiers(nextTiers);
            setActiveModal(null);
            showToast("Rewards updated.");
          }}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal?.type === "reminder" && (
        <ReminderModal
          theme={t}
          onClose={() => setActiveModal(null)}
          onDownload={(timeStr) => {
            handleDownloadIcs(timeStr);
            setActiveModal(null);
          }}
        />
      )}

      {activeModal?.type === "test" && (
        <ModalShell theme={t} onClose={() => setActiveModal(null)}>
          <h2 className="serif" style={{ fontSize: 28, margin: "0 0 8px" }}>
            Test Mode (Time Travel)
          </h2>
          <p style={{ fontSize: 13, color: t.textSub, margin: "0 0 14px" }}>
            Simulate advancing the calendar clock to inspect daily rotations, Monday rollover choices, and Quiet Stretch cues.
          </p>
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <button
              type="button"
              onClick={() => {
                setDayOffset((d) => d + 1);
                showToast(`Simulated Day ${dayIndex + 2}.`);
              }}
              style={{ ...primaryBtnStyle, flex: 1 }}
            >
              +1 Day
            </button>
            <button
              type="button"
              onClick={() => {
                setDayOffset((d) => d + 7);
                showToast(`Simulated Week ${Math.min(SEASON_WEEKS, Math.floor((dayIndex + 7) / 7) + 1)}.`);
              }}
              style={{ ...primaryBtnStyle, flex: 1 }}
            >
              +7 Days (Next Week)
            </button>
          </div>
          <button type="button" onClick={() => setActiveModal(null)} style={{ ...secondaryBtnStyle, width: "100%" }}>
            Close
          </button>
        </ModalShell>
      )}

      {activeModal?.type === "reset" && (
        <ModalShell theme={t} onClose={() => setActiveModal(null)}>
          <h2 className="serif" style={{ fontSize: 28, margin: "0 0 8px" }}>
            Reset Season 1?
          </h2>
          <p style={{ fontSize: 13, color: t.textSub, margin: "0 0 16px" }}>
            This clears all local progress, points, and logs for the current season. Export a JSON backup first if you want to keep a record.
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => setActiveModal(null)} style={{ ...secondaryBtnStyle, flex: 1 }}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setSeasonStarted(false);
                setOnboardingStep(1);
                setPoints(0);
                setDayOffset(0);
                setLastGeneratedDay(0);
                setLastGeneratedWeek(1);
                setDailySet([]);
                setAllWeekly([]);
                setClaimedQuickWins([]);
                setActivityLog([]);
                setSteadyWeekAwarded({});
                setOutcomeCheckIns({});
                setBackupDismissedAtPts(0);
                writeSnapshotToIDB(null);
                setActiveModal(null);
                showToast("Season reset.");
              }}
              style={{ ...primaryBtnStyle, flex: 1, background: "#B95656", color: "#FFFFFF" }}
            >
              Reset season
            </button>
          </div>
        </ModalShell>
      )}
    </div>
  );
}

// ==========================================================================
// Sub-Modals
// ==========================================================================
function ModalShell({ theme, onClose, children }) {
  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(20, 37, 31, 0.58)",
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
        zIndex: 50,
        padding: 12
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        style={{
          background: theme.bg,
          color: theme.text,
          border: `1px solid ${theme.border}`,
          borderRadius: 20,
          padding: 20,
          width: "100%",
          maxWidth: 500,
          maxHeight: "86vh",
          overflowY: "auto"
        }}
      >
        {children}
      </div>
    </div>
  );
}

function CoachModal({
  theme,
  coachInput,
  setCoachInput,
  coachReply,
  coachSuggestions,
  coachEngine,
  coachLoading,
  pendingWeeklySwap,
  activeWeekGoals,
  customChallenges,
  onRunCoach,
  onAddSuggestion,
  onSwapWeeklyGoal,
  onAddCustomDirect,
  onDeleteCustom,
  onClose
}) {
  const [customTitle, setCustomTitle] = useState("");
  const [customFreq, setCustomFreq] = useState("daily");
  const [customCat, setCustomCat] = useState("movement");
  const [customEffort, setCustomEffort] = useState(10);
  const [customTarget, setCustomTarget] = useState(3);
  const [savingCustom, setSavingCustom] = useState(false);

  return (
    <ModalShell theme={theme} onClose={onClose}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            color: "#D98257"
          }}
        >
          Steady Coach
        </span>
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            background: theme.surfaceSubtle,
            color: theme.textSub,
            padding: "3px 8px",
            borderRadius: 6
          }}
        >
          {coachEngine}
        </span>
      </div>

      <h2 className="serif" style={{ fontSize: 28, lineHeight: 1.15, margin: "0 0 6px" }}>
        Tailor your next step.
      </h2>
      <p style={{ fontSize: 13, color: theme.textSub, margin: "0 0 10px" }}>
        Share how you&apos;re feeling or what you need (e.g., &ldquo;stiff back&rdquo; or &ldquo;low energy&rdquo;) for fresh, non-repeating ideas.
      </p>

      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 6, marginBottom: 10 }}>
        {[
          { label: "Stiff back", q: "I have a stiff back from sitting" },
          { label: "Low energy", q: "Low energy and tired today" },
          { label: "Better sleep", q: "Help me wind down for better sleep" },
          { label: "Rainy / indoors", q: "Raining outside, need an indoor session" }
        ].map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => {
              setCoachInput(p.q);
              onRunCoach(p.q);
            }}
            style={{
              border: `1px solid ${theme.border}`,
              background: theme.surface,
              color: theme.text,
              borderRadius: 8,
              padding: "6px 10px",
              fontSize: 12,
              fontWeight: 600,
              whiteSpace: "nowrap",
              cursor: "pointer"
            }}
          >
            {p.label}
          </button>
        ))}
      </div>

      <label htmlFor="coach-query" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 6 }}>
        Your current context
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          id="coach-query"
          value={coachInput}
          onChange={(e) => setCoachInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onRunCoach();
            }
          }}
          placeholder="e.g. Stiff lower back, 10 minutes free"
          style={{
            flex: 1,
            background: theme.surface,
            color: theme.text,
            border: `1px solid ${theme.border}`,
            borderRadius: 12,
            padding: "11px 14px",
            fontSize: 14,
            minHeight: 46
          }}
        />
        <button
          type="button"
          disabled={coachLoading}
          onClick={() => onRunCoach()}
          style={{
            background: "#C9E67E",
            color: "#203B32",
            border: "1px solid rgba(32,59,50,0.14)",
            borderRadius: 12,
            padding: "10px 14px",
            minHeight: 46,
            fontSize: 13,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          {coachLoading ? "Thinking…" : "Suggest 3"}
        </button>
      </div>

      {coachReply && (
        <div
          style={{
            background: theme.surfaceSubtle,
            border: `1px solid ${theme.border}`,
            borderRadius: 12,
            padding: 12,
            marginTop: 12,
            fontSize: 13
          }}
        >
          {coachReply}
        </div>
      )}

      {pendingWeeklySwap && (
        <div
          style={{
            background: "rgba(212, 163, 73, 0.14)",
            border: "1px solid #D4A349",
            borderRadius: 14,
            padding: 14,
            marginTop: 12
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>4 weekly goals already active</div>
          <p style={{ fontSize: 12, color: theme.textSub, margin: "0 0 10px" }}>
            Keep your focus calm by swapping an existing goal, or add &ldquo;{pendingWeeklySwap.title}&rdquo; as a 5th bonus goal.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <button
              type="button"
              onClick={() => onAddSuggestion(pendingWeeklySwap, true)}
              style={{
                background: "#C9E67E",
                color: "#203B32",
                border: "none",
                borderRadius: 10,
                padding: "10px 12px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Add as bonus goal (5 active)
            </button>
            {activeWeekGoals.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onSwapWeeklyGoal(g.id)}
                style={{
                  background: theme.surface,
                  color: theme.text,
                  border: `1px solid ${theme.border}`,
                  borderRadius: 10,
                  padding: "9px 12px",
                  fontSize: 12,
                  fontWeight: 600,
                  textAlign: "left",
                  cursor: "pointer"
                }}
              >
                Swap out: {g.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={{ marginTop: 12 }}>
        {coachSuggestions.map((s) => (
          <div
            key={s.id}
            style={{
              background: theme.surface,
              border: `1px solid ${theme.border}`,
              borderRadius: 14,
              padding: 14,
              marginBottom: 10
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 600, color: theme.textSub, marginBottom: 4 }}>
              {CATEGORY_META[s.category]?.label || "Habit"} · {s.freq === "weekly" ? "Weekly Goal" : "Daily Commitment"} · +{s.points} pts
            </div>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>{s.title}</div>
            <div style={{ fontSize: 12, color: theme.textSub, marginBottom: 10 }}>{s.customInfo?.why}</div>
            <button
              type="button"
              onClick={() => onAddSuggestion(s, false)}
              style={{
                width: "100%",
                background: "#C9E67E",
                color: "#203B32",
                border: "1px solid rgba(32,59,50,0.14)",
                borderRadius: 10,
                padding: "10px 14px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              + Add to {s.freq === "weekly" ? "Goals" : "Today"}
            </button>
          </div>
        ))}
      </div>

      <hr style={{ border: "none", borderTop: `1px solid ${theme.border}`, margin: "16px 0" }} />
      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Or write your own commitment</div>
      <p style={{ fontSize: 12, color: theme.textSub, margin: "0 0 8px" }}>
        Steady automatically generates a tailored &lsquo;i&rsquo; guide and starter routine for any commitment you add.
      </p>

      <label htmlFor="custom-title" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 4 }}>
        Commitment title
      </label>
      <input
        id="custom-title"
        value={customTitle}
        onChange={(e) => setCustomTitle(e.target.value)}
        placeholder="e.g. Practice 10 min nasal breathing before meetings"
        style={{
          width: "100%",
          background: theme.surface,
          color: theme.text,
          border: `1px solid ${theme.border}`,
          borderRadius: 12,
          padding: "11px 14px",
          fontSize: 14,
          minHeight: 44
        }}
      />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
        <div>
          <label htmlFor="custom-freq" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 4 }}>
            Cadence
          </label>
          <select
            id="custom-freq"
            value={customFreq}
            onChange={(e) => setCustomFreq(e.target.value)}
            style={{
              width: "100%",
              background: theme.surface,
              color: theme.text,
              border: `1px solid ${theme.border}`,
              borderRadius: 12,
              padding: "10px 12px",
              fontSize: 13,
              minHeight: 44
            }}
          >
            <option value="daily">Daily (add to Today)</option>
            <option value="weekly">Weekly (add to Goals)</option>
          </select>
        </div>

        <div>
          <label htmlFor="custom-cat" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 4 }}>
            Category
          </label>
          <select
            id="custom-cat"
            value={customCat}
            onChange={(e) => setCustomCat(e.target.value)}
            style={{
              width: "100%",
              background: theme.surface,
              color: theme.text,
              border: `1px solid ${theme.border}`,
              borderRadius: 12,
              padding: "10px 12px",
              fontSize: 13,
              minHeight: 44
            }}
          >
            {Object.entries(CATEGORY_META).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {customFreq === "daily" ? (
        <div style={{ marginTop: 8 }}>
          <label htmlFor="custom-effort" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 4 }}>
            Effort tier
          </label>
          <select
            id="custom-effort"
            value={customEffort}
            onChange={(e) => setCustomEffort(Number(e.target.value))}
            style={{
              width: "100%",
              background: theme.surface,
              color: theme.text,
              border: `1px solid ${theme.border}`,
              borderRadius: 12,
              padding: "10px 12px",
              fontSize: 13,
              minHeight: 44
            }}
          >
            <option value={5}>5 pts · 2–5 min micro-habit</option>
            <option value={10}>10 pts · Standard daily habit</option>
            <option value={15}>15 pts · High-effort session</option>
          </select>
        </div>
      ) : (
        <div style={{ marginTop: 8 }}>
          <label htmlFor="custom-target" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 4 }}>
            Weekly target repetitions (1–7×)
          </label>
          <select
            id="custom-target"
            value={customTarget}
            onChange={(e) => setCustomTarget(Number(e.target.value))}
            style={{
              width: "100%",
              background: theme.surface,
              color: theme.text,
              border: `1px solid ${theme.border}`,
              borderRadius: 12,
              padding: "10px 12px",
              fontSize: 13,
              minHeight: 44
            }}
          >
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "1 time this week" : `${n} times this week`}
              </option>
            ))}
          </select>
        </div>
      )}

      {customChallenges.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 6 }}>
            Saved custom commitments ({customChallenges.length})
          </div>
          {customChallenges.map((c, idx) => (
            <div
              key={c.id || idx}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                padding: "6px 10px",
                background: theme.surfaceSubtle,
                borderRadius: 8,
                marginBottom: 6
              }}
            >
              <span>
                {c.title} ({c.freq})
              </span>
              {c.id && (
                <button
                  type="button"
                  onClick={() => onDeleteCustom(c.id)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#B95656",
                    fontWeight: 700,
                    cursor: "pointer",
                    fontSize: 12
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: theme.surface,
            color: theme.text,
            border: `1px solid ${theme.border}`,
            borderRadius: 12,
            padding: "10px 14px",
            minHeight: 44,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          Close
        </button>
        <button
          type="button"
          disabled={savingCustom}
          onClick={async () => {
            setSavingCustom(true);
            await onAddCustomDirect({
              title: customTitle,
              freq: customFreq,
              category: customCat,
              effortPts: customEffort,
              targetCount: customTarget
            });
            setCustomTitle("");
            setSavingCustom(false);
          }}
          style={{
            flex: 1,
            background: "#C9E67E",
            color: "#203B32",
            border: "1px solid rgba(32,59,50,0.14)",
            borderRadius: 12,
            padding: "12px 18px",
            minHeight: 48,
            fontSize: 14,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          {savingCustom ? "Generating guide…" : "Add commitment"}
        </button>
      </div>
    </ModalShell>
  );
}

function BaselineModal({ theme, profile, onSave, onClose }) {
  const [draft, setDraft] = useState(profile);
  return (
    <ModalShell theme={theme} onClose={onClose}>
      <h2 className="serif" style={{ fontSize: 28, margin: "0 0 8px" }}>
        Baseline &amp; Pace Calibration
      </h2>
      <p style={{ fontSize: 13, color: theme.textSub, margin: "0 0 12px" }}>
        Adjusting your activity baseline scales future daily step/time targets and weekly volume.
      </p>

      <label htmlFor="edit-goal" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 6 }}>
        Primary focus
      </label>
      <select
        id="edit-goal"
        value={draft.goal}
        onChange={(e) => setDraft({ ...draft, goal: e.target.value })}
        style={{
          width: "100%",
          background: theme.surface,
          color: theme.text,
          border: `1px solid ${theme.border}`,
          borderRadius: 12,
          padding: "11px 14px",
          fontSize: 14,
          minHeight: 46,
          marginBottom: 12
        }}
      >
        {GOAL_OPTIONS.map((g) => (
          <option key={g.id} value={g.id}>
            {g.label}
          </option>
        ))}
      </select>

      <label htmlFor="edit-act" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 6 }}>
        Current activity baseline
      </label>
      <select
        id="edit-act"
        value={draft.activity}
        onChange={(e) => setDraft({ ...draft, activity: e.target.value })}
        style={{
          width: "100%",
          background: theme.surface,
          color: theme.text,
          border: `1px solid ${theme.border}`,
          borderRadius: 12,
          padding: "11px 14px",
          fontSize: 14,
          minHeight: 46,
          marginBottom: 12
        }}
      >
        {ACTIVITY_OPTIONS.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>

      <label htmlFor="edit-age" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 6 }}>
        Age range
      </label>
      <select
        id="edit-age"
        value={draft.age}
        onChange={(e) => setDraft({ ...draft, age: e.target.value })}
        style={{
          width: "100%",
          background: theme.surface,
          color: theme.text,
          border: `1px solid ${theme.border}`,
          borderRadius: 12,
          padding: "11px 14px",
          fontSize: 14,
          minHeight: 46,
          marginBottom: 16
        }}
      >
        {AGE_OPTIONS.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>

      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: theme.surface,
            color: theme.text,
            border: `1px solid ${theme.border}`,
            borderRadius: 12,
            padding: "10px 14px",
            minHeight: 44,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onSave(draft)}
          style={{
            flex: 1,
            background: "#C9E67E",
            color: "#203B32",
            border: "1px solid rgba(32,59,50,0.14)",
            borderRadius: 12,
            padding: "12px 18px",
            minHeight: 48,
            fontSize: 14,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          Save baseline
        </button>
      </div>
    </ModalShell>
  );
}

function TiersModal({ theme, quickWinReward, tiers, profile, anchorThemes, onSave, onClose }) {
  const [qwDraft, setQwDraft] = useState(quickWinReward);
  const [tiersDraft, setTiersDraft] = useState(tiers.map((t) => ({ ...t })));

  return (
    <ModalShell theme={theme} onClose={onClose}>
      <h2 className="serif" style={{ fontSize: 28, margin: "0 0 8px" }}>
        Rewards &amp; Milestones
      </h2>
      <label htmlFor="edit-qw-modal" style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 6 }}>
        Quick-Win Treat (every 75 pts)
      </label>
      <input
        id="edit-qw-modal"
        value={qwDraft}
        onChange={(e) => setQwDraft(e.target.value)}
        style={{
          width: "100%",
          background: theme.surface,
          color: theme.text,
          border: `1px solid ${theme.border}`,
          borderRadius: 12,
          padding: "11px 14px",
          fontSize: 14,
          minHeight: 46,
          marginBottom: 14
        }}
      />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: theme.textSub }}>Season Milestones</span>
        <button
          type="button"
          onClick={() => setTiersDraft(buildTailoredMilestones(profile, anchorThemes))}
          style={{
            background: "transparent",
            border: `1px solid ${theme.border}`,
            borderRadius: 8,
            padding: "6px 10px",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 5
          }}
        >
          <IconSpark /> Tailor to profile
        </button>
      </div>

      {tiersDraft.map((tier, idx) => (
        <div
          key={tier.name}
          style={{
            border: `1px solid ${theme.border}`,
            borderRadius: 12,
            padding: 12,
            marginBottom: 8
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: "#D98257", marginBottom: 4 }}>
            {tier.name} · {tier.points} pts
          </div>
          <input
            value={tier.reward}
            aria-label={`${tier.name} reward`}
            onChange={(e) => {
              const val = e.target.value;
              setTiersDraft((prev) => prev.map((item, i) => (i === idx ? { ...item, reward: val } : item)));
            }}
            style={{
              width: "100%",
              background: theme.surface,
              color: theme.text,
              border: `1px solid ${theme.border}`,
              borderRadius: 10,
              padding: "10px 12px",
              fontSize: 13
            }}
          />
        </div>
      ))}

      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: theme.surface,
            color: theme.text,
            border: `1px solid ${theme.border}`,
            borderRadius: 12,
            padding: "10px 14px",
            minHeight: 44,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onSave(qwDraft.trim() || quickWinReward, tiersDraft)}
          style={{
            flex: 1,
            background: "#C9E67E",
            color: "#203B32",
            border: "1px solid rgba(32,59,50,0.14)",
            borderRadius: 12,
            padding: "12px 18px",
            minHeight: 48,
            fontSize: 14,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          Save rewards
        </button>
      </div>
    </ModalShell>
  );
}

function ReminderModal({ theme, onClose, onDownload }) {
  const [timeStr, setTimeStr] = useState("08:00");
  return (
    <ModalShell theme={theme} onClose={onClose}>
      <h2 className="serif" style={{ fontSize: 28, margin: "0 0 8px" }}>
        Daily Calendar Check-In
      </h2>
      <p style={{ fontSize: 13, color: theme.textSub, margin: "0 0 12px" }}>
        Generates a recurring 10-minute <code>.ics</code> calendar invite so your phone or desktop calendar reminds you gently with zero push-notification clutter.
      </p>
      <label
        htmlFor="steady-ics-time"
        style={{ display: "block", fontSize: 12, fontWeight: 700, color: theme.textSub, marginBottom: 6 }}
      >
        Preferred daily check-in time
      </label>
      <input
        id="steady-ics-time"
        type="time"
        value={timeStr}
        onChange={(e) => setTimeStr(e.target.value)}
        style={{
          width: "100%",
          background: theme.surface,
          color: theme.text,
          border: `1px solid ${theme.border}`,
          borderRadius: 12,
          padding: "12px 14px",
          fontSize: 14,
          minHeight: 46
        }}
      />
      <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: theme.surface,
            color: theme.text,
            border: `1px solid ${theme.border}`,
            borderRadius: 12,
            padding: "10px 14px",
            minHeight: 44,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onDownload(timeStr)}
          style={{
            flex: 1,
            background: "#C9E67E",
            color: "#203B32",
            border: "1px solid rgba(32,59,50,0.14)",
            borderRadius: 12,
            padding: "12px 18px",
            minHeight: 48,
            fontSize: 14,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          Download .ics
        </button>
      </div>
    </ModalShell>
  );
}