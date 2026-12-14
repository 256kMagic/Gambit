'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const childProcess=require('node:child_process');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {reader,local}=require('../src/file-reader.cjs');
const windows={skip:process.platform!=='win32'};

function fixture(t){
  const dir=fs.mkdtempDisposableSync(path.join(__dirname,'synthetic-reader-'));
  const files=reader();
  const previous=process.env.GAMBIT_READER_PYTHON;
  t.after(async()=>{
    if(previous===undefined)delete process.env.GAMBIT_READER_PYTHON;
    else process.env.GAMBIT_READER_PYTHON=previous;
    await files.release();
    dir.remove();
  });
  return {...files,write(name,data){
    const file=path.join(dir.path,name);
    fs.writeFileSync(file,data,{flag:'wx'});
    return file;
  }};
}

test('plain text and image previews work without a usable Python, documents explain a bad override',async t=>{
  const r=fixture(t);
  process.env.GAMBIT_READER_PYTHON='relative/python.exe';
  const spawn=t.mock.method(childProcess,'spawn',assert.fail);
  const [note,picture,doc]=await r.open([
    r.write('note.txt','first line'),
    r.write('pixel.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')),
    r.write('test.rtf','{\\rtf1 local}')
  ]);
  assert.equal(note.text,'first line');
  assert.match(picture.url,/^gambit-file:\/\/preview\//);
  assert.match(doc.error,/GAMBIT_READER_PYTHON/);
  assert.equal(spawn.mock.callCount(),0);
});

test('drive type is checked before lstat without exposing filenames to PowerShell',windows,async t=>{
  const stat=t.mock.method(fs.promises,'lstat',assert.fail);
  let type='4';
  const probe=t.mock.method(childProcess,'execFile',(exe,args,opts,done)=>{
    assert.equal(exe,path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'));
    assert.deepEqual(args.slice(0,4),['-NoLogo','-NoProfile','-NonInteractive','-Command']);
    assert.match(args[4],/IO.DriveInfo/);
    assert.doesNotMatch(JSON.stringify([args,opts]),/private-note/);
    assert.equal(opts.env.GAMBIT_DRIVE,'Z');
    assert.equal(opts.shell,false);
    assert.equal(opts.windowsHide,true);
    done(type===null?Error('unavailable'):null,type);
  });
  for(type of ['4','0','1','3 extra',null]){
    await assert.rejects(local('Z:\\private-note.txt'),/local drive|verify the drive/);
  }
  await assert.rejects(local('\\\\server.invalid\\share\\private-note.txt'));
  assert.equal(probe.mock.callCount(),5);
  assert.equal(stat.mock.callCount(),0);
});

test('drive checks are shared for range reads, refreshed on expiry and reset on another selection',windows,async t=>{
  const r=fixture(t);
  const file=r.write('pixel.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
  let now=0,type='3';
  t.mock.method(performance,'now',()=>now);
  const probe=t.mock.method(childProcess,'execFile',(_exe,_args,_opts,done)=>done(null,type));
  const [item]=await r.open([file,r.write('second.txt','sample')]);
  const request=()=>r.handle(new Request(item.url,{headers:{Range:'bytes=1-4'}}));
  for(let i=0;i<3;i++)assert.equal((await (await request()).arrayBuffer()).byteLength,4);
  assert.equal(probe.mock.callCount(),1);
  now=6000;
  type='4';
  assert.equal((await request()).status,410);
  assert.equal(probe.mock.callCount(),2);
  type='3';
  assert.ok((await r.open([file]))[0].url);
  assert.equal(probe.mock.callCount(),3);
});

test('an approved drive still rejects a path resolving to a UNC share',windows,async t=>{
  t.mock.method(childProcess,'execFile',(_exe,_args,_opts,done)=>done(null,'3'));
  t.mock.method(fs.promises,'realpath',async()=> '\\\\server.invalid\\share\\file.txt');
  await assert.rejects(local(__filename),/local drive/);
});

test('an absolute Python override reaches the isolated document worker with a 3.12 version check',async t=>{
  const r=fixture(t);
  const python=path.join(__dirname,'Synthetic Python','python.exe');
  process.env.GAMBIT_READER_PYTHON=python;
  const doc=r.write('example.rtf','{\\rtf1 local}');
  const exists=fs.existsSync;
  t.mock.method(fs,'existsSync',file=>file===python||path.basename(file)==='gambit-docs'||exists(file));
  let result=0;
  const spawn=t.mock.method(childProcess,'spawn',()=>{
    const child=new EventEmitter();
    child.stdout=new PassThrough();
    child.stdin=new PassThrough();
    queueMicrotask(()=>{
      child.stdout.end('{"text":"synthetic document"}');
      child.emit('close',result);
    });
    return child;
  });
  const [item]=await r.open([doc]);
  assert.equal(item.text,'synthetic document');
  const [exe,args,options]=spawn.mock.calls[0].arguments;
  assert.equal(exe,python);
  assert.deepEqual(args.slice(0,6),['-I','-B','-S','-X','utf8','-c']);
  assert.match(args[6],/sys.version_info.*3,12/);
  assert.equal(options.windowsHide,true);
  result=12;
  assert.match((await r.open([doc]))[0].error,/Python 3\.12/);
  if(process.platform==='win32'){
    for(const invalid of ['\\\\server.invalid\\share\\python.exe','C:\\fake\\python.cmd','C:\\..\\python.exe']){
      process.env.GAMBIT_READER_PYTHON=invalid;
      assert.match((await r.open([doc]))[0].error,/GAMBIT_READER_PYTHON/);
    }
    assert.equal(spawn.mock.callCount(),2);
  }
});
