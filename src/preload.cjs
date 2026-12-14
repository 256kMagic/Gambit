'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('relay',{
  files:async (op,data={})=>{
    const reply=await ipcRenderer.invoke('relay:files',op,data);
    if(reply.error)throw Error(reply.error);
    return reply.value;
  },
  dropFiles: async files=>{
    const names=files.slice(0,13).map(file=>webUtils.getPathForFile(file));
    const reply=await ipcRenderer.invoke('relay:drop',names);
    if(reply.error)throw Error(reply.error);
    return reply.value;
  },
  site:(op,id,route)=>ipcRenderer.invoke('relay:site',op,id,route),
  onSite:fn=>{ipcRenderer.on('relay:site-state',(_,event)=>fn(event));},
  onBrowserShortcut:fn=>{ipcRenderer.on('relay:browser-shortcut',(_,action)=>fn(action));},
  terminal:(op,data)=>ipcRenderer.invoke('relay:terminal',op,data),
  onTerminal:fn=>{ ipcRenderer.on('relay:terminal-output',(_,event)=>fn(event)); },
  call: async (op,data) => {
    const reply = await ipcRenderer.invoke('relay',op,data);
    if (reply.error) throw Error(reply.error);
    return reply.value;
  },
  onEvent: fn => ipcRenderer.on('event',(_,name,value) => fn(name,value))
});
