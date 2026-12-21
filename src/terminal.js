'use strict';

// The native UI has its own session. Nothing here writes the chat database.
(() => {
  const names = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity', grok: 'Grok Build', opencode: 'OpenCode', powershell: 'PowerShell' };
  let active;
  window.relay.onTerminal(event => active?.receive(event));

  window.openTerminal = async (id, tool, extension='') => {
    if (active || !Object.hasOwn(names, id)) return;
    // PowerShell is a plain console: no CLI actions, handoffs or extensions.
    const shell = id === 'powershell';
    if (shell && (tool || extension)) throw Error('PowerShell has no CLI tools.');
    if(extension&&!/^(?:plugin|skill|MCP server) [a-z0-9_.@-]+(?: from [a-z0-9_.@-]+)?$/i.test(extension))
      throw Error('Select an extension from the provider list.');
    const options = cliTools.filter(item => item.id === id);
    const target = tool && options.find(item => tool.id === id && item.title === tool.title && item.command === tool.command);
    if (tool && !target) throw Error('Choose a tool for the selected assistant.');
    const dialog = document.createElement('dialog');
    dialog.className = 'native-terminal';
    dialog.setAttribute('aria-labelledby', 'native-title');
    dialog.innerHTML = `
      <div class="nt-top">
        <div class="nt-heading">
          <strong id="native-title"></strong>
          <span class="nt-state" role="status">Starting…</span>
          <div class="nt-path"></div>
        </div>
        <button class="nt-copy" disabled>Copy selection</button>
        <button class="nt-paste" disabled>Paste text</button>
        <button class="nt-stop" disabled>Stop</button>
        <button class="nt-close" disabled>Close</button>
      </div>
      <div class="nt-actions">
        <select class="nt-actions-list" aria-label="CLI tools">
          <option value="">Choose a tool…</option>
        </select>
        <div class="nt-guidance" aria-live="polite"></div>
        <button class="nt-prefill" type="button" hidden disabled></button>
      </div>
      <div class="nt-screen"></div>
      <div class="nt-note">
        <span><b>Separate session.</b> Native permissions apply. Shift-drag to select a reply.</span>
        <button class="nt-handoff">Review handoff</button>
        <button class="nt-tochat" disabled>Add selection to chat</button>
      </div>
      <div class="nt-review" hidden>
        <label for="nt-text">Paste into the terminal</label>
        <textarea id="nt-text" spellcheck="false" maxlength="64000" placeholder="Paste or type text here"></textarea>
        <small>Line breaks may run commands immediately. Review the text before pasting.</small>
        <div><button class="nt-cancel">Cancel</button><button class="nt-insert">Paste into terminal</button></div>
      </div>`;
    const get = name => dialog.querySelector('.nt-' + name);
    const state = get('state'), review = get('review'), input = dialog.querySelector('textarea');
    get('handoff').disabled=true;
    dialog.querySelector('strong').textContent = shell ? 'PowerShell' : names[id] + ' terminal';
    if (shell || !options.length) get('actions').hidden = true;
    if (shell) {
      get('handoff').hidden = true;
      get('tochat').textContent = 'Add selection to message';
      get('note').querySelector('span').innerHTML = '<b>Your PowerShell.</b> Commands run as you in this folder. Nothing reaches an assistant unless you add it to the message.';
    }
    const terminal = new window.Terminal({
      cursorBlink: true, fontSize: 15, scrollback: 10000, fontFamily: 'Cascadia Mono, Consolas, monospace',
      theme: { background: '#111522', foreground: '#e6eaf6', cursor: '#f9dead', selectionBackground: '#6676aa99' },
      linkHandler: { activate() {}, allowNonHttpProtocols: false }
    });
    const fit = new window.FitAddon.FitAddon();
    terminal.loadAddon(fit);
    let token, started = false, received = false, selected = target;
    const picker = get('actions-list'), guidance = get('guidance'), prefill = get('prefill');
    const groups = new Map();
    for (const [index, item] of options.entries()) {
      if (!groups.has(item.group)) {
        const group = document.createElement('optgroup');
        group.label = item.group;
        groups.set(item.group, group);
        picker.append(group);
      }
      const label = item.command ? item.title + ' · ' + item.command : item.title;
      groups.get(item.group).append(new Option(label, String(index)));
    }
    if (target) picker.value = String(options.indexOf(target));
    function showTool() {
      guidance.textContent = selected ? (selected.hint || selected.detail) :
        'Type / to see available commands. Sign-in, account and project settings can affect availability.';
      prefill.hidden = !selected?.command;
      prefill.disabled = !(token && received && selected?.command);
      if (!prefill.hidden) {
        prefill.textContent = 'Insert ' + selected.command;
        const note = document.createElement('small');
        note.textContent = 'Wait for an empty prompt. Insert adds text only. Review before pressing Enter.';
        guidance.append(note);
      }
    }
    picker.onchange = () => {
      selected = picker.value ? options[Number(picker.value)] : undefined;
      showTool();
    };
    prefill.onclick = async () => {
      // Never send on launch, during selection, or to an inactive session.
      // Only fixed, single-line catalog literals may enter this path.
      const item = selected;
      if (!token || !received || !item?.command || !/^\/[a-z-]+(?: [a-z-]+)?$/.test(item.command)) return;
      prefill.disabled = true;
      const result = await send('write', { text: item.command });
      if (selected !== item || !token || result?.error) return;
      prefill.textContent = 'Inserted';
      guidance.textContent = item.hint || 'Review the command in the terminal. Add any details, then press Enter to run it.';
      terminal.focus();
    };
    showTool();
    const early = [];
    const controls = active = { receive(event) {
      if (!started) { early.push(event); return; }
      if (!token || event.token !== token) return;
      if (event.kind === 'data') {
        terminal.write(event.text);
        if (!received) { received = true; showTool(); }
      }
      if (event.kind === 'exit') ended('Exited · ' + event.exitCode);
    } };
    function ended(label) {
      token = null;
      state.textContent = label;
      state.classList.remove('nt-live');
      get('stop').disabled = get('paste').disabled = get('handoff').disabled = true;
      prefill.disabled = picker.disabled = true;
      get('close').textContent = 'Close';
      get('close').disabled = false;
      review.hidden = true;
      terminal.options.disableStdin = true;
    }
    async function send(op, data = {}) {
      if (!token) return;
      const result = await window.relay.terminal(op, { token, ...data }).catch(() => ({ error: 'Terminal unavailable.' }));
      if (result?.error && token) state.textContent = result.error;
      return result;
    }
    async function stop() {
      get('stop').disabled = get('close').disabled = true;
      await send('stop');
      ended('Stopped');
    }
    async function copy() {
      const selection = terminal.getSelection();
      if (!selection) return;
      await window.relay.call('copy', selection);
      get('copy').textContent = 'Copied';
      setTimeout(() => { get('copy').textContent = 'Copy selection'; }, 1200);
    }
    terminal.attachCustomKeyEventHandler(e => {
      if (e.ctrlKey && e.key.toLowerCase() === 'c' && terminal.hasSelection()) {
        if (e.type === 'keydown') { e.preventDefault(); copy(); }
        return false;
      }
      return true;
    });
    terminal.onSelectionChange(() => { get('copy').disabled = get('tochat').disabled = !terminal.hasSelection(); });
    get('tochat').onclick = async () => {
      const selection = terminal.getSelection().trim();
      if (!selection) return;
      if (selection.length>100000) { state.textContent='Select a shorter reply.';return; }
      if (shell) {
        const box=document.getElementById('message');
        if (!box) return;
        box.value=(box.value.trim()?box.value.replace(/\s+$/,'')+'\n\n':'')+'```text\n'+selection.replace(/```/g,'\u02cb\u02cb\u02cb')+'\n```\n';
        box.dispatchEvent(new Event('input',{bubbles:true}));
        get('tochat').textContent='Added to message';
        setTimeout(()=>{get('tochat').textContent='Add selection to message';},1400);
        return;
      }
      try {
        await act('manual');
        document.getElementById('manualA').value=selection;
      } catch(e) { state.textContent=e.message; }
    };
    get('handoff').onclick = async () => {
      if (!token) return;
      try {
        const packet=await window.relay.call('preview',{text:document.getElementById('message').value});
        if(!packet.prompt&&!extension) { state.textContent='Add a message or notes in chat first.';return; }
        get('paste').click();
        dialog.querySelector('label[for="nt-text"]').textContent='Review handoff to '+names[id]+(packet.skipped||packet.compacted?' · earlier history shortened':'');
        input.value=extension?'Use the '+extension+' for this request. If unavailable, explain what is missing. '+packet.prompt:packet.prompt;
        if(extension)input.setSelectionRange(input.value.length,input.value.length);
      } catch (e) {state.textContent=e.message;}
    };
    terminal.onData(text => { if (token) send('write', { text }); });
    terminal.onResize(({ cols, rows }) => { if (token) send('resize', { cols, rows }); });
    get('copy').onclick = copy;
    get('stop').onclick = stop;
    get('close').onclick = async () => { if (token) await stop(); dialog.close(); };
    get('paste').onclick = () => {
      dialog.querySelector('label[for="nt-text"]').textContent='Paste into the terminal';
      review.hidden = false; input.value = ''; input.focus();
    };
    get('cancel').onclick = () => { review.hidden = true; input.value = ''; terminal.focus(); };
    get('insert').onclick = () => {
      if (input.value && token) terminal.paste(input.value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g,''));
      get('cancel').click();
    };
    // Escape is also an important key in interactive CLIs.
    dialog.addEventListener('cancel', e => {
      if (!review.hidden) { e.preventDefault(); get('cancel').click(); }
      else if (token || !started) e.preventDefault();
    });
    dialog.addEventListener('keydown', e => e.stopPropagation());
    const observer = new ResizeObserver(() => fit.fit());
    dialog.addEventListener('close', () => {
      if (token) send('stop');
      observer.disconnect();
      terminal.dispose();
      dialog.remove();
      active = null;
    });
    document.body.append(dialog);
    dialog.showModal();
    terminal.open(get('screen'));
    fit.fit();
    observer.observe(get('screen'));
    const reply = await window.relay.terminal('start', { id, cols: terminal.cols, rows: terminal.rows })
      .catch(() => ({ error: 'Could not open the terminal.' }));
    started = true;
    if (reply.error) { ended(reply.error); return; }
    token = reply.token;
    get('path').textContent = get('path').title = [reply.cwd, reply.model, reply.effort].filter(Boolean).join(' · ');
    state.classList.add('nt-live');
    state.textContent = 'Running';
    get('close').textContent = 'Stop & close';
    get('close').disabled = get('stop').disabled = get('paste').disabled = get('handoff').disabled = false;
    for (const event of early.splice(0)) controls.receive(event);
    terminal.focus();
    // A selected plugin only prepares the existing review field. The user
    // decides whether and when to insert the handoff at an empty CLI prompt.
    if(extension&&token)get('handoff').click();
  };
})();
