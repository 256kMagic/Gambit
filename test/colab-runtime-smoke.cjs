'use strict';
// Windows integration check. The real child only initializes and lists tools.
// Exercise the opener separately in a Python test with a stub browser.
const path=require('node:path');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {initial,current}=require('../src/core.cjs');
const {Extensions}=require('../src/extensions.cjs');
const {setProject}=require('../src/colab-usage.cjs');
const {McpClient}=require('../src/mcp-client.cjs');

async function smoke(){
  const file=path.resolve(process.env.GAMBIT_TEST_COLAB||path.join(__dirname,'../dist/tools/colab/runtime/Scripts/colab-mcp.exe'));
  assert.equal(path.basename(file),'colab-mcp.exe');
  const db=initial(),chat=current(db);
  chat.folder=__dirname;
  let launch;
  class TestClient extends McpClient {
    constructor(config){super(config);launch=config;}
    callTool(){throw Error('Never invoke tools in this check.');}
  }
  const host={db,colabExe:file,jobs:new Map(),dialog:{reviewExtension:async()=>true}};
  const ext=host.extensions=new Extensions(host,TestClient);
  const url='https://colab.research.google.com/drive/GambitTestFixture_17';
  setProject(host,{uuid:chat.uuid,folder:chat.folder,url});
  try{
    const row=await ext.command({action:'connect',key:'gambit-colab',uuid:chat.uuid,id:chat.id});
    assert.equal(row.colabReady,false);
    assert.deepEqual(row.items.tools.map(t=>t.name),['open_colab_browser_connection']);
  }finally{await ext.close();}
  assert.deepEqual(launch.args.slice(0,3),['-I','-B','-c']);
  const script=[
    'import asyncio, sys, webbrowser, colab_mcp, colab_mcp.session as s',
    'from unittest.mock import Mock',
    'colab_mcp.main = Mock()',
    's.webbrowser.open_new = Mock()',
    launch.args[3],
    'colab_mcp.main.assert_called_once_with()',
    'assert sys.argv == ["colab-mcp"]',
    'ctx=Mock()',
    'ctx.get_state.side_effect=lambda key: {s.FE_CONNECTED_KEY:False,s.PROXY_TOKEN_KEY:"fixture",s.PROXY_PORT_KEY:1234}[key]',
    'assert asyncio.run(s.check_session_proxy_tool_fn(ctx)) is False',
    'webbrowser.open_new.assert_called_once_with("'+url+'#mcpProxyToken=fixture&mcpProxyPort=1234")'
  ].join('\n');
  execFileSync(launch.command,['-I','-B','-c',script,launch.args[4]],{timeout:30000,windowsHide:true});
  console.log('PASS · installed server handshake, pinned Python runtime and correct Drive notebook path with a mock browser');
}
smoke().catch(e=>{console.error(e.message);process.exitCode=1;});
