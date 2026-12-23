// Never request the phone's stored password. SSID is a hint, not an identity.
function call(api,key,args={}){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('timeout')),2500)
  const finish=fn=>v=>{clearTimeout(timer);fn(v)}
  try{api[key]({...args,success:finish(resolve),fail:finish(reject)})}catch(e){finish(reject)(e)}
 })
}
export async function currentWifi(api=typeof wx==='undefined'?null:wx){
 if(!api?.startWifi||!api.getConnectedWifi)return null
 try{
  await call(api,'startWifi')
  let r
  try{r=await call(api,'getConnectedWifi')}
  catch(e){if(e?.errCode!==12010)return null;r=await call(api,'getConnectedWifi',{partialInfo:true})}
  const {SSID:ssid,BSSID,secure}=r.wifi
  if(typeof ssid!=='string'||!ssid.trim()||/^(<unknown ssid>|unknown ssid|0x)$/i.test(ssid)||/[\x00-\x1f\x7f]/.test(ssid))return null
  const mac=String(BSSID||'').toLowerCase().replace(/-/g,':')
  const bssid=/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac)&&!['02:00:00:00:00:00','00:00:00:00:00:00','ff:ff:ff:ff:ff:ff'].includes(mac)?mac:''
  return {ssid,bssid,secure}
 }catch{return null}
}
function matches(ap,phone){
 if(!phone||!ap?.ssid)return false
 try{
  const bytes=unescape(encodeURIComponent(phone.ssid))
  return bytes.length===ap.ssid.length&&Array.from(ap.ssid).every((v,i)=>v===bytes.charCodeAt(i))
 }catch{return false}
}
export function recommend(aps,phone){
 const same=aps.filter(a=>matches(a,phone))
 if(!same.length||new Set(same.map(a=>a.auth)).size!==1)return -1
 const auth=same[0].auth
 if(![0,2,3,4,6,7].includes(auth)||typeof phone.secure==='boolean'&&phone.secure!==(auth!==0))return -1
 return aps.indexOf(same.reduce((x,y)=>x.rssi>=y.rssi?x:y))
}
// One cache per mounted panel. No raw credential getter and no persistence.
export function batchMemory(onChange=()=>{}){
 let item,timer,revision=0
 function clear(){revision++;clearTimeout(timer);item=null;onChange(false)}
 function key(ap,phone){
  if(!phone?.bssid||phone.secure===false||!matches(ap,phone)||![2,3,4,6,7].includes(ap.auth))return ''
  return JSON.stringify([phone.ssid,phone.bssid,ap.auth])
 }
 function available(ap,phone){
  if(item&&(Date.now()>=item.until||item.key!==key(ap,phone)))clear()
  return !!item
 }
 function remember(ap,phone,password,seconds){
  clear();const id=key(ap,phone),ms=Math.min(600,Math.floor(seconds))*1000
  if(!id||!password||!Number.isFinite(ms)||ms<=0)return
  item={key:id,password,until:Date.now()+ms};timer=setTimeout(clear,ms);onChange(true)
 }
 async function reuse(ap,phone,confirm,read,send){
  if(!available(ap,phone))return 'expired'
  const approvedRevision=revision
  if(!await confirm())return 'cancel'
  if(approvedRevision!==revision)return 'expired'
  const fresh=await read()
  if(approvedRevision!==revision||!available(ap,fresh))return 'expired'
  await send(item.password);return 'sent'
 }
 return {clear,remember,available,reuse}
}
