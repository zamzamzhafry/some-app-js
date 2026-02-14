import express from "express";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static("public"));

/**
 * GET /api/week?lat=-6.2&lng=106.8&method=11
 * - uses AlAdhan calendar endpoint (month calendar) then slices 7 days starting today
 */
app.get("/api/week", async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const method = Number(req.query.method ?? 11); // 11 = "Kemenag" commonly used in ID (pick what you want)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: "lat/lng required" });
    }

    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1; // 1-12

    // AlAdhan calendar endpoint
    const url =
      `https://api.aladhan.com/v1/calendar/${year}/${month}` +
      `?latitude=${encodeURIComponent(lat)}` +
      `&longitude=${encodeURIComponent(lng)}` +
      `&method=${encodeURIComponent(method)}`;

    const r = await fetch(url);
    if (!r.ok) throw new Error(`AlAdhan HTTP ${r.status}`);
    const data = await r.json();

    const days = data?.data ?? [];
    // Build 7 days from today (handles month-end by fetching next month if needed)
    const todayIdx = now.getDate() - 1; // calendar array is 0-based day-of-month
    let slice = days.slice(todayIdx, todayIdx + 7);

    if (slice.length < 7) {
      // fetch next month to complete remaining days
      const nextMonthDate = new Date(year, now.getMonth() + 1, 1);
      const y2 = nextMonthDate.getFullYear();
      const m2 = nextMonthDate.getMonth() + 1;

      const url2 =
        `https://api.aladhan.com/v1/calendar/${y2}/${m2}` +
        `?latitude=${encodeURIComponent(lat)}` +
        `&longitude=${encodeURIComponent(lng)}` +
        `&method=${encodeURIComponent(method)}`;

      const r2 = await fetch(url2);
      if (!r2.ok) throw new Error(`AlAdhan HTTP(next) ${r2.status}`);
      const data2 = await r2.json();
      const days2 = data2?.data ?? [];

      slice = slice.concat(days2.slice(0, 7 - slice.length));
    }

    // Return only what we need
    const out = slice.map((d) => ({
      date: d.date.gregorian.date, // e.g. "14-02-2026"
      weekday: d.date.gregorian.weekday.en,
      timings: d.timings
    }));

    res.json({ lat, lng, method, generatedAt: new Date().toISOString(), days: out });
  } catch (e) {
    res.status(500).json({ error: String(e?.message ?? e) });
  }
});

app.listen(PORT, () => {
  console.log(`Adhan app running: http://localhost:${PORT}`);
});
