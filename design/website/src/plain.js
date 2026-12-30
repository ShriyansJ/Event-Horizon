import { clamp, step } from '@app/math';

/* Where the film can't run, because there is no graphics card for it or because the card gave up: pictures of the film, one over the other.
   Like the film they follow from the scroll position, and each is only fetched when the page comes near it. */

const AT = 'website/stills/', DISCS = ['amber', 'blue', 'white', 'red'];
/** The picture, the chapter it is for, and how much of it shows. */
const LAYERS = [
  ['size', 'size', q => step(.15, .85, q.a)], ['age', 'age', q => step(.15, .85, q.a)],
  ['drag', 'drag', q => step(.15, .85, q.a)], ['back', 'drag', q => step(1.72, 2.1, q.c)],
  ['free', 'free', q => step(.15, .85, q.a)],
  ['now', 'time', q => step(.15, .85, q.a)], ['time', 'time', q => step(.12, .30, q.t) * (1 - step(.78, .94, q.t))],
  ['type', 'type', q => step(.15, .85, q.a)],
  ['end', 'end', q => step(.25, .95, q.a)],
];

export function makePlain(after, win) {
  let layers = null, disc = null;
  const fetched = (e, name) => { const i = new Image(); i.src = AT + name + '.webp'; const show = () => { if (e.name !== name) return; e.style.backgroundImage = `url("${i.src}")`; e.classList.add('plain-in'); }; e.name = name; i.decode().then(show, show); };
  function make() {
    const box = document.createElement('div');
    box.id = 'plain'; box.setAttribute('aria-hidden', 'true');
    layers = LAYERS.map(([name, id, f]) => { const e = document.createElement('div'), i = document.createElement('i'); e.className = 'plain-' + name; e.append(i); box.append(e); return { name, id, f, e, i, o: -1 }; });
    after.after(box);
  }
  /** go: how far each chapter is. now: which colour of the disc is chosen. */
  return (go, V, tall, now) => {
    if (!layers) make();
    const dark = go('more').a > .5, app = go('app'), all = layers.map(l => l.name !== 'end' && dark ? 0 : l.f(go(l.id)));
    // whatever is behind a whole picture needs no drawing
    const top = all.lastIndexOf(1);
    layers.forEach((l, i) => {
      const o = i < top ? 0 : Math.round(all[i] * 100) / 100, q = go(l.id), name = (tall ? 'n-' : '') + l.name;
      if (o !== l.o) { l.o = o; l.e.style.opacity = o; l.e.style.visibility = o ? 'visible' : 'hidden'; }
      if (l.i.name !== name && q.c > -1.2 && q.l < 1) fetched(l.i, name);
    });
    // the app's window is the real one, with a picture of what is inside it
    win.style.opacity = step(.05, .5, app.a);
    if (app.c > -1.2 && !dark && disc !== now) { disc = now; fetched(win, 'win-' + DISCS[clamp(now || 0, 0, 3)]); }
  };
}
