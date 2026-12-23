/* The line to the program behind the page. A call is a question with one answer; news arrives by itself. */

interface Reply { id?: number; answer?: unknown; error?: string; tell?: string; with?: unknown }
interface Host { postMessage(m: unknown): void; addEventListener(t: 'message', f: (e: { data: Reply }) => void): void }

declare global { interface Window { chrome?: { webview?: Host } } }

const host = window.chrome?.webview;
const waiting = new Map<number, { yes(v: unknown): void; no(e: Error): void }>();
const listeners = new Map<string, ((with_: never) => void)[]>();
let last = 0;

/** Something went wrong that a person should hear about. The message is written for them. */
export class Problem extends Error {}

export function call<T = void>(name: string, with_: object = {}): Promise<T> {
  return new Promise<T>((yes, no) => {
    if (!host) { no(new Problem('This page only works inside Event Horizon.')); return; }
    const id = ++last;
    waiting.set(id, { yes: yes as (v: unknown) => void, no });
    host.postMessage({ id, call: name, with: with_ });
  });
}

export function on<T>(name: string, f: (with_: T) => void) {
  const l = listeners.get(name) ?? [];
  l.push(f as (with_: never) => void);
  listeners.set(name, l);
}

host?.addEventListener('message', ({ data }) => {
  if (data.id !== undefined) {
    const w = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error !== undefined) w?.no(new Problem(data.error)); else w?.yes(data.answer);
  } else if (data.tell) for (const f of listeners.get(data.tell) ?? []) f(data.with as never);
});
