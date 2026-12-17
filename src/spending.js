'use strict';
// Estimated spending from the token counts each reply reports. Direct API
// connections are billed per token. CLI sign-ins usually use a subscription,
// so their figure is shown as API-equivalent value, never as a charge.
const spendUI=(()=>{
  const money=n=>!Number.isFinite(n)?'—':n>0&&n<0.01?'<$0.01':'$'+n.toFixed(2);
  const limitText=(spent,limit)=>limit?money(spent)+' of '+money(limit):money(spent)+' · no limit';
  function notice(){
    const s=state.spend;
    if(!s||!s.warning)return '';
    const text=s.over&&s.limits.block?'API spending limit reached. Billed API assistants are paused until the limit resets.'
      :'Estimated API spending is at '+Math.round(Math.max(s.daily,s.monthly))+'% of your '+(s.daily>=s.monthly?'daily':'monthly')+' limit.';
    return '<div class="notice warn">'+esc(text)+btn('spending','usage','Spending')+'</div>';
  }
  function section(){
    const s=state.spend;
    if(!s)return '';
    const rows=all.map(id=>{
      const r=s.providers[id];
      if(!r||(!r.month&&!r.unpriced&&!r.tokens))return '';
      const kind=r.free?'Local · free':r.billed?'Billed per token':'API-equivalent value';
      const models=r.models.map(([m,v])=>esc(m)+' '+money(v)).join(' · ');
      return '<div class="usageRow"><div class="unit">'+logo(id,25)+'<strong>'+esc(metalabel(id))+'</strong></div>'+
        '<div><strong>'+money(r.today)+' today</strong><small>'+money(r.month)+' this month · '+esc(kind)+'</small></div>'+
        '<div><small>'+(models||'No priced replies')+'</small>'+(r.unpriced?'<small>'+r.unpriced+' repl'+(r.unpriced===1?'y':'ies')+' with an unknown price</small>':'')+'</div></div>';
    }).join('');
    return '<h3>Spending</h3><div class="spendStats"><div><small>Billed APIs · today</small><strong>'+esc(limitText(s.billed.today,s.limits.daily))+'</strong>'+(s.limits.daily?bar(s.daily):'')+'</div>'+
      '<div><small>Billed APIs · this month</small><strong>'+esc(limitText(s.billed.month,s.limits.monthly))+'</strong>'+(s.limits.monthly?bar(s.monthly):'')+'</div>'+
      '<div><small>CLI sign-ins · API-equivalent this month</small><strong>'+money(s.value.month)+'</strong><small>Usually covered by your plan</small></div></div>'+
      (rows||'<p>No replies with token counts this month.</p>')+
      '<p>Estimates use token counts the assistants report and list prices checked '+esc(s.checked)+(s.custom?' plus '+s.custom+' custom price'+(s.custom===1?'':'s'):'')+'. Check provider billing for actual charges.</p>';
  }
  async function panel(){
    const d=await call('spendDetail');
    const s=d.summary,l=s.limits;
    const prices=Object.entries(d.prices||{}).map(([k,v])=>k+' '+v.join(' ')).join('\n');
    const chat=d.chat.priced?'<p><b>This chat:</b> '+money(d.chat.total)+' across '+d.chat.priced+' priced repl'+(d.chat.priced===1?'y':'ies')+(d.chat.unpriced?', '+d.chat.unpriced+' without a price':'')+'.</p>':'';
    const projects=d.projects.length?'<h3>Projects · all saved replies</h3><div class="spendProjects">'+d.projects.map(p=>'<div><span class="ell" title="'+esc(p.folder)+'">'+esc(leaf(p.folder)||p.folder)+'</span><b>'+money(p.total)+'</b><small>'+p.chats+' chat'+(p.chats===1?'':'s')+'</small></div>').join('')+'</div>':'';
    modal('Spending',chat+projects+'<h3>Limits for billed APIs</h3><div class="fields"><div class="colabFields">'+
      '<label>Daily limit (USD)<input id="spendDaily" type="number" min="0" step="0.01" value="'+(l.daily||'')+'" placeholder="No limit"></label>'+
      '<label>Monthly limit (USD)<input id="spendMonthly" type="number" min="0" step="0.01" value="'+(l.monthly||'')+'" placeholder="No limit"></label></div>'+
      '<label class="toggle"><input id="spendBlock" type="checkbox" '+(l.block?'checked':'')+'> Stop sending to the OpenAI API, Claude API and Nyquest when a limit is reached</label>'+
      '<p>Warnings start at '+esc(state.prefs.threshold)+'% of a limit. Limits apply to estimated spending on direct API connections only. Codex, Claude Code and Antigravity sign-ins use their own plans.</p>'+
      '<label>Custom prices<textarea id="spendPrices" rows="4" spellcheck="false" placeholder="model-id input cached output">'+esc(prices)+'</textarea></label>'+
      '<p>One model per line: the model ID, then USD per million input, cached input and output tokens. Custom prices replace the built-in list for that model.</p></div>',
      btn('usage','usage','Usage','outline')+btn('spendSave','check','Save','primary'),true);
  }
  async function save(){
    const num=id=>{const f=$('#'+id);if(f.validity.badInput)throw Error('Check the entered amounts.');return f.value===''?0:f.valueAsNumber;};
    const prices={};
    for(const line of $('#spendPrices').value.split('\n').map(x=>x.trim()).filter(Boolean)){
      const parts=line.split(/[\s,]+/);
      if(parts.length!==4||parts.slice(1).some(x=>!/^\d+(\.\d+)?$/.test(x)))throw Error('Write each price as: model-id input cached output');
      prices[parts[0]]=parts.slice(1).map(Number);
    }
    await change('spendSettings',{limits:{daily:num('spendDaily'),monthly:num('spendMonthly'),block:$('#spendBlock').checked},prices});
    say('Spending settings saved');
  }
  return {notice,section,panel,save,money};
})();
