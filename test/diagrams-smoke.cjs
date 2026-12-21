'use strict';
// Desktop exercise for 0.39: maths with KaTeX and Mermaid diagrams in replies,
// drawn from text only, with nothing from the reply able to run. No provider requests.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'relay-ui-'));
app.setPath('userData',profile);
const src = process.argv.includes('--archive')?path.join(root,'dist','Maxwell','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
const notes = path.join(fs.mkdtempSync(path.join(os.tmpdir(),'relay-maths-')),'notes.md');
fs.writeFileSync(notes,'# Notes\n\nArea is $\\pi r^2$.\n\n```mermaid\ngraph LR\n  Read --> Write\n```\n');

const MATHS = 'Energy is $E=mc^2$, and it costs $5 and $10 today.\n\n$$\\int_0^1 x^2\\,dx=\\frac{1}{3}$$\n\n' +
  'Also \\(a^2+b^2=c^2\\), but `$x$` in code stays code. Trusted commands do nothing: $\\href{javascript:alert(3)}{link}$ ' +
  'and $\\url{https://example.com}$, and broken TeX shows as an error: $\\frac{1}{$.\n\nPrivate marker \uE000 is dropped.';
const DIAGRAM = 'Here is the flow:\n\n```mermaid\ngraph TD\n  A[Start] --> B{Is it <b>ok</b>?}\n  B -->|yes| C["<img src=x onerror=alert(1)>"]\n' +
  '  B -->|no| D["<script>alert(2)</script>"]\n  click A "javascript:alert(4)"\n  click C href "https://example.com"\n```\n\n' +
  'And a broken one:\n\n```mermaid\nnot really a diagram ((\n```\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi\n```';
cli.listModels = async ({id}) => cli.fallbackModels(id);
cli.runCli = async options => ({ text: /the flow/.test(options.prompt) ? DIAGRAM : MATHS });

async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({}),dialog:{files:async()=>[notes]}});
  await host.scan();
  const win=await createWindow(host,false);
  const web=win.webContents, errors=[];
  web.on('console-message',event=>{if(event.level==='error'){errors.push(event.message);console.log('UI',event.message?.slice(0,170));}});
  web.setBackgroundThrottling(false);
  const run=code=>web.executeJavaScript(code);
  const until=async (code,label)=>{
    for(let i=0;i<300;i++){if(await run('!!('+code+')'))return;await wait(50);}
    throw Error('Timed out '+(label||code)+' '+await run('document.body.innerText.slice(-400)'));
  };
  const send=async text=>{
    const turns=await run('state.chat.turns.length');
    await run('document.querySelector("#message").value='+JSON.stringify(text)+';document.querySelector("#message").dispatchEvent(new Event("input"))');
    await run('document.querySelector("[data-do=send]").click()');
    if(await run('!!document.querySelector("[data-do=confirm]")'))await run('document.querySelector("[data-do=confirm]").click()');
    await until('!state.running&&state.chat.turns.length>'+turns+'&&document.querySelectorAll(".answer").length>'+turns);
  };
  const shot=async name=>{await wait(400);fs.mkdirSync(path.join(root,'dist','preview'),{recursive:true});
    fs.writeFileSync(path.join(root,'dist','preview',name+'.png'),(await web.capturePage()).toPNG());};
  await until('typeof state!=="undefined"&&state&&document.querySelector("[data-do=send]")');
  assert.equal(await run('typeof katex'),'object');
  assert.equal(await run('typeof mermaid'),'undefined');

  await send('Explain the maths');
  const a='document.querySelector("#turn-0 .answer")';
  const maths=await run(`[...${a}.querySelectorAll('.math')].map(m=>({block:m.classList.contains('math-block'),katex:!!m.querySelector('.katex'),title:m.title,error:!!m.querySelector('.katex-error')}))`);
  assert.deepEqual(maths.map(m=>m.title),['E=mc^2','\\int_0^1 x^2\\,dx=\\frac{1}{3}','a^2+b^2=c^2','\\href{javascript:alert(3)}{link}','\\url{https://example.com}','\\frac{1}{']);
  assert.deepEqual(maths.map(m=>m.block),[false,true,false,false,false,false]);
  assert.ok(maths.slice(0,3).every(m=>m.katex&&!m.error));
  assert.ok(maths[5].error);
  const text=await run(a+'.textContent');
  assert.match(text,/costs \$5 and \$10 today/);
  assert.equal(await run(a+'.querySelector("p code")?.textContent'),'$x$');
  assert.ok(!text.includes('\uE000'));
  assert.equal(await run(a+'.querySelectorAll("a,[href],[src],script,style,iframe,foreignObject,[onerror],[onclick]").length'),0);
  // The TeX source is kept only as a tooltip; no other attribute carries a script address.
  assert.ok(await run('[...'+a+'.querySelectorAll("*")].every(n=>[...n.attributes].every(x=>x.name==="title"||!/javascript:/i.test(x.value)))'));
  console.log('PASS · inline and display maths are drawn, money stays text, code stays code');
  console.log('PASS · \\href, \\url and broken TeX cannot add links or run anything');
  await shot('maths');

  await send('Explain the flow');
  const d='document.querySelector("#turn-1 .answer")';
  await until(d+'.querySelectorAll(".code-block.diagram.drawn svg").length===2&&'+d+'.querySelector(".diagramError")','diagrams drawn');
  assert.equal(await run('typeof mermaid'),'object');
  const svgText=await run(d+'.querySelector(".code-block.diagram.drawn svg").textContent');
  assert.match(svgText,/Start/);
  assert.match(svgText,/Is it/);
  assert.equal(await run(d+'.querySelectorAll("a,[href],[xlink\\\\:href],image,use,foreignObject,script,iframe,img,[onerror],[onclick],[onload]").length'),0);
  assert.ok(await run('[...'+d+'.querySelectorAll("*")].every(n=>[...n.attributes].every(x=>!/javascript:|^on/i.test(x.name+":"+x.value)&&!/javascript:/i.test(x.value)))'));
  assert.ok(await run('getComputedStyle('+d+'.querySelector(".code-block.diagram.drawn pre")).display==="none"'));
  console.log('PASS · Mermaid loads on first use and draws diagrams without links, HTML or scripts from the source');

  // The broken diagram says so and shows its source.
  assert.match(await run(d+'.querySelector(".diagramError").textContent'),/could not be drawn/);
  assert.ok(await run('getComputedStyle('+d+'.querySelector(".diagramError").closest(".code-block").querySelector("pre")).display!=="none"'));
  console.log('PASS · a diagram with errors shows a message and its source');

  // Code toggles the source; Copy copies the source text.
  await run(d+'.querySelector(".code-block.diagram.drawn [data-do=diagramToggle]").click()');
  assert.ok(await run('getComputedStyle('+d+'.querySelector(".code-block.diagram.drawn pre")).display!=="none"'));
  assert.equal(await run(d+'.querySelector(".code-block.diagram.drawn [data-do=diagramToggle]").textContent'),'Diagram');
  await run(d+'.querySelector(".code-block.diagram.drawn [data-do=diagramToggle]").click()');
  assert.ok(await run('getComputedStyle('+d+'.querySelector(".code-block.diagram.drawn pre")).display==="none"'));
  assert.match(await run('codeBlockText('+d+'.querySelector(".code-block.diagram.drawn [data-do=copyCode]"))'),/^graph TD\n {2}A\[Start\]/);
  console.log('PASS · Code shows the diagram source and Copy copies it');

  // A redraw of the chat reuses drawn diagrams at once.
  await run('call("view").then(v=>draw(v,true))');
  await until(d+'&&'+d+'.querySelectorAll(".code-block.diagram.drawn svg").length===2');
  console.log('PASS · redrawing the chat reuses the drawn diagrams');
  await run(d+'.querySelector(".code-block.diagram.drawn").scrollIntoView()');
  await shot('diagrams');

  // Markdown files in Open files get maths and diagrams too.
  await run('document.querySelector("[data-do=files]").click()');
  await until('document.querySelector("#readerText .math .katex")&&document.querySelector("#readerText .code-block.diagram.drawn svg")','Markdown file maths and diagram');
  assert.match(await run('document.querySelector("#readerText .code-block.diagram.drawn svg").textContent'),/Read[\s\S]*Write/);
  console.log('PASS · a Markdown file in Open files shows its maths and diagram');

  assert.deepEqual(errors.filter(e=>!/Syntax error|Parse error|No diagram type|UnknownDiagramError/i.test(e)),[]);
  console.log('PASS · no renderer errors');
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
