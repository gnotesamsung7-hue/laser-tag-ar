# Predator Scope – Game Art Prompts

Use these with an outside image generator. Every prompt starts with the same style line so all art matches.

**Style line (paste first in every prompt):**
> Neon holographic sci-fi game art, glowing wireframe edges on dark matte armor, orange-to-purple neon accent light, clean flat background, crisp silhouette, no text, no logos, original design.

After you add images, open `www/js/config.js` and set `ART = { weapons: true, bots: true }`. Until then the game uses its built-in drawings.

**3D models (v1.3.0):** the bots, drones and portal rift in the game are now real 3D models made with Blender (`tools/make_models.py` → `www/models/*.glb`). The concept-art prompts below show the same designs, so images and models match. The drone sentry model comes from Mark's own 3D scan of his own drone.

## App icon

| File | Size | Prompt |
|---|---|---|
| `android/app/src/main/res/` (replace the vector icon, optional) | 512×512 PNG | Style line + "App icon: a round targeting scope with a thin crosshair, three small red dots in a triangle in the center, deep black background, centered with wide margin." |

## Weapons (Armory cards)

Save in `www/img/weapons/`. Square PNG, 256×256, transparent background, weapon pointing right.

| File | Prompt |
|---|---|
| `pulse.png` | Style line + "Compact futuristic laser pistol, single glowing barrel." |
| `twin.png` | Style line + "Laser pistol with two stacked parallel barrels." |
| `smg.png` | Style line + "Short plasma submachine gun with a glowing ammo cell." |
| `scatter.png` | Style line + "Wide-mouthed energy shotgun with a fan-shaped emitter." |
| `rail.png` | Style line + "Long slim rail rifle with magnetic coil rings along the barrel." |
| `nova.png` | Style line + "Heavy shoulder cannon with a round glowing energy orb at the muzzle." |
| `titan.png` | Style line + "Massive two-handed beam cannon with armored plates, built to break giant robots." |

## Bots (Hit Log icons)

Save in `www/img/bots/`. Square PNG, 128×128, transparent background, front view.

| File | Prompt |
|---|---|
| `mite.png` | Style line + "Tiny spiky spherical robot bug with one glowing eye." |
| `wasp.png` | Style line + "Small flying drone robot with two ring rotors and a visor eye." |
| `hound.png` | Style line + "Four-legged robot hound with a boxy head and glowing eye slit." |
| `trooper.png` | Style line + "Human-sized robot soldier with a visor and an arm blaster." |
| `brute.png` | Style line + "Wide heavy robot with huge fists and two shoulder cannons." |
| `colossus.png` | Style line + "Giant walking mech the height of a 5-story building, torso with five horizontal floor bands, one glowing eye bar, arm cannons." |

## Backgrounds and screens (optional)

| File | Size | Prompt |
|---|---|---|
| `www/img/title-bg.png` | 1080×1920 | Style line + "Endless dark neon grid floor fading into fog at a glowing horizon, a faint giant robot silhouette far away." |
| `www/img/armory-bg.png` | 1080×1920 | Style line + "Dark weapons rack wall with soft neon strip lights, empty center." |
| `www/img/hunter-mode.png` | 1024×1024 | Style line + "Three bright red laser dots in a triangle on a transparent background." |

## Concept art matching the 3D models

Use these for posters, loading screens or the Play Store page. Size 1600×1000 unless noted.

| File | Prompt |
|---|---|
| `concept-mite.png` | Style line + "Tiny armored beetle robot with a glowing ring around its shell, two bright eyes and blurred hover wings, buzzing at a person's eye level, macro shot." |
| `concept-wasp.png` | Style line + "Small flying robot drone with a slim body, glowing tail stinger and two ducted rotors with glowing rims, banking in flight." |
| `concept-hound.png` | Style line + "Four-legged robot hound with a wedge head, glowing eye slits and a glowing spine strip, crouched to pounce." |
| `concept-trooper.png` | Style line + "Human-sized robot soldier with a rounded helmet, glowing visor, chest stripe and backpack vents, holding a rifle." |
| `concept-brute.png` | Style line + "Hulking robot with huge fists, glowing knuckles, a glowing chest core and two shoulder cannons." |
| `concept-colossus.png` (1000×1600) | Style line + "Giant walking robot as tall as a 5-story building: tower torso with five glowing floor bands and lit windows, arm cannons, antenna beacon, seen from street level." |
| `concept-drones.png` | Style line + "Three small four-rotor sentry drones hovering in a row: one with a sensor ball, one with a glowing shield ring, one with twin cannons. Friendly, protective look." |
| `concept-portal.png` | Style line + "A glowing rift opening on a printed paper marker lying on a wooden table, jagged shards around it, a small robot climbing out." |

## Printed sheets (optional artwork)

The sheets are made by `tools/make_markers.py`. Their frames already have a unique pattern, which ARCore needs to track them. If you add artwork, keep the white square around the QR code clear and keep strong shapes in the frame.

| File | Size | Prompt |
|---|---|---|
| `sheet-header.png` | 2480×300 | Style line + "Wide banner: neon grid floor with three tiny robots peeking over the edge, space for a title on the left." |
