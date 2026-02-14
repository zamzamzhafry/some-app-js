const LS_SETTINGS = "adhan_settings_v1";
const LS_WEEK = "adhan_week_cache_v1";

const elLat = document.getElementById("lat");
const elLng = document.getElementById("lng");
const elMethod = document.getElementById("method");
const elOut = document.getElementById("out");
const elNextInfo = document.getElementById("nextInfo");
const elAudioStatus = document.getElementById("audioStatus");
const elPlayerStatus = document.getElementById("playerStatus");

let unlocked = false;
let timers = [];

const PRAYERS = ["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"];

// Use <audio> for actual mp3 playback
const adhanAudio = new Audio("adhan.mp3");
adhanAudio.preload = "auto";
adhanAudio.volume = 1.0;

// WebAudio is used mainly to unlock autoplay policies reliably
let audioCtx = null;

function setPlayerStatus(msg) {
  elPlayerStatus.textContent = msg || "";
}

adhanAudio.addEventListener("play", () => setPlayerStatus("Playing…"));
adhanAudio.addEventListener("pause", () => {
  // pause also fires when ended in some cases; handle ended separately
  if (!adhanAudio.ended) setPlayerStatus("Paused");
});
adhanAudio.addEventListener("ended", () => setPlayerStatus("Ended"));

function saveSettings() {
  const s = {
    lat: elLat.value.trim(),
    lng: elLng.value.trim(),
    method: elMethod.value
  };
  localStorage.setItem(LS_SETTINGS, JSON.stringify(s));
}

function loadSettings() {
  const raw = localStorage.getItem(LS_SETTINGS);
  if (!raw) return;
  try {
    const s = JSON.parse(raw);
    if (s.lat) elLat.value = s.lat;
    if (s.lng) elLng.value = s.lng;
    if (s.method) elMethod.value = String(s.method);
  } catch {}
}

function parseTimingToDate(ddmmyyyy, timingStr) {
  const time = timingStr.split(" ")[0]; // "HH:MM"
  const [dd, mm, yyyy] = ddmmyyyy.split("-").map(Number);
  const [HH, MM] = time.split(":").map(Number);
  return new Date(yyyy, mm - 1, dd, HH, MM, 0, 0);
}

function clearScheduledTimers() {
  for (const id of timers) clearTimeout(id);
  timers = [];
}

async function fetchWeek() {
  saveSettings();
  const lat = elLat.value.trim();
  const lng = elLng.value.trim();
  const method = elMethod.value;

  const r = await fetch(
    `/api/week?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&method=${encodeURIComponent(method)}`
  );
  if (!r.ok) throw new Error(`API error ${r.status}`);
  const data = await r.json();

  localStorage.setItem(LS_WEEK, JSON.stringify({ savedAt: Date.now(), data }));
  return data;
}

