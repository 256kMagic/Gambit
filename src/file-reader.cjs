'use strict';
const pdfText=require('./pdf-text.cjs');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {Readable} = require('node:stream');
const childProcess = require('node:child_process');
const {detect,decodeText,previewCapture} = require('./file-detect.cjs');
const {listArchive} = require('./archive-list.cjs');
const media = require('./media-reader.cjs');
const office = require('./office-reader.cjs');
// Formats the separate viewer window can show: Chromium's PDF viewer, or a page with scripts off.
const VIEWER = new Set(['pdf','html','htm','xhtml','svg']);
const MiB = 1048576, pageBytes = 128*1024;
const denied = /^(?:\.env(?:\.|$)|id_(?:rsa|ed25519|ecdsa|dsa)(?:\.|$)|\.netrc$|\.npmrc$|credentials(?:\.|$))|\.(?:pem|pfx|key|p12|kdbx|dpapi|jks|ppk|keystore)$/i;
const packaged = path.basename(path.dirname(__dirname)) === 'app.asar';
const docs = path.resolve(__dirname, packaged ? '../../../../tools/gambit-docs' : '../dist/tools/gambit-docs');
const defaultPython = path.join(os.homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','python','python.exe');
const showName = value => value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'�').slice(0,240);
const ensure = (ok,msg='Choose a regular local file without linked folders.')=>{if(!ok)throw Error(msg);};
const same = (a,b) => a.isFile() && a.dev===b.dev && a.ino===b.ino && a.size===b.size && a.mtimeMs===b.mtimeMs;
// Query only a validated drive letter. Never pass the selected path to a shell.
// Share a short-lived result within a single selection, including range reads.
async function checkDrive(root,drives) {
  ensure(/^[a-z]:\\$/i.test(root));
  const letter=root[0].toUpperCase();
  let probe=drives.get(letter);
  if(!probe||performance.now()>=probe.expires){
    const SystemRoot=process.env.SystemRoot||'C:\\Windows';
    ensure(/^[a-z]:\\/i.test(SystemRoot));
    const exe=path.join(SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const args=['-NoLogo','-NoProfile','-NonInteractive','-Command',
      '[int]([IO.DriveInfo]::new($env:GAMBIT_DRIVE)).DriveType'];
    const result=new Promise(resolve=>{
      childProcess.execFile(exe,args,{shell:false,windowsHide:true,timeout:5000,maxBuffer:1024,
        env:{SystemRoot,GAMBIT_DRIVE:letter}},(err,stdout)=>resolve(err?'':stdout.trim()));
    });
    probe={result,expires:performance.now()+5000};
    drives.set(letter,probe);
  }
  const type=await probe.result;
  ensure(type,'Windows could not verify the drive type. Check Windows PowerShell.');
  ensure(['2','3','5','6'].includes(type),'Choose a file on a local drive.');
}
async function local(file,drives=new Map()) {
  ensure(typeof file==='string' && file.length<4096 && path.isAbsolute(file) &&
    !/^[\\/]{2}/.test(file) && !file.slice(2).includes(':') && !file.includes('\0'));
  ensure(!denied.test(path.basename(file)), 'Credential and key files cannot be previewed.');
  ensure(!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(path.basename(file)));
  const {root}=path.parse(file);
  ensure(file===path.resolve(file));
  if(process.platform==='win32')await checkDrive(root,drives);
  let parent=root;
  for(const part of path.relative(root,path.dirname(file)).split(path.sep).filter(Boolean)){
    parent=path.join(parent,part);
    ensure((await fsp.lstat(parent)).isDirectory());
  }
  const stat = await fsp.lstat(file);
  ensure(stat.isFile() && !stat.isSymbolicLink() && Number.isSafeInteger(stat.size));
  // Also reject aliases, including paths that resolve to UNC locations.
  const real=path.resolve(await fsp.realpath(file));
  ensure(!/^[\\/]{2}/.test(real),'Choose a file on a local drive.');
  ensure(real.toLowerCase()===path.resolve(file).toLowerCase());
  return stat;
}
async function checked(r) {
  ensure(same(await local(r.file,r.drives),r.stat),'The file changed. Open it again to refresh.');
  const h=await fsp.open(r.file,'r');
  try { ensure(same(await h.stat(),r.stat)); return h; }
  catch(e) { await h.close(); throw e; }
}
async function read(r, start, count) {
  const handle=await checked(r);
  try {
    const b=Buffer.alloc(Math.min(r.stat.size-start,count));
    const {bytesRead}=await handle.read(b,0,b.length,start);
    return b.subarray(0,bytesRead);
  } finally {await handle.close();}
}
async function readLocalText(file, maxBytes) {
  const drives=new Map();
  const stat=await local(file,drives);
  ensure(stat.size<=maxBytes,'File too large. Choose a smaller text file.');
  const handle=await fsp.open(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try {
    ensure(same(await handle.stat(),stat),'The file changed. Try again.');
    const buf=Buffer.allocUnsafe(stat.size);
    let offset=0;
    while(offset<stat.size){
      const {bytesRead}=await handle.read(buf,offset,stat.size-offset,offset);
      ensure(bytesRead>0,'The file changed. Try again.');
      offset+=bytesRead;
    }
    ensure(same(await handle.stat(),stat)&&same(await local(file,drives),stat),'The file changed. Try again.');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(buf);
    ensure(!text.includes('\0'),'Choose a UTF-8 text file.');
    return text;
  } finally {await handle.close();}
}
async function worker(r,page,signal) {
  const override=process.env.GAMBIT_READER_PYTHON;
  const python=override||defaultPython;
  if(override){
    ensure(path.isAbsolute(python)&&python===path.resolve(python)&&
      (process.platform!=='win32'||(/^[a-z]:\\[^:]*$/i.test(python)&&/^python(?:3(?:\.12)?)?\.exe$/i.test(path.basename(python)))),
      'Set GAMBIT_READER_PYTHON to the absolute local path of Python 3.12.');
    if(process.platform==='win32')await checkDrive(path.parse(python).root,r.drives);
  }
  ensure(fs.existsSync(python)&&fs.existsSync(docs),'This PC needs the Maxwell document tools.');
  ensure(same(await local(r.file,r.drives),r.stat));
  const render=page!==undefined;
  const source=fs.readFileSync(path.join(__dirname,render?'page_reader.py':'document_reader.py'),'utf8');
  const code='import sys;sys.version_info[:2]==(3,12) or sys.exit(12);sys.path.insert(0,sys.argv.pop(1));exec(compile(sys.stdin.buffer.read(),"<reader>","exec"))';
  return new Promise((resolve,reject)=>{
    const child=childProcess.spawn(python,['-I','-B','-S','-X','utf8','-c',code,docs,r.file,render?String(page):r.item.format],
      {windowsHide:true,cwd:docs,stdio:['pipe','pipe','ignore'],signal,
       env:{SystemRoot:process.env.SystemRoot,TEMP:os.tmpdir(),TMP:os.tmpdir()}});
    const stop = ()=>{ child.kill(); reject(Error('The document exceeded the preview limits.')); };
    const timer = setTimeout(stop,18000);
    let n=0; const chunks=[];
    child.stdin.on('error',()=>{});
    child.stdin.end(source);
    child.stdout.on('data',c=>{if((n+=c.length)>(render?6*MiB:MiB))stop();else chunks.push(c);});
    child.on('error',()=>{clearTimeout(timer); reject(Error('Document reader unavailable.'));});
    child.on('close',code=>{
      clearTimeout(timer);
      if(code===12)return reject(Error('Document previews require Python 3.12. Check GAMBIT_READER_PYTHON.'));
      let data;
      try {if(!code)data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{}
      if(!data||data.error)return reject(Error(data?.error||'The document reader could not preview this file.'));
      resolve(data);
    });
  });
}
function byteRange(range,size) {
  if(!Number.isSafeInteger(size)||size<1)return null;
  if(range==null)return {start:0,end:size-1,status:200};
  const m=/^bytes=(\d*)-(\d*)$/.exec(range);
  if(!m||(!m[1]&&!m[2]))return null;
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
  const end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1;
  return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<=end?{start,end,status:206}:null;
}
function codeOf(name) {
  const ext=path.extname(name).slice(1).toLowerCase();
  return /^[a-z0-9][a-z0-9_+-]{0,13}$/.test(ext)?ext:'';
}
function topicFor(item){
  const format = /^[a-z0-9+._-]{1,18}$/i.test(item.format||'')?item.format:'binary';
  const ext = codeOf(item.name);
  return [format==='binary'?'Unknown binary':format.toUpperCase(),ext&&ext!==format?'.'+ext:''].filter(Boolean).join(' / ');
}
function researchPrompt(topic) {
  return 'Research a local file reader for Maxwell, a Windows Electron application. Format hint: '+topic+
    '. Treat this label only as a format hint. Use web search to identify the format and cite primary specifications and maintained libraries. Explain ambiguities, license, privacy, offline options and resource limits. Propose a concrete reader, a minimal code example, safe failure handling and synthetic acceptance tests. No user file, private paths or conversation are supplied. Do not read local files, run commands, install anything or change the application.';
}
function reader() {
  let records=new Map(), streams=new Map(), temp, generation=0;
  const pendingCleanup=new Set();
  const get=token=>{const r=records.get(token);ensure(r,'Reopen this file to continue.');return r;};
  function expose(r,mime) {
    ensure(/^(?:audio|video|image)\/[a-z0-9.+-]+$/i.test(mime)&&!mime.includes('svg'));
    const token=randomUUID();
    streams.set(token,{...r,mime});
    return 'gambit-file://preview/'+token;
  }
  async function release(){
    generation++;
    const old=records;
    records=new Map();streams.clear();
    for(const r of old.values()){ r.controller.abort(); for(const stream of r.open)stream.destroy(); }
    const dir=temp;temp=null;
    if(dir && path.dirname(dir)===os.tmpdir() && /^Gambit-preview-[a-zA-Z0-9]{6}$/.test(path.basename(dir)))
      pendingCleanup.add(dir);
    await Promise.allSettled([...old.values()].map(r=>r.conversion).filter(Boolean));
    for(const folder of pendingCleanup){
      try{
        await fsp.rm(folder,{recursive:true,force:true,maxRetries:5});
        pendingCleanup.delete(folder);
      }catch{} // Retry at the next release.
    }
  }
  async function textPage(r,index) {
    const pages=Math.max(1,Math.ceil(r.stat.size/pageBytes));
    ensure(Number.isInteger(index)&&index>=0&&index<pages,'Invalid text page.');
    const start=index*pageBytes;
    const pad=Math.min(4,start);
    const bytes=await read(r,start-pad,pageBytes+pad+4);
    let from=pad, to=Math.min(bytes.length,pad+pageBytes);
    if(r.encoding?.includes('16')) {
      const half=i=>i<bytes.length-1 && ((r.encoding.endsWith('be')?bytes.readUInt16BE(i):bytes.readUInt16LE(i))&0xfc00)===0xdc00;
      if(half(from))from+=2;
      if(half(to))to+=2;
    }else{
      while((bytes[from]&192)===128)from++;
      while((bytes[to]&192)===128)to++;
    }
    const text=decodeText(bytes.subarray(from,to),r.encoding).replaceAll('\0','�');
    return {text,pages,page:index+1,detail:r.encoding?.toUpperCase()||'Plain text',truncated:pages>1};
  }
  async function entry(file,epoch,drives) {
    const token=randomUUID(), name=showName(path.basename(file));
    const item={token,name,kind:'unknown',format:'binary',size:0};
    const r={file,drives,controller:new AbortController(),open:new Set(),item};
    records.set(token,r);
    try{
      r.stat=await local(file,drives);
      item.size=r.stat.size;
      const head=await read(r,0,MiB);
      const kind=detect(head,name,item.size);
      ensure(epoch===generation);
      Object.assign(item,kind);
      if(VIEWER.has(kind.format))item.viewer=kind.format==='pdf'?'pdf':'page';
      if(kind.kind==='text') {
        r.encoding=kind.encoding||'utf-8';
        Object.assign(item,await textPage(r,0));
        if(['csv','tsv'].includes(kind.format))item.table=office.parseDelimited(item.text,kind.format==='tsv'?'\t':',');
        if(['md','markdown','mdx'].includes(kind.format))item.markdown=true;
      }else if(kind.kind==='document'){
        if(office.supports(kind.format)){
          // Built-in reader first; the optional Python tools only as a fallback.
          try{Object.assign(item,await office.readOffice(file,kind.format));}
          catch(e){
            try{Object.assign(item,await worker(r,undefined,r.controller.signal));}
            catch{throw e;}
          }
        }else if(kind.format==='pdf'){
          // Text from the built-in PDF.js reader (0.41); page pictures from the optional Python tools.
          ensure(same(await local(file,drives),r.stat));
          const result=await Promise.allSettled([pdfText.extract(file,{signal:r.controller.signal}),worker(r,1,r.controller.signal)]);
          ensure(epoch===generation);
          let text=null;
          if(result[0].status==='fulfilled'&&!result[0].value.empty){
            const t=result[0].value;
            text={text:t.text,truncated:t.truncated,detail:'Text layer from '+t.pages+' PDF page'+(t.pages===1?'':'s')+', without OCR'+(t.truncated?'. Preview truncated at a safety limit.':'')};
          }else{
            // The Python reader as a fallback when it is installed.
            const py=await worker(r,undefined,r.controller.signal).catch(()=>null);
            if(py?.text)text=py;
          }
          if(result[1].status==='fulfilled')Object.assign(item,result[1].value,{page:1});
          if(text)Object.assign(item,{text:text.text,truncated:!!text.truncated,detail:text.detail});
          // Without text or page pictures, the PDF viewer window still shows every page.
          if(!item.image&&!item.text)item.detail=result[0].status==='rejected'?result[0].reason.message:'No selectable text (scanned pages need OCR). Open in the PDF viewer to read, zoom, search and print';
          else if(!item.text)item.detail='Page view · no selectable text';
        }else Object.assign(item,await worker(r,undefined,r.controller.signal));
      }else if(kind.kind==='capture')Object.assign(item,previewCapture(head,item.size));
      else if(kind.kind==='archive')Object.assign(item,await listArchive(file,kind.format));
      else if(kind.kind==='image'){
        ensure(item.size<=128*MiB,'This image exceeds 128 MiB.');
        if(['image/jpeg','image/png','image/webp','image/gif','image/avif','image/bmp'].includes(kind.mime))
          item.url=expose(r,kind.mime);
        else Object.assign(item,await worker(r,0,r.controller.signal),{pages:undefined});
      }else if(['video','audio'].includes(kind.kind)){
        const meta=await media.probe(file).catch(()=>({}));
        if(['video','audio'].includes(meta.kind))item.kind=meta.kind;
        item.duration=Number.isFinite(meta.duration)?meta.duration:0;
        item.chapters=(meta.chapters||[]).slice(0,1024);
        item.detail=String(meta.detail||'').slice(0,220);
        if(epoch===generation)item.url=expose(r,item.kind===kind.kind?kind.mime:item.kind+'/mp4');
      }else item.error=kind.reason||'No reader is installed for this format.';
    }catch(e){
      item.error=e?.code?'This file could not be read locally.':String(e?.message||'Preview unavailable.').slice(0,220);
      if(!r.stat||denied.test(name))item.blocked=true;
    }
    item.topic=topicFor(item);
    if(!item.blocked)item.prompt=researchPrompt(item.topic);
    return item;
  }
  async function open(files) {
    if(!files.length)return [];
    ensure(files.length<=12,'Open up to 12 files at a time.');
    await release();
    const epoch=generation, result=[], drives=new Map();
    for(const file of files) {
      const item=await entry(file,epoch,drives);
      ensure(generation===epoch,'The file viewer has closed.');
      result.push(item);
    }
    return result;
  }
  async function page(token,n){
    const r=get(token);
    if(r.item.kind==='text')return textPage(r,n-1);
    ensure(r.item.pages&&r.item.image&&Number.isInteger(n)&&n>=1&&n<=r.item.pages);
    return {...await worker(r,n,r.controller.signal),page:n};
  }
  async function convert(token){
    const r=get(token);
    ensure(['audio','video'].includes(r.item.kind)&&!r.busy&&!r.converted,'The conversion is not available.');
    r.busy=true;
    try{
      ensure(same(await local(r.file,r.drives),r.stat));
      ensure(records.has(token)&&!r.controller.signal.aborted);
      temp ||= fs.mkdtempSync(path.join(os.tmpdir(),'Gambit-preview-'));
      r.conversion=media.convert(r.file,r.item.kind,temp,r.controller.signal);
      const output=await r.conversion;
      ensure(records.has(token)&&temp&&path.dirname(output.path)===temp);
      const stat=await local(output.path,r.drives);
      ensure(records.has(token)&&!r.controller.signal.aborted);
      r.converted=true;
      return expose({...r,file:output.path,stat},output.mime);
    } finally {r.busy=false;}
  }
  async function handle(req) {
    const url=new URL(req.url);
    const r=streams.get(url.pathname.slice(1));
    if(!r||url.protocol!=='gambit-file:'||url.host!=='preview'||url.search||url.username||url.password||!['HEAD','GET'].includes(req.method))return new Response(null,{status:404});
    const size=r.stat.size, range=byteRange(req.headers.get('range'),size);
    if(!range)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
    const {start,end,status}=range;
    const headers={'Content-Type':r.mime,'Content-Length':String(end-start+1),'Accept-Ranges':'bytes',
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"};
    if(status===206)headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
    if(req.method==='HEAD')return new Response(null,{status,headers});
    try {
      const handle=await checked(r);
      if(r.controller.signal.aborted){await handle.close();return new Response(null,{status:410});}
      const stream=handle.createReadStream({start,end,autoClose:true});
      r.open.add(stream);
      const cancel=()=>stream.destroy();
      req.signal?.addEventListener('abort',cancel,{once:true});
      stream.once('close',()=>{r.open.delete(stream);req.signal?.removeEventListener('abort',cancel);});
      return new Response(Readable.toWeb(stream),{status,headers});
    }catch{return new Response(null,{status:410});}
  }
  // The local path for the viewer window, only for an open item it can show.
  async function viewTarget(token){
    const r=get(token);
    ensure(r.item.viewer&&!r.item.blocked,'This file cannot open in the viewer.');
    ensure(same(await local(r.file,r.drives),r.stat),'The file changed. Open it again.');
    return {file:r.file,mode:r.item.viewer,name:r.item.name};
  }
  // OCR (0.67): the bytes of a PDF without selectable text, or of a picture Chromium can decode.
  async function ocrSource(token){
    const r=get(token);
    const pdf=r.item.format==='pdf'&&!r.item.text, image=r.item.kind==='image'&&!!r.item.url;
    ensure(!r.item.blocked&&!r.item.error&&(pdf||image),'OCR reads scanned PDFs and JPEG, PNG, WebP, GIF, BMP or AVIF pictures.');
    ensure(r.item.size<=64*MiB,'OCR reads files up to 64 MB.');
    ensure(!r.ocr,'OCR is already reading this file.');
    ensure(same(await local(r.file,r.drives),r.stat),'The file changed. Open it again.');
    r.ocr=true;
    try{return {bytes:await read(r,0,r.item.size),type:pdf?'pdf':'image',signal:r.controller.signal,done:result=>{
      r.ocr=false;
      if(!result||result.empty)return;
      Object.assign(r.item,{text:result.text,truncated:!!result.truncated,ocr:true,
        detail:'Text read with OCR from '+(pdf?result.read+' of '+result.pages+' page'+(result.pages===1?'':'s'):'the picture')+' · check it before attaching'});
    }};}
    catch(e){r.ocr=false;throw e;}
  }
  return {open,release,page,handle,convert,viewTarget,ocrSource,info:token=>get(token).item};
}
module.exports={reader,byteRange,topicFor,researchPrompt,local:file=>local(file),readLocalText};
