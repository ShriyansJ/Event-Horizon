import type { V2, V3 } from './math';

/* ---------- what the program sends ---------- */

export interface World {
  key: string; name: string; file: string; in: string; cat: number; folder: boolean; bytes: number; files: number; days: number;
  group: boolean; lock?: string; care: boolean; kept?: 'yes' | 'holds';
  /** In What Grew: how many bytes it has gained, or lost when below zero. */
  by?: number;
  audio: boolean; online: boolean; hidden: boolean; note?: string;
  /** When a program was last opened, as far as Windows knows. */
  usedUtc?: string;
}
export interface DriveCard {
  root: string; label: string; total: number; free: number; system: boolean; removable: boolean; scannedUtc?: string; partial: boolean;
  denied: number; read: number; files: number; folders: number; byCategory: number[];
}
export interface Crumb { name: string; path: string }
export interface Bundle { id: string; title: string; text: string; act: 'recycle' | 'uninstall' | 'move' | 'windows' | 'copies' | 'similar' | 'moveto'; bytes: number; count: number; items: World[] }
export interface View {
  drive: string; section: string; key: string; worlds: World[]; bytes: number; count: number; bin: World[]; rows: World[]; bundles: Bundle[]; crumbs: Crumb[]; links: [string, string][]; compared: boolean; difference?: Difference;
  /** The drive that things could move to, and how much room it has. */
  to?: string; room?: number;
  /** When the photos were last looked at. */
  lookedUtc?: string;
}
/** The state of a drive in a few words: how much it gained since then, what could go, and in how many days it is full. */
export interface Brief { drive: string; with?: string; net: number; grew: World[]; safe: number; movable: number; to?: string; fullIn?: number }
/** A drive at every moment that is remembered, the oldest first and now at the end. */
export interface Past { drive: string; times: string[]; used: number[]; worlds: { world: World; bytes: number[] }[] }
export interface Shots { count: number; items: World[] }
export interface Cleanup { whenUtc: string; how: 'bin' | 'back' | 'emptied' | 'gone' | 'moved'; drive: string; bytes: number; count: number; names: string[]; to?: string }
export interface HistoryPage { freed: number; thisMonth: number; best: number; times: number; sinceUtc?: string; months: { month: string; freed: number }[]; entries: Cleanup[] }
export type Disc = 'amber' | 'blue' | 'white' | 'red';
export interface Difference { with: string; net: number; others: string[]; shrank: World[] }
/** A list that would free a certain amount. The first tiers are called safe, likely and yours. */
export interface Plan { drive: string; goal: number; bin: number; found: number; chosen: string[]; tiers: Bundle[] }
export interface Facts { drive: string; large: number; apps: number; copies: number; temporary: number; bin: number; binCount: number; binLimit: number; well: number; grew: number; compared: boolean }
export interface MapPart { cat: number; bytes: number; items: World[] }
export interface Verdict { level: 'safe' | 'likely' | 'think' | 'keep' | 'uninstall'; title: string; text: string }
export interface Detail {
  world: World; kind: string; length: number; folders: number; createdUtc?: string; modifiedUtc?: string; verdict?: Verdict; guard: 'free' | 'ask' | 'no'; guardText: string;
  preview?: 'image' | 'video' | 'audio' | 'text' | 'thumb'; text?: string; contents: World[]; inside: number; uninstall?: string; copies: string[]; missing: boolean;
}
export interface Listing { path: string; crumbs: Crumb[]; count: number; bytes: number; largest: number; from: number; rows: World[] }
export interface Answers { chips: { said: string; label: string }[]; count: number; bytes: number; hits: World[] }
export interface Done { outcome: 'Done' | 'Partly' | 'Refused' | 'Changed' | 'Missing' | 'TooBig' | 'BinFull' | 'InUse' | 'Denied' | 'Failed'; text: string; gone: string[]; bytes: number }
export interface Settings { motion: boolean; dim: boolean; explorerUnits: boolean; showHidden: boolean; findDuplicates: boolean; startWithWindows: boolean; updates: boolean; disc: Disc; sounds: boolean; brief: boolean; watch: boolean; watchBelow: number; skip: string[]; keep: string[] }

/* ---------- kinds of file ---------- */

export interface Category { key: string; name: string; color: string }
export const CATS: Category[] = [
  { key: 'games', name: 'Games', color: '#e0a066' }, { key: 'video', name: 'Videos', color: '#86aee6' }, { key: 'apps', name: 'Applications', color: '#b4bec9' }, { key: 'image', name: 'Images', color: '#dcc08a' },
  { key: 'zip', name: 'Archives', color: '#c08468' }, { key: 'doc', name: 'Documents', color: '#ece6da' }, { key: 'other', name: 'System and other', color: '#8d919c' },
];

