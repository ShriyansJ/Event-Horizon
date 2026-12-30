/* Finding the way through the chapters: the small orbit on the right, links from one chapter to another, the address, and the keyboard */

export function startNav(page) {
  const { site, scroller, order, ch, V, reduced } = page, find = s => site.querySelector(s), nav = find('#nav'), dip = find('#nav-dip'), skip = find('.nav-skip');

  /* ---------- the orbit ---------- */

  const list = nav.querySelector('ol'), marks = order.map(c => {
    let a = list.querySelector(`a[href="#${c.id}"]`);
    if (!a) { const li = document.createElement('li'); li.innerHTML = '<a><span></span></a>'; a = li.firstChild; a.href = '#' + c.id; a.firstChild.textContent = c.e.querySelector('h1, h2')?.textContent ?? c.id; }
    return { c, a, li: a.parentNode, name: a.querySelector('span') };
  }), links = [...site.querySelectorAll('header .nav-link')];
  let bar = 0, shown = [], key = '', now = null, box = null, hush = 0;
  /** Only the chapters that are really there, in the order they have on the page. */
  function build() {
    const here = marks.filter(m => m.c.e.offsetHeight), k = here.map(m => m.c.id).join();
    bar = scroller.offsetWidth - scroller.clientWidth; nav.style.setProperty('--nav-bar', bar + 'px');
    if (k === key) return;
    key = k; shown = here; list.replaceChildren(...here.map(m => m.li));
    here.forEach((m, i) => { const t = (i + .5) / here.length; m.a.style.setProperty('--x', (1 - 4 * t * (1 - t)).toFixed(3)); });
    for (const l of links) l.hidden = !here.some(m => m.a.hash === l.hash);
  }
  const say = m => {
    clearTimeout(hush); for (const o of marks) o.li.classList.toggle('nav-said', o === m);
    if (m) hush = setTimeout(say, 1700); else box = null;
    if (m && nav.offsetWidth) hold(m);
  };
  // the names of planets make way for the name of the chapter
  const hold = m => { const r = m.name.getBoundingClientRect(), s = site.getBoundingClientRect(); box = [r.left - s.left + 10, r.top - s.top, r.right - s.left, r.bottom - s.top]; };
  for (const m of marks) for (const [on, off] of [['pointerenter', 'pointerleave'], ['focus', 'blur']]) { m.a.addEventListener(on, () => hold(m)); m.a.addEventListener(off, () => { box = null; }); }
  page.keep = () => [[V.W - (nav.offsetWidth ? 32 + bar : 14), 0, V.W, V.H], ...(box ? [box] : [])];

  /* ---------- from one chapter to another ---------- */

  /** Where a chapter is best seen: as far into its stay as its data-land says, so that its words are there and its picture is complete. For a list that just goes by, land is in screens from its top. */
  const land = c => Math.max(0, Math.min(scroller.scrollHeight - V.H, c.e.offsetTop + (c.e.matches('.flow') ? (c.e.dataset.land ?? 0) * V.H : (c.e.dataset.land ?? .1) * (c.e.offsetHeight - V.H))));
  let trip = 0, moving = false, moved = false;
  const cut = to => { scroller.scrollTop = to; page.jump(); };
  const stop = () => { moved = true; if (moving) { trip++; moving = false; dip.classList.remove('nav-dark'); } };
  for (const e of ['wheel', 'touchstart', 'pointerdown']) scroller.addEventListener(e, stop, { passive: true });
  function travel(id) {
    const c = ch[id];
    if (!c?.e.offsetHeight) return false;
    const to = land(c), from = scroller.scrollTop, far = Math.abs(to - from) / V.H, me = ++trip;
    moved = moving = true;
    dip.classList.remove('nav-dark');
    if (reduced || far < .01) { cut(to); moving = false; }
    else if (far > 4.6) {
      dip.classList.add('nav-dark');
      setTimeout(() => { if (me !== trip) return; cut(to); setTimeout(() => { if (me === trip) { moving = false; dip.classList.remove('nav-dark'); } }, 90); }, 200);
    } else {
      const long = Math.min(1500, 450 + far * 270); let begun = 0;
      requestAnimationFrame(function go(t) {
        if (me !== trip) return;
        begun ||= t;
        const k = Math.min(1, (t - begun) / long);
        scroller.scrollTop = from + (to - from) * (k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);
        if (k < 1) requestAnimationFrame(go); else moving = false;
      });
    }
    // the keyboard comes along, the way it does with ordinary links
    c.e.tabIndex = -1; c.e.focus({ preventScroll: true });
    c.e.addEventListener('blur', () => c.e.removeAttribute('tabindex'), { once: true });
    return true;
  }
  page.travel = travel;
  site.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (travel(a.hash.slice(1)) && a === skip) { const b = find('#end .btn'); let n = 0; (function wait() { if (seen(b)) b.focus({ preventScroll: true }); else if (++n < 200) requestAnimationFrame(wait); })(); }
  });

  /* ---------- the keyboard ---------- */

  const seen = e => { const w = e.closest('[data-on]'); return !w || +getComputedStyle(w).opacity > .5; };
  // Whatever gets the keyboard is brought into view: the words of other chapters are only faded out, so they can be reached and read aloud
  scroller.addEventListener('focusin', e => {
    const c = ch[e.target.closest?.('.ch')?.id];
    if (!c || e.target === c.e || !e.target.matches(':focus-visible')) return;
    const hidden = !seen(e.target);
    setTimeout(() => { if (hidden) cut(land(c)); else if (Math.abs(scroller.scrollTop - page.y) > 3 * V.H) page.jump(); });
  });
  // only #scroll moves, so the keys that scroll are handed to it when nothing else has the keyboard
  addEventListener('keydown', e => {
    const k = e.key, page_ = ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(k);
    if (e.defaultPrevented || !page_ && k !== ' ' || e.ctrlKey || e.metaKey || e.altKey) return;
    stop();
    const at = document.activeElement;
    if (!at || at === document.body) scroller.focus({ preventScroll: true });
    else if (page_ && !scroller.contains(at)) { e.preventDefault(); const H = V.H, y = scroller.scrollTop; scroller.scrollTo({ top: { ArrowDown: y + 60, ArrowUp: y - 60, PageDown: y + H * .88, PageUp: y - H * .88, Home: 0, End: 1e7 }[k], behavior: reduced ? 'auto' : 'smooth' }); }
  });

  /* ---------- the address ---------- */

  let later = 0;
  const wanted = () => ch[decodeURIComponent(location.hash.slice(1))];
  const write = () => { try { history.replaceState(history.state, '', now === shown[0] ? location.pathname + location.search : now.a.hash); } catch { /* a page inside another page may have no address */ } };
  addEventListener('hashchange', () => { if (wanted()) travel(wanted().id); });
  // a link to a chapter opens there. The browser goes to its first line by itself, and once more when everything has loaded
  const open = () => { const c = wanted(); if (c?.e.offsetHeight && !moved) cut(land(c)); };
  open(); document.fonts.ready.then(open); addEventListener('load', () => setTimeout(open));

  /* ---------- where you are ---------- */

  let was = -1, awake = false;
  /** Goes along for as long as the film moves, and then stops. */
  const wake = () => { if (!awake) { awake = true; requestAnimationFrame(look); } };
  function look() {
    const y = page.y;
    awake = Math.abs(scroller.scrollTop - y) > .5;
    if (awake) requestAnimationFrame(look);
    if (y === was) return;
    was = y;
    let m = shown[0];
    for (const o of shown) if (y - o.c.top >= -.45 * V.H) m = o;
    nav.classList.toggle('nav-off', !!ch.end && page.go('end').t > .5);
    if (m === now) return;
    const first = !now; now = m;
    for (const o of marks) o === m ? o.a.setAttribute('aria-current', 'true') : o.a.removeAttribute('aria-current');
    for (const l of links) l.hash === m.a.hash ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current');
    if (first) return;
    // where words stand on the right there is no room for a name, and a list has its title beside it anyway
    say(m.c.e.matches('.flow') || m.c.e.querySelector('.right') ? null : m);
    clearTimeout(later); later = setTimeout(write, 350);
  }
  scroller.addEventListener('scroll', wake, { passive: true });
  new ResizeObserver(() => { build(); was = -1; wake(); }).observe(site);
  build(); look();
}
