# NOTES — Predator Scope (repo `laser-tag-ar`)

Source of truth for decisions. Update on every change.

## Identity
- Name: **Predator Scope** (nod to the Predator targeting view). Personal APK, not for the Play Store as-is.
- Package name: `com.gnotesamsung7.predatorscope` — do not change (changing it forces an uninstall and deletes saved data).
- Version: one place only, `www/js/config.js` → `VERSION`. Gradle reads it for `versionName`; `versionCode` = Actions run number.
- Download link (QR): `https://github.com/gnotesamsung7-hue/laser-tag-ar/releases/latest/download/laser-tag-ar.apk`

## Build
- GitHub Actions only (`.github/workflows/build.yml`), Gradle 8.9, AGP 8.7.3, JDK 17, compileSdk/targetSdk 35, minSdk 26.
- No Gradle wrapper in the repo; the workflow installs Gradle 8.9.
- `www/` is copied into the APK at build time (`copyWww` task) and served from `https://appassets.androidplatform.net/assets/www/` by `WebViewAssetLoader` (secure origin → camera, mic, WebRTC, ES modules work).
- Secrets (GitHub → Settings → Secrets and variables → Actions): `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`. Keystore backup lives in `Documents\Secrets\laser-tag-ar\` on the personal laptop + USB.

## How the game works
- `js/scene.js`: one WebGL renderer. Menu = infinite grid (fract() lines, offset wraps by one cell) + 3-layer particles (z wraps in shader with fades) + Colossus hologram.
- `js/game.js`: camera feed behind a transparent WebGL canvas. Gyro → camera via DeviceOrientationControls math; recenter sets yaw offset. No gyro → drag to look.
- Bots are procedural (`js/models.js`), 1 unit tall, scaled to real size: Mite 0.06 m, Wasp 0.3, Hound 0.9, Trooper 2, Brute 4.5, Colossus 16 m (5 floor bands). Hits are ray vs. sphere lists (`HIT`), with a small aim assist (~0.75°).
- Waves: 4 + 2n bots; Colossus every 5th wave. Shield 100, +25 per cleared wave.
- Hits: each hit queued and written to IndexedDB `predator-scope/hits` in batches. Totals also in `localStorage['ps.progress']`.
- Co-op: WebRTC data channel, no STUN/TURN. SDP squeezed to `PS1|O|ufrag|pwd|fp|ip,port;…` (~100 chars) for QR. Host is authoritative (AI, HP, shield), sends snapshots at 10 Hz; guest sends hits (`h`), shot-downs (`pd`), beam fx. Shared shield; points per phone.
- Neon theme: hue 15–285 (orange → purple). Accent ink is auto-adjusted for WCAG AA; enemies use the complementary hue.

## Secret easter egg (not in the user guide)
- Triple-tap the crosshair within 0.9 s → **Hunter mode** for 20 s: three red dots (triangle) around the crosshair, red lock box on the nearest on-screen target (incoming shots first), auto fire at max(weapon rate, 3/s). Then 40 s recharge. Count shows in the Hit Log only after it's found. Hits made in hunter mode are stored with `auto: true`.

## Tested in the sandbox (v1.0.0)
- Headless Chrome with a fake camera: title, game, armory, hit log, theme, studio, share, settings, co-op screens in light and dark; theme survives reload; FX Full/Lite/Off; boot full then quick.
- Hits stored in IndexedDB; easter egg locks and auto-fires; two-tab co-op links via the QR codes and syncs bots, hits and kills.
- QR codes decode to the latest-release URL. Grid loop: frames one loop apart differ by 0.016 (no seam).

## Not tested yet
- Real phone, gyro feel, real camera FOV match, two-phone Wi-Fi/hotspot play, mic recording on device, the APK build (until Actions is green).
