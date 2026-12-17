# SPEC v2 (locked) — Predator Scope

Locked: 2026-12-17

- **Goal:** Phone laser shooter. Camera view with a crosshair; the trigger fires a laser sound and shoots enemy bots.
- **Deliverables:** `www/` game (single page + modules), `www/qr-card.html`, Android WebView wrapper, GitHub Actions signed build to a Release named `laser-tag-ar.apk`, `USER_GUIDE.md`, `ART_PROMPTS.md`, `NOTES.md`.
- **Features:**
  1. Camera crosshair + FIRE button with synthesized laser sounds (one per weapon).
  2. Every successful hit stored on the phone (IndexedDB) and shown in the Hit Log.
  3. Armory: 7 weapons unlocked with points.
  4. Solo AR: bots placed around you in the live camera view, aimed with the phone's gyro.
  5. Local Wi-Fi co-op (same Wi-Fi or hotspot, no internet), paired with QR codes.
  6. Bots from miniscule (6 cm Mite) to giant (16 m Colossus, 5 stories).
  7. Custom neon theme: color slider orange → purple, presets, glow strength, crosshair styles; light and dark themes.
  8. Standard: version on title, QR download/share + printable card, FX pack (Full/Lite/Off), sound studio, art prompts, user guide.
  9. (v2) Secret easter egg: triple-tap the crosshair → three red dots, auto lock-on and auto fire.
- **Assumptions:** AR = camera feed + gyro (3-DoF), no plane tracking; points per hit + kill bonus; fixed weapon prices; signing secrets only in GitHub Secrets.
- **Out of scope:** Play Store, online multiplayer, true world-tracking AR.
