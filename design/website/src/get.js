/* Everything round the download: what comes after the click, what to do without Windows, and the questions */

const FILE = 'https://github.com/ShriyansJ/Event-Horizon/releases/latest/download/Event-Horizon-Setup.exe', RELEASES = 'https://github.com/ShriyansJ/Event-Horizon/releases', HERE = 'https://event-horizon.shriyans.workers.dev/';
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];

/** Can this be a Windows PC? Whatever can't be told counts as one, so nobody loses the download. */
export function onWindows({ userAgent = '', userAgentData } = {}) {
  const p = userAgentData?.platform;
  if (p && p !== 'Unknown') return p === 'Windows';
  return /Windows NT/.test(userAgent) || !/Android|iPhone|iPad|iPod|Macintosh|CrOS|Linux|X11|Windows Phone/.test(userAgent);
}

export function startGet(page) {
  const { site, scroller, order, reduced } = page, windows = onWindows(navigator);

  /* ---------- the panel in the corner ---------- */

  const box = document.createElement('section'), said = document.createElement('div');
  box.id = 'get-next'; box.hidden = true; box.tabIndex = -1; box.setAttribute('aria-labelledby', 'get-title');
  said.className = 'get-said'; said.setAttribute('role', 'status');
  site.append(box, said);
  let from = null;
  // the same words twice in a row would not be read out again
  const tell = t => { said.textContent = ''; setTimeout(() => { said.textContent = t; }, 60); };
  function show(title, html, link, keys) {
    from = link;
    box.innerHTML = `<h2 id="get-title">${title}</h2><button class="get-close" type="button" aria-label="Close"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11"/></svg></button>${html}`;
    // hidden for a moment, so that it comes in again when it was open already
    box.hidden = true; void box.offsetWidth; box.hidden = false; box.scrollTop = 0;
    copies(box);
    if (keys) box.focus({ preventScroll: true }); else tell(title + '. ' + ($('[data-say]', box)?.textContent ?? ''));
  }
  function hide() { const inside = box.contains(document.activeElement); box.hidden = true; if (!inside) return; from?.focus({ preventScroll: true }); if (document.activeElement !== from) scroller.focus({ preventScroll: true }); }
  box.addEventListener('click', e => { if (e.target.closest('.get-close')) hide(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden && !e.defaultPrevented) hide(); });

  /* ---------- copying ---------- */

  /** Only a click may copy, and only on a secure page. False when it didn't work. */
  const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
  const pick = e => { const r = document.createRange(), s = getSelection(); r.selectNodeContents(e); s.removeAllRanges(); s.addRange(r); };
  function copies(root) {
    for (const line of $$('.get-code', root)) {
      const b = document.createElement('button'), code = $('code', line), what = code.dataset.what ?? 'the text';
      b.type = 'button'; b.className = 'get-copy'; b.textContent = 'Copy'; b.setAttribute('aria-label', 'Copy ' + what);
      b.addEventListener('click', async () => {
        const ok = await copy(code.textContent);
        if (!ok) pick(code);
        b.textContent = ok ? 'Copied' : 'Selected'; tell(ok ? 'Copied' : 'Selected. Copy it with your keyboard.');
        clearTimeout(b.t); b.t = setTimeout(() => { b.textContent = 'Copy'; }, 2400);
      });
      line.append(b);
    }
  }
  const command = $('#get-command'), print = $('#get-print');
  command.dataset.what = 'the command'; print.dataset.what = 'the fingerprint';
  copies($('#questions'));

  /* ---------- after the click ---------- */

  const code = (e, what) => `<p class="get-code"><code data-what="${what}">${e.innerHTML}</code></p>`;
  const again = `<p class="get-small">Nothing in your downloads? <a href="${FILE}">Try again</a></p>`;
  const steps = `<ol data-say><li><span>Open <b>Event-Horizon-Setup.exe</b> from your downloads.</span></li>
    <li><span>Windows may say “Windows protected your PC”, because the installer isn’t signed yet. Choose <b>More info</b>, then <b>Run anyway</b>.</span></li>
    <li><span>Click through to <b>Finish</b>, and the app opens.</span></li></ol>
    <details><summary>Check the file first</summary>
    <p>Run this in PowerShell:</p>${code(command, 'the command')}
    <p>The fingerprint (SHA-256) of version 1.2.0:</p>${code(print, 'the fingerprint')}
    <p class="get-small">Capital letters make no difference. A newer version has another one: see <a href="${RELEASES}">the releases page</a>.</p></details>${again}`;
  const carry = `<p data-say>It only runs on Windows 10 and 11. Copy the file to a PC and open it there.</p>${again}`;
  site.addEventListener('click', e => {
    const a = e.target.closest?.('a[href$="/Event-Horizon-Setup.exe"]');
    // the link does its own work: this only says what comes next. A click made with a key has no number
    if (a) show('Your download has started', windows ? steps : carry, box.contains(a) ? from : a, !e.detail);
  });

  /* ---------- without Windows ---------- */

  async function send(link, keys) {
    if (navigator.share) try { await navigator.share({ title: 'Event Horizon', text: 'A free storage manager for Windows', url: HERE }); return; } catch (e) { if (e.name === 'AbortError') return; }
    if (await copy(HERE)) return show('The address is copied', `<p data-say>Send it to yourself, then open it on your PC.</p><p class="get-small">${HERE.slice(8, -1)}</p>`, link, keys);
    show('Open this on your PC', `<p data-say>Copy the address and send it to yourself.</p><input readonly aria-label="Address of this website" value="${HERE}">`, link, keys);
    const i = $('input', box); i.focus({ preventScroll: true }); i.select();
  }
  if (!windows) {
    const any = `<a href="${FILE}">Download it anyway</a>`, note = $('#hero .go span'), what = $('#end .get-what'), needs = $('#end .get-needs');
    for (const a of $$('a[href$="/Event-Horizon-Setup.exe"]', site)) {
      // still a link, so that holding it down offers to copy the address
      a.textContent = a.matches('.btn') ? 'Send it to your PC' : 'Send to PC'; a.href = HERE; a.setAttribute('role', 'button');
      a.addEventListener('click', e => { e.preventDefault(); send(a, !e.detail); });
      a.addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); a.click(); } });
    }
    if (note) { note.className = 'get-any'; note.innerHTML = `It runs on Windows 10 and 11. ${any}`; }
    if (what) what.innerHTML = 'It runs on Windows 10 and 11.<br>Free and open source.';
    if (needs) { needs.classList.add('get-any'); needs.innerHTML = `Version 1.2.0, 36 MB. ${any}`; }
    $('#end .get-warn')?.remove();
  }

  /* ---------- the questions ---------- */

  // an open question moves whatever is below it
  new ResizeObserver(() => { for (const c of order) { c.top = c.e.offsetTop; c.n = c.e.offsetHeight / page.V.H; } }).observe($('#questions'));
  $('a[href="#get-warns"]')?.addEventListener('click', e => {
    e.preventDefault();
    const q = $('#get-warns'), first = $('summary', q);
    q.open = true;
    scroller.scrollTo({ top: scroller.scrollTop + first.getBoundingClientRect().top - scroller.getBoundingClientRect().top - page.V.H * .16, behavior: reduced ? 'auto' : 'smooth' });
    first.focus({ preventScroll: true });
  });
}
