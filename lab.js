import client from './client.js'
// Test vectors are supplied only by the host's offline self-test.
import {api,attach} from './wechat.js'
const path='static/esp_prov.wasm'
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('')
export async function check(log,frames){
 const t=Date.now(),{instance}=await WXWebAssembly.instantiate(path,{})
 log(`模块加载 ${Date.now()-t} ms`)
 let i=0
 // The fixture and deterministic seed never reach a BLE adapter.
 const sdk=client(instance.exports,async(ep,b)=>{
  if(hex(b)!==frames[i])throw Error('向量不匹配：'+i)
  const r=Uint8Array.from(frames[i+1].match(/../g),x=>parseInt(x,16));i+=2;return r
 },()=>Uint8Array.from({length:32},(_,i)=>i+1))
 const start=Date.now();await sdk.connect('test','test-only');const ms=Date.now()-start
 const [ap]=await sdk.scan();const result=await sdk.provision(ap.ssid,'test1234');sdk.reset()
 if(i!==16||result.ip!=='192.0.2.1')throw Error('自检结果异常')
 log(`16 帧一致 · 内存 ${instance.exports.memory.buffer.byteLength/1024} KiB`);return ms
}
export function parse(text){
 let q;try{q=JSON.parse(text)}catch{}
 if(!q||q.ver!=='v1'||q.transport!=='ble'||typeof q.name!=='string'||!q.name.trim()||/[\x00-\x1f\x7f]/.test(q.name)||encodeURIComponent(q.name).replace(/%../g,'_').length>29||!['username','pop'].every(k=>typeof q[k]==='string'&&q[k].length&&q[k].length<=128))throw Error('请扫描设备的 BLE 配网码，而非小程序预览码')
 return q
}
export function validateWifi(ssid,pass,auth){
 const size=v=>typeof v==='string'?encodeURIComponent(v).replace(/%../g,'_').length:v.length
 if(!size(ssid)||size(ssid)>32)return 'Wi-Fi 名称应为 1–32 字节'
 if(auth===0)return pass?'开放网络请勿填写密码':''
 if(auth===5)return '暂不支持需要账号认证的企业网络'
 if(!pass.length)return '此网络需要密码，请输入 Wi-Fi 密码'
 if(size(pass)>63)return 'Wi-Fi 密码不能超过 63 字节'
 if([2,3,4,7].includes(auth)&&size(pass)<8)return '此网络的 Wi-Fi 密码至少需要 8 字节'
 return ''
}
export function wifiFailure(reason){
 return reason===0?'Wi-Fi 认证失败，请检查密码和路由器加密方式后重试':reason===1?'开发板未找到该热点，请检查名称、信号或重新扫描':'设备未能联网，请检查密码和信号后重试'
}
export function label(a){try{return decodeURIComponent(a.ssid.map(n=>'%'+n.toString(16).padStart(2,'0')).join(''))}catch{return '0x'+hex(a.ssid)}}
export function session(log,report,path='static/esp_prov.wasm'){
 let id='',live=true,cancelSearch,owned=false,sdk
 function guard(){if(!live)throw Error('已取消')}
 function close(){live=false;cancelSearch?.();if(id)wx.closeBLEConnection({deviceId:id});if(owned)wx.closeBluetoothAdapter({});try{sdk?.reset()}catch{};sdk=null}
 async function connect(q){
  report('正在搜索','discovering');guard();await api('openBluetoothAdapter',{});owned=true;if(!live){close();guard()}
  id=await new Promise((resolve,reject)=>{
   function done(err,d){clearTimeout(timer);wx.offBluetoothDeviceFound(found);wx.stopBluetoothDevicesDiscovery({});cancelSearch=null;err?reject(err):resolve(d)}
   const found=({devices})=>{const d=devices.find(x=>x.localName===q.name||x.name===q.name);if(d)done(null,d.deviceId)}
   const timer=setTimeout(()=>done(Error('未发现设备，请确认板子处于蓝灯呼吸状态')),15000)
   cancelSearch=()=>done(Error('已取消'));wx.onBluetoothDeviceFound(found)
   api('startBluetoothDevicesDiscovery',{allowDuplicatesKey:true}).catch(e=>done(e))
  });guard();report('正在连接蓝牙','connecting');guard();const deviceId=id
  await api('createBLEConnection',{deviceId,timeout:10000});guard()
  if(wx.setBLEMTU&&wx.getSystemInfoSync().platform==='android')try{await api('setBLEMTU',{deviceId,mtu:512})}catch{log('MTU 协商未完成，尝试系统默认值')}
  guard();try{const r=await api('getBLEMTU',{deviceId,writeType:'write'});log('ATT MTU '+r.mtu)}catch{log('无法读取 MTU')}
  guard();report('正在建立 SEC2 会话','securing');guard();const t=Date.now();sdk=await attach(id,q,path,log,()=>live);guard();log(`安全会话 ${Date.now()-t} ms`);return sdk
 }
 return {connect,close}
}
