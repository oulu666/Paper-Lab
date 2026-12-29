import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {digest,safeRelative} from './io.mjs'

const maxBytes=64*1024**2,maxFiles=6000
const record=value=>value!==null&&typeof value==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(value))
const validId=id=>typeof id==='string'&&id.length>0&&id.length<=128&&!/[\0-\x1f]/.test(id)

function checkProject(project){
  if(!validId(project?.id)||!record(project.files))throw Error('草稿对应的项目无效。')
}

function checkDraft(file,text){
  safeRelative(file)
  if(Object.hasOwn(Object.prototype,file)||file==='prototype'||typeof text!=='string'||text.length>8000000||text.includes('\0'))
    throw Error('草稿无效或过大。')
}

// 文件名只用作草稿索引 恢复记录始终位于项目的私有目录
function recoveryPath(stateDir){
  if(typeof stateDir!=='string'||!path.isAbsolute(stateDir)||/^[\\/]{2}/.test(stateDir)||
     stateDir.includes('\0')||stateDir.split(/[\\/]/).includes('..'))
    throw Error('草稿目录无效。')
  const dir=path.resolve(stateDir),root=path.parse(dir).root
  if(dir===root)throw Error('草稿目录无效。')
  let current=root
  for(const part of dir.slice(root.length).split(path.sep)){
    current=path.join(current,part)
    const stat=fs.lstatSync(current,{throwIfNoEntry:false})
    if(!stat)break
    if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('草稿目录不可用或含有符号链接。')
  }
  return path.join(dir,'recovery.json')
}

function decode(bytes){
  const {checksum,...data}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  if(data.version!==1||!validId(data.projectId)||!Number.isSafeInteger(data.savedAt)||data.savedAt<=0||
     !Array.isArray(data.entries)||!data.entries.length||data.entries.length>maxFiles||
     checksum!==digest(JSON.stringify(data)))return null
  const seen=new Set()
  for(const {file,text,base} of data.entries){
    checkDraft(file,text)
    if(seen.has(file)||typeof base!=='string'||!/^[a-f0-9]{64}$/.test(base))return null
    seen.add(file)
  }
  return data
}

function load(target){
  const stat=fs.lstatSync(target,{throwIfNoEntry:false})
  if(!stat)return null
  if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1)throw Error('草稿记录必须是独立的普通文件。')
  if(stat.size<=maxBytes){
    const bytes=fs.readFileSync(target)
    let data
    try{data=decode(bytes)}catch{data=null}
    if(data)return data
  }
  // 不覆盖损坏或版本未知的记录 保留原始字节以便手工找回
  fs.renameSync(target,path.join(path.dirname(target),'recovery.corrupt-'+randomUUID()+'.json'))
  return null
}

function replace(target,content){
  const dir=path.dirname(target)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const temp=path.join(dir,'.recovery-'+randomUUID()+'.tmp')
  const fd=fs.openSync(temp,'wx',0o600)
  try{
    try{
      fs.writeFileSync(fd,content)
      fs.fsyncSync(fd)
    }finally{fs.closeSync(fd)}
    fs.renameSync(temp,target)
  }catch(error){
    fs.rmSync(temp,{force:true})
    throw error
  }
}

export function saveRecovery(stateDir,project,drafts){
  checkProject(project)
  if(!record(drafts))throw Error('草稿列表无效。')
  const keys=Reflect.ownKeys(drafts)
  if(keys.length>maxFiles)throw Error('草稿文件过多。')
  const entries=[]
  let size=0
  for(const file of keys){
    const {enumerable,value:text}=Object.getOwnPropertyDescriptor(drafts,file)
    checkDraft(file,text)
    if(!enumerable||!Object.hasOwn(project.files,file)||typeof project.files[file]!=='string')
      throw Error('项目内没有指定的草稿文件。')
    const original=project.files[file]
    if(text===original)continue
    size+=Buffer.byteLength(JSON.stringify(text))
    if(size>maxBytes)throw Error('草稿总大小超过64 MB。')
    entries.push({file,base:digest(original),text})
  }
  const target=recoveryPath(stateDir),previous=load(target)
  if(previous&&previous.projectId!==project.id)throw Error('草稿属于其他项目，未覆盖。')
  if(!entries.length){
    if(previous)fs.unlinkSync(target)
    return null
  }
  if(previous?.entries.length===entries.length&&entries.every(({file,base,text},index)=>{
    const old=previous.entries[index]
    return file===old.file&&base===old.base&&text===old.text
  }))return previous.savedAt
  const data={version:1,projectId:project.id,savedAt:Date.now(),entries}
  const content=JSON.stringify({...data,checksum:digest(JSON.stringify(data))})
  if(Buffer.byteLength(content)>maxBytes)throw Error('草稿总大小超过64 MB。')
  replace(target,content)
  return data.savedAt
}

export function readRecovery(stateDir,project){
  checkProject(project)
  const data=load(recoveryPath(stateDir))
  if(!data||data.projectId!==project.id)return null
  const drafts={},conflicts={}
  for(const {file,base,text} of data.entries){
    if(!Object.hasOwn(project.files,file)||typeof project.files[file]!=='string'||digest(project.files[file])!==base)
      conflicts[file]=text
    else drafts[file]=text
  }
  return {drafts,conflicts,savedAt:data.savedAt}
}

export function clearRecovery(stateDir){
  const target=recoveryPath(stateDir)
  if(load(target))fs.unlinkSync(target)
}
