const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('paper',{
  call:(op,args)=>ipcRenderer.invoke('studio:call',op,args),
  listen:(fn)=>{
    const handler=(_event,update)=>fn(update)
    ipcRenderer.on('studio:tasks',handler)
    return ()=>ipcRenderer.removeListener('studio:tasks',handler)
  }
})
