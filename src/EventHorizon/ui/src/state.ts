import type { Answers, Body, Crumb, Detail, DriveCard, Facts, Mode, Section, Settings, View, World } from './model';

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
  /** Chosen in Gravity Well and in Duplicate Files. Nothing is ever in here unless the person put it there. */
  pick: new Map<string, World>(),
  data: null as View | null,
  facts: null as Facts | null,
  /** Something found by searching that is too small to be in orbit, shown anyway. */
  guest: null as World | null,
  query: '', literal: [] as string[],
  found: null as Answers | null,
  scan: null as { drive: string; files: number; folders: number; bytes: number; at: string; first: boolean } | null,
  compare: null as { done: number; total: number } | null,
  settings: { motion: true, dim: false, explorerUnits: true, showHidden: true, findDuplicates: true, startWithWindows: false, skip: [] } as Settings,
  version: '',
  maximized: false,
};

export const card = (root = S.drive) => S.drives.find(d => d.root === root);
export const letter = (root = S.drive) => root.slice(0, 2);
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** True when nothing should orbit. */
export const calm = () => reduced || !S.settings.motion;
