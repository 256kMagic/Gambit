'use strict';
// Settings for approving tool calls and commands from another device through
// an SSH relay, such as Merlin's Telegram bridge. Off by default.
const remoteUI=(()=>{
  function panel(){
    const r=state.prefs.remote||{};
    modal('Approve from another device',`<div class="fields">
      <p>When a tool call or project command needs approval, Gambit can also send a card to a relay you run, such as Merlin’s Telegram bridge. Approve or Deny there, or answer in Gambit. The first answer wins, and the other card closes.</p>
      <label class="toggle"><input id="remoteOn" type="checkbox" ${r.enabled?'checked':''}> Send approval requests to the relay</label>
      <div class="colabFields"><label>SSH host or alias<input id="remoteHost" maxlength="100" spellcheck="false" value="${esc(r.host||'')}" placeholder="merlin-lab"></label>
      <label>Relay command<input id="remoteCommand" maxlength="200" spellcheck="false" value="${esc(r.command||'')}" placeholder="/opt/merlin-telegram/gambit_approval.py"></label></div>
      <label class="toggle"><input id="remoteTitle" type="checkbox" ${r.title?'checked':''}> Include the chat title on each card</label>
      <label class="toggle"><input id="remoteFinished" type="checkbox" ${r.finished?'checked':''}> Also say when a reply finishes or fails</label>
      <p><b>What is sent:</b> the assistant’s name, whether it is a tool call or a project command, the MCP server and tool name, and when the request expires. Command lines, tool arguments, file paths and messages never leave this PC. Chat titles are sent only if you check the box above, because they come from your first message.</p>
      <p>Gambit opens no network port. It runs the relay command over SSH with your existing SSH configuration and keys, without prompting. Use a key without a passphrase prompt, or an SSH agent.</p></div>`,
      btn('remoteTest','sync','Test','outline')+btn('remoteSave','check','Save','primary'));
  }
  const values=()=>({enabled:$('#remoteOn').checked,host:$('#remoteHost').value,command:$('#remoteCommand').value,
    title:$('#remoteTitle').checked,finished:$('#remoteFinished').checked});
  async function test(){
    say('Contacting the relay…');
    const r=await call('remoteTest',values());
    say('Relay answered'+(r.name?' · '+r.name:''));
  }
  async function save(){
    await change('remoteSettings',values());
    say('Remote approval settings saved');
  }
  return {panel,test,save};
})();