function loadWeekCache() {
  const raw = localStorage.getItem(LS_WEEK);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function buildEvents(weekData) {
  const events = [];
  for (const day of weekData.days) {
    for (const p of PRAYERS) {
      const t = day.timings[p];
      if (!t) continue;
      const when = parseTimingToDate(day.date, t);
      events.push({ prayer: p, when });
    }
  }
  events.sort((a, b) => a.when - b.when);
  return events;
}

function findNextEvent(events) {
  const now = new Date();
  return events.find(e => e.when > now) || null;
}

function formatDT(d) {
  return d.toLocaleString();
}

function refreshUI(events) {
  const next = findNextEvent(events);
  if (next) {
    elNextInfo.innerHTML = `<span class="ok">Next:</span> ${next.prayer} @ <b>${formatDT(next.when)}</b>`;
  } else {
    elNextInfo.textContent = "No upcoming events in cache (try Fetch Week).";
  }
}

async function playAdhan(from = "manual") {
  // If a previous play is still in progress, restart cleanly
  try {
    adhanAudio.pause();
    adhanAudio.currentTime = 0;
  } catch {}

  if (!unlocked) {
    console.warn("Audio locked. Click Enable Adhan first.");
    setPlayerStatus("Locked (click Enable Adhan)");
    return;
  }

  try {
    await adhanAudio.play();
    setPlayerStatus(from === "schedule" ? "Playing (scheduled)..." : "Playing...");
  } catch (err) {
    console.warn("Play failed:", err);
    setPlayerStatus("Play blocked. Click Enable again.");
    unlocked = false;
    elAudioStatus.textContent = "Audio re-locked. Click Enable again.";
    elAudioStatus.className = "warn";
  }
}

function pauseAdhan() {
  try {
    adhanAudio.pause();
  } catch {}
}

function stopAdhan() {
  try {
    adhanAudio.pause();
    adhanAudio.currentTime = 0;
    setPlayerStatus("Stopped");
  } catch {}
}

/**
 * Robust unlock: resume AudioContext + play a 50ms silent buffer on user gesture.
 * This tends to satisfy autoplay policies better than play/pause mp3 alone.
 */
async function unlockAudio() {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state !== "running") {
      await audioCtx.resume();
    }

    // Play a tiny silent buffer
    const buffer = audioCtx.createBuffer(1, 1, 22050);
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    source.start(0);

    // Some browsers want a short real media play too; do a quick muted play/pause
    adhanAudio.muted = true;
    await adhanAudio.play();
    adhanAudio.pause();
    adhanAudio.currentTime = 0;
    adhanAudio.muted = false;

    unlocked = true;
    elAudioStatus.textContent = "Audio unlocked ✅ (scheduled adhan will play)";
    elAudioStatus.className = "ok";
    setPlayerStatus("Ready");
  } catch (e) {
    unlocked = false;
    elAudioStatus.textContent = "Still locked (browser blocked). Try clicking Enable again.";
    elAudioStatus.className = "warn";
    setPlayerStatus("Locked");
    console.warn(e);
  }
}

function scheduleAll(events) {
  clearScheduledTimers();

  const now = Date.now();
  for (const e of events) {
    const ms = e.when.getTime() - now;
    if (ms <= 0) continue;

    const id = setTimeout(async () => {
      elNextInfo.innerHTML = `<span class="warn">Time for ${e.prayer} (${formatDT(e.when)})</span>`;
      await playAdhan("schedule");

      // refresh schedule display (and in case multiple timers, keep UI fresh)
      refreshUI(events);
    }, ms);

    timers.push(id);
  }
}

async function init() {
  loadSettings();

  // Wire buttons
  document.getElementById("enableAudio").addEventListener("click", unlockAudio);

  document.getElementById("btnPlay").addEventListener("click", () => playAdhan("manual"));
  document.getElementById("btnPause").addEventListener("click", pauseAdhan);
  document.getElementById("btnStop").addEventListener("click", stopAdhan);

  document.getElementById("useGeo").addEventListener("click", () => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        elLat.value = String(pos.coords.latitude);
        elLng.value = String(pos.coords.longitude);
        saveSettings();
      },
      (err) => alert("Geolocation error: " + err.message),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });

  document.getElementById("fetchWeek").addEventListener("click", async () => {
    try {
      const data = await fetchWeek();
      elOut.textContent = JSON.stringify(data, null, 2);

      const events = buildEvents(data);
      refreshUI(events);
      scheduleAll(events);
    } catch (e) {
      alert(String(e.message ?? e));
    }
  });

  // Load cache immediately if present
  const cached = loadWeekCache();
  if (cached?.data) {
    elOut.textContent = JSON.stringify(cached.data, null, 2);
    const events = buildEvents(cached.data);
    refreshUI(events);
    scheduleAll(events);
  }

  // Rebuild timers when tab becomes visible again (timers can drift in background)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      const cached2 = loadWeekCache();
      if (cached2?.data) {
        const events = buildEvents(cached2.data);
        refreshUI(events);
        scheduleAll(events);
      }
    }
  });
}

init();
