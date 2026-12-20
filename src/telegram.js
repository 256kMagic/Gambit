'use strict';
// Settings for approving tool calls and project commands from Telegram, and
// for sending tasks to Nyquest Maxwell from Telegram.
// Off by default. The bot token stays in the main process once saved.
const telegramUI=(()=>{
  function panel(){
    const t=state.prefs.telegram||{},saved=!!state.telegram?.token;
    modal('Telegram',`<div class="fields">
      <p>When a tool call or project command needs approval, Nyquest Maxwell can send a card with Approve and Deny buttons to your Telegram. Answer there or in Nyquest Maxwell. The first answer wins, and the other card closes.</p>
      <p><b>Set up:</b> in Telegram, message <b>@BotFather</b>, send <code>/newbot</code> and copy the token. Paste it below, open your new bot and press <b>Start</b>, then choose <b>Find my chat</b>. Use a bot only for Nyquest Maxwell: Telegram lets one program at a time read a bot’s messages.</p>
      <label class="toggle"><input id="tgOn" type="checkbox" ${t.enabled?'checked':''}> Send approval requests to Telegram</label>
      <div class="colabFields"><label>Bot token<input id="tgToken" type="password" maxlength="80" spellcheck="false" autocomplete="off" placeholder="${saved?'Saved · paste to replace':'123456789:AAE…'}"></label>
      <label>Your chat ID<input id="tgChat" maxlength="20" spellcheck="false" inputmode="numeric" value="${esc(t.chatId||'')}" placeholder="Use Find my chat"></label></div>
      <div id="tgChats"></div>
      ${saved?'<label class="toggle"><input id="tgRemove" type="checkbox"> Remove the saved token</label>':''}
      <label class="toggle"><input id="tgTitle" type="checkbox" ${t.title?'checked':''}> Include the chat title on each card</label>
      <label class="toggle"><input id="tgCommands" type="checkbox" ${t.commands?'checked':''}> Include the command line on project command cards</label>
      <label class="toggle"><input id="tgFinished" type="checkbox" ${t.finished?'checked':''}> Also say when a reply finishes or fails</label>
      <label class="toggle"><input id="tgTasks" type="checkbox" ${t.tasks?'checked':''}> Take tasks from Telegram and send their replies back</label>
      <p><b>Tasks from Telegram:</b> messages you send to the bot go to the <b>Telegram</b> chat in Nyquest Maxwell, as if you typed them there, and its replies come back to Telegram. Send <code>/help</code> for commands such as <code>/use claude</code>, <code>/new</code>, <code>/status</code>, <code>/inbox</code> and <code>/stop</code>. The Telegram chat starts with no project folder. To let it work on a project, open it in Nyquest Maxwell and choose a folder and access there. Telegram cannot change folders or access. Only your own chat ID is accepted, Nyquest Maxwell must be running, and anyone using your Telegram account could send tasks. Reply text is sent to Telegram only for these tasks.</p>
      <p><b>What is sent:</b> the assistant’s name, whether it is a tool call or a project command, the MCP server and tool name, a project command’s risk level (Low, Medium or High), and when the request expires. Tool arguments, file paths and messages never leave this PC. Command lines and chat titles are sent only if you check those boxes. Telegram bot messages are not end-to-end encrypted.</p>
      <p><b>High-risk commands</b> — deleting, pushing or publishing, rewriting git history, network access, running downloaded or encoded code, stopping processes or changing system settings — can be denied from Telegram but approved only in Nyquest Maxwell.</p>
      <p>Nyquest Maxwell connects only to api.telegram.org and opens no network port. Buttons work only in your own private chat with the bot.</p></div>`,
      btn('telegramFind','search','Find my chat','outline')+btn('telegramTest','sync','Send test','outline')+btn('telegramSave','check','Save','primary'));
  }
  const values=()=>({enabled:$('#tgOn').checked,token:$('#tgToken').value.trim(),chatId:$('#tgChat').value.trim(),
    removeToken:!!$('#tgRemove')?.checked,title:$('#tgTitle').checked,commands:$('#tgCommands').checked,finished:$('#tgFinished').checked,tasks:$('#tgTasks').checked});
  async function find(){
    say('Checking messages to your bot…');
    const r=await call('telegramFind',{token:values().token});
    if(r.chats.length===1)$('#tgChat').value=r.chats[0].id;
    $('#tgChats').innerHTML=r.chats.length===1?'':'<p>Choose your chat:</p>'+r.chats.map(c=>btn('telegramPick','',esc(c.name||c.id),'outline','',c.id)).join(' ');
    say(r.chats.length===1?'Found '+r.chats[0].name+' · '+r.bot:'Several people messaged '+r.bot+'. Choose yourself.');
  }
  function pick(id){ $('#tgChat').value=id; $('#tgChats').innerHTML=''; }
  async function test(){
    const v=values();
    say('Sending a test message…');
    const r=await call('telegramTest',{token:v.token,chatId:v.chatId});
    say('Test message sent'+(r.name?' by '+r.name:'')+'. Check Telegram.');
  }
  async function save(){
    await change('telegramSettings',values());
    say('Telegram settings saved');
  }
  return {panel,find,pick,test,save};
})();
