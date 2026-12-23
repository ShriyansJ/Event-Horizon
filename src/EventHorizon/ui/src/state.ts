import type { Answers, Body, Brief, Crumb, Detail, DriveCard, Facts, HistoryPage, Mode, Past, Plan, Section, Settings, Shots, View, World } from './model';

/** Where the person is, and what they are looking at. */
export const S = {
  drives: [] as DriveCard[],
  drive: '',
  sec: 'overview' as Section,
  view: 'orbit' as Mode,
  /** Only this category, chosen in the galaxy or in My Storage. */
  cat: null as number | null,
  /** The folder being looked into, shared by the orbits and the explorer. */
  folder: null as string | null,
  /** How many of the largest have been passed over by opening "smaller items", one entry for each time. */
  skip: [] as number[],
  /** The way to the folder the explorer shows. */
  crumbs: [] as Crumb[],
  sel: null as Body | null,
  hover: null as Body | null,
  detail: null as Detail | null,
  /** What is chosen. Nothing is ever in here unless the person put it there, or asked for a list that frees a certain amount. */
  pick: new Map<string, World>(),
  data: null as View | null,
  facts: null as Facts | null,
  /** Set after "free up 50 GB": how much, how much was free at that moment, and the list that would do it. */
  plan: null as { goal: number; from: number; data: Plan } | null,
  /** The earlier scan What Grew compares with, when the person has picked one. */
  since: '',
  /** Something found by searching that is too small to be in orbit, shown anyway. */
  guest: null as World | null,
  query: '', literal: [] as string[],
  found: null as Answers | null,
  scan: null as { drive: string; files: number; folders: number; bytes: number; at: string; first: boolean } | null,
  compare: null as { done: number; total: number } | null,
  /** Set while photos are being looked at for ones that are alike. */
  look: null as { done: number; total: number } | null,
  /** The drive in a few words, for the summary. */
  brief: null as Brief | null,
  /** The drive at earlier moments, and which of them is on the screen. */
  past: null as Past | null, frame: 0,
  /** What has been cleaned up so far. */
  cleaned: null as HistoryPage | null,
  /** The photos and films in the folder that is selected. */
  shots: null as Shots & { key: string } | null,
  settings: { motion: true, dim: false, explorerUnits: true, showHidden: true, findDuplicates: true, startWithWindows: false, updates: true, disc: 'amber', sounds: false, brief: true, watch: false, watchBelow: 10, skip: [], keep: [] } as Settings,
  version: '',
  /** A version newer than this one. */
  newest: '',
  /** Put here by the installer, so a newer version can replace it. */
  installed: false,
  /** How much of a newer version has been downloaded, from the click on "Update now" until the app closes. */
  fetch: null as { done: number; total: number; closing?: boolean } | null,
  /** The tips for the first time still have to be shown. */
  tips: false,
  maximized: false,
};

export const card = (root = S.drive) => S.drives.find(d => d.root === root);
export const letter = (root = S.drive) => root.slice(0, 2);
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** True when nothing should orbit. */
export const calm = () => reduced || !S.settings.motion;
