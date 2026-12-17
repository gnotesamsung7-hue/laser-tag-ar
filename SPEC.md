# SPEC v3 (locked) — Predator Scope

v2 locked 2026-12-17 · v3 locked 2026-12-17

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
  10. (v3) PvP for 2–3 players, every player for themselves, local Wi-Fi/hotspot; host pairs each guest by QR.
  11. (v3) Real people spotted on the phone: faces (BlazeFace) + upper bodies (CenterNet person) via bundled Human library.
  12. (v3) Who got hit: each player picks a shirt color (red/yellow/green/blue); the app reads it under the person.
  13. (v3) Solo/co-op: real people get a green FRIENDLY box and shots at them are blocked.
  14. (v3) Player hits stored in the Hit Log.
- **Assumptions:** AR = camera feed + gyro (3-DoF), no plane tracking; points per hit + kill bonus; fixed weapon prices; signing secrets only in GitHub Secrets. (v3) 5-minute matches, 100 health, weapon damage rebalanced for PvP, back in 5 s, most tag-outs wins; hunter mode off in PvP; no images saved or sent; co-op stays 2 players.
- **Out of scope:** Play Store, online multiplayer, true world-tracking AR, recognizing who someone is from their face.
