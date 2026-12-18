// Predator Scope — the one place for version, links and game data.
export const VERSION = '1.3.0';
export const APP_NAME = 'Predator Scope';
export const REPO = 'laser-tag-ar';
export const OWNER = 'gnotesamsung7-hue';
export const APK_URL = `https://github.com/${OWNER}/${REPO}/releases/latest/download/${REPO}.apk`;

// Set to true after dropping the images from ART_PROMPTS.md into www/img/.
export const ART = { weapons: false, bots: false };

// Weapons. dmg = per beam, rate = shots per second while the trigger is held.
// spread = degrees, pellets = beams per shot, giant = damage multiplier vs Brute and Colossus.
// pvp = damage per shot to a player in PvP (out of 100 health).
export const WEAPONS = [
  { id: 'pulse',   name: 'Pulse Pistol',  cost: 0,     dmg: 1,   rate: 3,   pellets: 1, spread: 0,   pierce: false, splash: false, giant: 1, beam: 0.010, life: 0.12, sound: 'pulse', pvp: 10,   info: 'Steady sidearm. Free.' },
  { id: 'twin',    name: 'Twin Blaster',  cost: 800,   dmg: 1,   rate: 5,   pellets: 2, spread: 0.6, pierce: false, splash: false, giant: 1, beam: 0.009, life: 0.10, sound: 'twin', pvp: 7,    info: 'Two beams per shot.' },
  { id: 'smg',     name: 'Plasma SMG',    cost: 2000,  dmg: 0.8, rate: 10,  pellets: 1, spread: 0.8, pierce: false, splash: false, giant: 1, beam: 0.007, life: 0.06, sound: 'smg', pvp: 4,     info: 'Hold for a stream of bolts.' },
  { id: 'scatter', name: 'Scatter Beam',  cost: 3500,  dmg: 0.7, rate: 1.6, pellets: 6, spread: 3.5, pierce: false, splash: false, giant: 1, beam: 0.008, life: 0.10, sound: 'scatter', pvp: 22, info: 'Six beams. Great on tiny Mites.' },
  { id: 'rail',    name: 'Rail Lance',    cost: 6000,  dmg: 12,  rate: 0.8, pellets: 1, spread: 0,   pierce: true,  splash: false, giant: 1.5, beam: 0.02, life: 0.35, sound: 'rail', pvp: 45,    info: 'Goes through every bot in line.' },
  { id: 'nova',    name: 'Nova Cannon',   cost: 9000,  dmg: 6,   rate: 1,   pellets: 1, spread: 0,   pierce: false, splash: true,  giant: 1.5, beam: 0.03, life: 0.20, sound: 'nova', pvp: 38,    info: 'Blast hurts bots near the hit.' },
  { id: 'titan',   name: 'Titan Breaker', cost: 15000, dmg: 25,  rate: 0.5, pellets: 1, spread: 0,   pierce: true,  splash: false, giant: 3, beam: 0.05, life: 0.45, sound: 'titan', pvp: 80,   info: 'Triple damage on giants.' },
];

// Bots, from miniscule to a 5-story giant. size = height in meters.
// dist = spawn distance range (m), fire = seconds between shots (0 = no gun).
export const BOTS = {
  mite:     { name: 'Mite',       size: 0.06, hp: 1,   pts: 60,  dist: [1.4, 2.4], fly: true,  speed: 0.5, fire: 0,   label: 'Miniscule · 6 cm' },
  wasp:     { name: 'Wasp Drone', size: 0.3,  hp: 2,   pts: 20,  dist: [4, 7],     fly: true,  speed: 1.1, fire: 6,   label: 'Small · 30 cm' },
  hound:    { name: 'Hound',      size: 0.9,  hp: 4,   pts: 25,  dist: [8, 14],    fly: false, speed: 2.2, fire: 0,   label: 'Runner · 0.9 m' },
  trooper:  { name: 'Trooper',    size: 2,    hp: 8,   pts: 40,  dist: [12, 20],   fly: false, speed: 1.0, fire: 4.5, label: 'Soldier · 2 m' },
  brute:    { name: 'Brute',      size: 4.5,  hp: 22,  pts: 90,  dist: [20, 30],   fly: false, speed: 0.8, fire: 5,   label: 'Heavy · 4.5 m' },
  colossus: { name: 'Colossus',   size: 16,   hp: 140, pts: 500, dist: [48, 60],   fly: false, speed: 0.7, fire: 3.5, label: 'Giant · 5 stories', boss: true },
};
export const BOT_TYPES = Object.keys(BOTS);

// Enemy shots: speed m/s, radius m, damage to the shield.
export const SHOTS = {
  wasp:     { speed: 7,  r: 0.08, dmg: 5 },
  trooper:  { speed: 9,  r: 0.11, dmg: 7 },
  brute:    { speed: 8,  r: 0.22, dmg: 12 },
  colossus: { speed: 11, r: 0.6,  dmg: 22 },
};

// Neon presets, orange to purple (hue degrees).
export const NEON = [
  { name: 'Orange', hue: 22 }, { name: 'Amber', hue: 42 }, { name: 'Lime', hue: 95 },
  { name: 'Toxic', hue: 135 }, { name: 'Cyan', hue: 185 }, { name: 'Blue', hue: 215 },
  { name: 'Violet', hue: 255 }, { name: 'Purple', hue: 282 },
];

export const CROSSHAIRS = ['classic', 'ring', 'chevron', 'scope'];

// PvP match length in seconds, and the wait before a tagged-out player is back.
export const PVP = { duration: 300, respawn: 5, maxPlayers: 3 };

// Drone sentries (v1.3.0). Model: Mark's own 3D scan of his drone (models/drone.glb).
// Stats at level 0; each upgrade level adds 25% (armor = health of the drone).
export const DRONES = [
  { id: 'scout',    name: 'Scout',    cost: 3000,  pod: 'pod_scout',    hue: 190, dmg: 0.5, rate: 2.2, range: 8,  armor: 20, info: 'Quick light shots at anything close.' },
  { id: 'guardian', name: 'Guardian', cost: 7000,  pod: 'pod_guardian', hue: 140, dmg: 0.6, rate: 1.5, range: 10, armor: 60, info: 'Shield ring blocks shots aimed at you.' },
  { id: 'striker',  name: 'Striker',  cost: 12000, pod: 'pod_striker',  hue: 320, dmg: 2.5, rate: 1.1, range: 14, armor: 30, info: 'Twin cannons that hit hard.' },
];
export const DRONE_UPS = [
  { id: 'dmg', name: 'Damage' }, { id: 'rate', name: 'Fire rate' }, { id: 'range', name: 'Range' }, { id: 'armor', name: 'Armor' },
];
export const DRONE_UP_COST = [500, 900, 1500, 2400, 4000]; // price of level 1..5
export const DRONE_MAX_LV = 5;

// Printed markers: physical size of the QR code itself (finder-pattern corners), and of the whole image for ARCore.
export const MARKERS = { portalQR: 0.0704, portalImg: 0.135, anchorQR: 0.0938, anchorImg: 0.18 };