/** Each kind keeps its surface, and each planet of that kind gets one of these pairs of colours. */
export const PAIRS: [string, string][][] = [
  [['#e2a064', '#7a3a1a'], ['#e0c79c', '#8f6844'], ['#cf6b3c', '#451d13'], ['#e9c668', '#94601f'], ['#c79a8c', '#5d3242']],
  [['#86aee6', '#23407c'], ['#a4ccd8', '#2c6274'], ['#8a97e6', '#2f3478'], ['#c4d6ee', '#5b7fb6'], ['#6fa9c9', '#173a56']],
  [['#c2ccd6', '#4a535e'], ['#cfc6b6', '#5f574a'], ['#93aab6', '#2f4049'], ['#dadfe4', '#737c87']],
  [['#e6c98c', '#7d5a28'], ['#b9c48e', '#4c5e34'], ['#d9b8a2', '#6e4a4e'], ['#efdcb4', '#a0703c']],
  [['#c98a6a', '#4c261c'], ['#b3a092', '#463833'], ['#c0684c', '#38171a'], ['#d6ab84', '#6a4326']],
  [['#f0ebe0', '#8b9db4'], ['#d6e6ee', '#6d8fab'], ['#ece0cf', '#a08a78']],
  [['#9a9fab', '#393d47'], ['#aca298', '#48413a'], ['#8397a2', '#2a353d']],
];

/* ---------- orbits ---------- */

/** How far out each orbit is, and what it means: the longer since a thing changed, the closer it has drifted. */
export const RINGS: { r: number; name: string; days: number }[] = [
  { r: 8.6, name: 'Over 2 years', days: 730 }, { r: 10.3, name: '1 to 2 years', days: 365 }, { r: 12.1, name: 'This year', days: 30 }, { r: 13.9, name: 'This month', days: 0 },
];
/** Deleted things wait in the closest orbit of all. */
export const BIN_ORBIT = 7.6;
export const ringOf = (days: number) => RINGS.findIndex(r => days >= r.days);

/** What a planet's surface is made from. */
export interface Face { k: number; seed: number; col: V3; col2: V3; v: [number, number, number, number]; rv: [number, number, number, number]; tilt: V3; sp: number }

export interface Projected { x: number; y: number; z: number; hid: number; s: number }
export type Place = 'std' | 'rt' | 'lf' | 'up' | 'dn' | 'ne' | 'nw' | 'se' | 'sw' | 'top' | 'low' | 'nr' | 'nl' | 'none';

/** On its way into the hole. */
export interface Fall { t: number; d: number; r0: number; a0: number; K: number; y: number; gone: boolean; ox: number; oy: number; h0: number; p0: V3 | null; hit: boolean; amt: number }
/** On its way to its own orbit from somewhere else. */
export interface Flight { t: number; d: number; from: V3; turn: number; grow: boolean; hot: boolean }
/** On its way out of the picture. */
export interface Ghost { m: 'fade' | 'open' | 'gather' | 'away'; t: number; d: number; from?: V3; to?: V3; dir?: number; o?: number }

export interface Patch { x: number; y: number; w: number; s: number; dk: number }

/** One planet: what it stands for, and everything about how it is drawn right now. */
export interface Body {
  id: number; w: World; el: HTMLButtonElement; ring: number;
  /** ok: in its own orbit. bin: in the Recycle Bin. gone: deleted for good, or no longer wanted in the picture. */
  st: 'ok' | 'bin' | 'gone';
  /** Where in its orbit, and how far it has been nudged from there to make room. */
  ph: number; nu: number; r: number;
  /** Size on screen before perspective, and what it is growing or shrinking towards. */
  dia: number; diaTo: number;
  op: number; wait: number; ember: number; heat: number; pull: V3 | null; pop: number | null; k: number;
  pos: V3 | null; p: Projected | null; drawn: boolean; shown: number;
  fall: Fall | null; fly: Flight | null; gh: Ghost | null; back: { t: number; x: number; y: number } | null;
  face: Face | null; ny: number;
  /** Half its height, half its width with rings, and half its height with rings, in pixels. */
  h: number; rw: number; vh: number;
  /** Widths of its size and its name as text. */
  fw: number; tw: number; big: boolean;
  lp: Place | null; want: Place | null; lt: number; tg: V2;
  /** Dark patches behind its size and its name, where they sit on bright gas. */
  lb: [Patch, Patch];
  last: { v?: boolean; t?: string; o?: number; d?: number; l?: number; ny?: number; text?: string };
}

export type Section = 'overview' | 'storage' | 'large' | 'apps' | 'dup' | 'temp' | 'grew' | 'bin' | 'settings' | 'well' | 'search' | 'similar' | 'unused' | 'moveto' | 'time' | 'history';
export type Mode = 'orbit' | 'galaxy' | 'explorer' | 'treemap';
