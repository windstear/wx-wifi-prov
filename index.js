import {session,parse,validateWifi,wifiFailure} from './lab.js'
export {parse,validateWifi,wifiFailure,label} from './lab.js'
export {currentWifi,recommend} from './current-wifi.js'
let owner=null
export function createProvisioner({wasmPath='static/esp_prov.wasm',onState=()=>{},log=()=>{}}={}){
 let state='idle',sdk,busy=false
 const token={}
 function emit(next){state=next;try{onState(next)}catch{}}
 const transport=session(m=>{try{log(m)}catch{}},(_,stage)=>{if(state!=='closed')emit(stage)},wasmPath)
 const error=(code,message,retryable=false)=>Object.assign(new Error(message),{code,stage:state,retryable})
 function close(){
  if(state==='closed')return
  if(owner===token)owner=null
  sdk=null;emit('closed');transport.close()
 }
 async function run(expected,operation){
  if(busy||state!==expected)throw error('STATE','当前状态不允许此操作')
  busy=true
  try{
   const result=await operation()
   if(state==='closed')throw error('CANCELLED','已取消')
   return result
  }catch(e){
   if(state==='closed')throw error('CANCELLED','已取消')
   if(e?.retryable)throw e
   const fail=state==='applying'?error('RESULT_UNKNOWN','未确认联网结果，请检查设备状态'):error('SESSION_FAILED','连接或协议操作失败，请重新连接')
   close();throw fail
  }finally{busy=false}
 }
 return {get state(){return state},close,
  connect:text=>run('idle',async()=>{
   let qr;try{qr=parse(text)}catch{throw error('QR','设备码无效',true)}
   if(owner)throw error('BUSY','已有配网会话',true)
   owner=token;sdk=await transport.connect(qr);if(state!=='closed')emit('selecting')
  }),
  scan:()=>run('selecting',async()=>{
   emit('scanning');const list=await sdk.scan();if(state!=='closed')emit('selecting');return list
  }),
  provision:(ap,password='',progress)=>run('selecting',async()=>{
   const id=ap?.ssid
   if(!(typeof id==='string'||Array.isArray(id)||id instanceof Uint8Array)||typeof password!=='string')throw error('INPUT','无效网络参数',true)
   const issue=validateWifi(id,password,ap.auth)
   if(issue)throw error('INPUT',issue,true)
   emit('applying')
   const result=await sdk.provision(id,password,(s,t)=>{if(state!=='closed')try{progress?.(s,t)}catch{}})
   if(state==='closed')return
   if(result.state===3){
    const reason=result.reason
    const e=error(reason===0?'AUTH':reason===1?'AP_NOT_FOUND':'WIFI',wifiFailure(reason),true)
    e.reason=reason;emit('selecting');throw e
   }
   if(result.state!==0||!result.ip||result.ip==='0.0.0.0')throw Error('missing IP')
   emit('connected');return result
  })
 }
}
