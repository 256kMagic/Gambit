'use strict';
// Browser bar (#bar) or console panel (#console) of a Maxwell viewer window.
// Page text only ever goes in through textContent.
(() => {
  const $ = id => document.getElementById(id);
  const panel = location.hash === '#console';
  const call = (op, data) => window.webBar.call(op, data).catch(() => ({}));
  let state = {}, editing = false, filter = 'all', entries = [];

  function draw(next) {
    state = next || state;
    $('back').disabled = !state.canBack;
    $('forward').disabled = !state.canForward;
    $('reload').innerHTML = state.loading ? '&#10005;' : '&#8635;';
    $('reload').title = state.loading ? 'Stop · Esc' : 'Reload · F5';
    $('reload').setAttribute('aria-label', state.loading ? 'Stop' : 'Reload');
    if (!editing) $('address').value = state.url || '';
    const lock = $('lock');
    lock.className = 'lock ' + (state.security || '');
    lock.textContent = { secure: 'Secure', insecure: 'Not secure', local: 'Local' }[state.security] || '';
    $('console').hidden = $('shot').hidden = !state.preview;
    $('console').classList.toggle('open', !!state.consoleOpen);
    const problems = state.errors || 0;
    $('count').hidden = !problems;
    $('count').textContent = problems > 99 ? '99+' : String(problems);
    $('external').disabled = !state.url;
  }

  function row(entry) {
    const li = document.createElement('li');
    li.className = entry.level;
    const text = document.createElement('span');
    text.className = 'text';
    text.textContent = entry.text;
    li.append(text);
    if (entry.source) {
      const source = document.createElement('span');
      source.className = 'source';
      source.textContent = entry.source;
      li.append(source);
    }
    return li;
  }
  const shown = () => entries.filter(e => filter === 'all' || e.level === 'error' || e.level === 'warning' || e.level === 'mark');
  function list() {
    const list = $('entries');
    const end = list.scrollTop + list.clientHeight >= list.scrollHeight - 8;
    list.replaceChildren(...shown().map(row));
    const errors = entries.filter(e => e.level === 'error').length, warnings = entries.filter(e => e.level === 'warning').length;
    $('summary').textContent = [errors && errors + ' error' + (errors === 1 ? '' : 's'), warnings && warnings + ' warning' + (warnings === 1 ? '' : 's')].filter(Boolean).join(' · ');
    $('empty').hidden = entries.some(e => e.level !== 'mark');
    $('send').disabled = !shown().some(e => e.level !== 'mark');
    if (end) list.scrollTop = list.scrollHeight;
  }

  if (panel) {
    $('panel').hidden = false;
    $('all').onclick = () => { filter = 'all'; $('all').classList.add('selected'); $('problems').classList.remove('selected'); list(); };
    $('problems').onclick = () => { filter = 'problems'; $('problems').classList.add('selected'); $('all').classList.remove('selected'); list(); };
    $('clear').onclick = () => call('consoleClear');
    $('hide').onclick = () => call('consoleToggle', { open: false });
    $('send').onclick = async () => {
      $('send').disabled = true;
      const result = await call('consoleSend', { problems: filter === 'problems' });
      $('send').textContent = result.error || 'Added to the message';
      setTimeout(() => { $('send').textContent = 'Add to chat message'; list(); }, 1600);
    };
    window.webBar.on(event => {
      if (event.kind === 'entries') { entries = event.entries; list(); }
    });
    call('consoleList').then(result => { entries = result.entries || []; list(); });
    return;
  }

  $('bar').hidden = false;
  const input = $('address');
  input.addEventListener('focus', () => { editing = true; input.select(); });
  input.addEventListener('blur', () => { editing = false; draw(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { input.value = state.url || ''; input.blur(); call('focusPage'); }
  });
  $('bar').addEventListener('submit', async e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const result = await call('go', { text });
    if (result.error) { $('lock').className = 'lock insecure'; $('lock').textContent = result.error; return; }
    editing = false;
    input.blur();
  });
  $('back').onclick = () => call('back');
  $('forward').onclick = () => call('forward');
  $('reload').onclick = () => call(state.loading ? 'stop' : 'reload');
  $('external').onclick = () => call('external');
  $('devtools').onclick = () => call('devtools');
  $('console').onclick = () => call('consoleToggle', { open: !state.consoleOpen });
  $('shot').onclick = () => call('shot');
  window.webBar.on(event => {
    if (event.kind === 'state') draw(event.state);
    if (event.kind === 'focus') { input.focus(); input.select(); }
  });
  call('state').then(result => { draw(result.state || {}); if (result.state?.blank) input.focus(); });
})();
