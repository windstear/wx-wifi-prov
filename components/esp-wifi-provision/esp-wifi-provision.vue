<template>
 <view class="panel">
  <view class="row"><text class="brand">ESP Wi-Fi</text><text class="tag">BLE · SEC2</text></view>
  <view class="title">{{ heading }}</view>
  <view class="hint" v-if="phase==='home'">请让设备进入配网模式，再扫描设备上的配网码。</view>
  <view class="steps"><text v-for="(s,i) in steps" :key="s" :class="{active:i<=step}">{{s}}</text></view>
  <view v-if="phase==='done'" class="ok">局域网 IP：{{ip}}</view>
  <view v-if="cached" class="row hint"><text>仅本次批量配网可复用密码</text><text class="link" @tap="forget">清除密码</text></view>
  <view v-if="phase==='pick'">
   <view class="hint">目标设备：{{target}}</view>
   <view v-if="preferred>=0" class="chosen recommend" @tap="choose(preferred)">
    <view class="row"><text class="link">手机当前 Wi-Fi</text><text class="signal">设备可见 · {{aps[preferred].channel>14?'5':'2.4'}} GHz</text></view>
    <view class="network">{{aps[preferred].text}}</view>
   </view>
   <view v-if="!expanded" class="link" @tap="expanded=true">选择其他 Wi-Fi</view>
   <view v-if="expanded">
   <view class="row"><text>附近网络 · {{aps.length}}</text><text class="link" @tap="scan">重新扫描</text></view>
   <scroll-view scroll-y class="list" v-if="aps.length"><view v-for="(a,i) in aps" :key="i" class="row ap" :class="{chosen:i===idx}" @tap="choose(i)"><text class="ssid">{{a.text}}</text><text class="signal">{{a.channel>14?'5':'2.4'}} GHz · {{a.rssi}} dBm</text></view></scroll-view>
   <view class="link manual" @tap="choose(-1)">手动输入 / 隐藏网络</view>
   <view v-if="idx===-1"><input v-model="manual" maxlength="32" placeholder="Wi-Fi 名称"/><view class="row hint">开放网络（无需密码）<switch :checked="isOpen" @change="toggle"/></view></view>
   </view>
   <view v-if="idx>=0&&expanded" class="hint">已选：{{aps[idx].text}}</view>
   <view v-if="reuse" class="link" @tap="forget">不用上次的密码，重新输入</view>
   <input v-if="idx!==-2&&!open&&!reuse" v-model="pass" password maxlength="63" placeholder="请输入 Wi-Fi 密码" @input="message=''"/>
   <view v-if="canRemember&&idx>=0&&idx===preferred&&!reuse&&!open" class="row hint"><text>成功后为下一台临时保留密码（最多 {{ttl}} 秒）</text><switch :checked="optIn" @change="optIn=$event.detail.value"/></view>
   <view v-if="open" class="hint">开放网络，不发送密码</view>
  </view>
  <view v-if="message" class="error">{{message}}</view>
  <button v-if="phase==='pick'" :disabled="idx===-2||(idx===-1&&!manual)" class="primary" @tap="submit">{{reuse?'确认使用上次的密码':'连接 Wi-Fi'}}</button>
  <view v-if="idle"><button class="primary" @tap="start(false)">{{phase==='home'?'扫码连接设备':phase==='done'?'扫码配置下一台':'重新扫码'}}</button><view v-if="allowManual" class="link manual" @tap="start(true)">手动输入设备码 JSON</view></view>
  <button v-else class="secondary" @tap="cancel">{{phase==='applying'?'停止等待（不撤销已发送配置）':'取消并断开'}}</button>
 </view>
</template>
<script setup>
import {ref,computed,onBeforeUnmount} from 'vue'
import {createProvisioner,label,validateWifi,parse} from '../../index.js'
import {batchMemory,currentWifi,recommend} from '../../current-wifi.js'
const props=defineProps({wasmPath:{type:String,default:'static/esp_prov.wasm'},allowManual:Boolean,preferCurrentWifi:{type:Boolean,default:true},reuseSessionCredentials:Boolean,credentialTtl:{type:Number,default:600}})
const preferred=ref(-1),expanded=ref(true),cached=ref(false),optIn=ref(false),target=ref(''),canRemember=ref(false)
let phone=null
const batch=batchMemory(v=>{cached.value=v})
const reuse=computed(()=>cached.value&&props.reuseSessionCredentials&&idx.value>=0&&idx.value===preferred.value)
function forget(){batch.clear();optIn.value=false}
let networkRevision=0
function networkChanged(){networkRevision++;phone=null;canRemember.value=false;forget();preferred.value=-1;expanded.value=true;if(phase.value==='pick')heading.value='选择 Wi-Fi'}
if(typeof wx!=='undefined')wx.onNetworkStatusChange?.(networkChanged)
const emit=defineEmits(['success','error','cancel','state','log'])
const phase=ref('home'),heading=ref('连接设备'),step=ref(-1),message=ref(''),ip=ref('')
const aps=ref([]),idx=ref(-2),manual=ref(''),pass=ref(''),isOpen=ref(false)
const steps=['发现','握手','选网','联网']
const idle=computed(()=>['home','error','done'].includes(phase.value))
const open=computed(()=>idx.value===-1?isOpen.value:aps.value[idx.value]?.auth===0)
let seq=0,session
function set(p,h,n){phase.value=p;heading.value=h;step.value=n;emit('state',p)}
const ttl=computed(()=>Math.min(600,Math.floor(props.credentialTtl)))
function choose(i){if(phase.value==='pick')heading.value=i>=0&&i===preferred.value?'连接手机当前网络':'选择 Wi-Fi';optIn.value=false;idx.value=i;pass.value='';manual.value='';isOpen.value=false;message.value=''}
function toggle(e){isOpen.value=e.detail.value;pass.value='';message.value=''}
function release(){++seq;session?.close();session=null;phone=null;preferred.value=-1;expanded.value=true;canRemember.value=false;target.value='';aps.value=[];choose(-2)}
function cancel(){forget();release();set('home','连接设备',-1);emit('cancel')}
onBeforeUnmount(()=>{if(typeof wx!=='undefined')wx.offNetworkStatusChange?.(networkChanged);forget();release()})
defineExpose({cancel,clearCredentials:forget})
function fail(e){
 forget()
 const retry=e.retryable&&session?.state==='selecting'
 const info={code:e.code||'SCAN',stage:e.stage||phase.value,retryable:!!retry,message:e.code?e.message:'未能读取设备码，请重新扫码'}
 if(!retry)release()
 pass.value='';message.value=info.message
 set(retry?'pick':'error',retry?'请检查网络配置':info.code==='RESULT_UNKNOWN'?'请确认设备联网状态':'连接未完成',retry?2:step.value)
 emit('error',info)
}
async function start(input){
 if(!idle.value)return
 release();const token=seq;set('reading',input?'输入设备码':'扫描设备码',0)
 try{
  const text=await new Promise((resolve,reject)=>{
   const failed=e=>e.errMsg?.includes('cancel')?resolve(null):reject(Error('scan'))
   if(input)wx.showModal({title:'设备码 JSON（含配网口令）',editable:true,success:r=>resolve(r.confirm?r.content:null),fail:failed})
   else wx.scanCode({scanType:['qrCode'],success:r=>resolve(r.result),fail:failed})
  })
  if(token!==seq)return
  if(text===null)return cancel()
  session=createProvisioner({wasmPath:props.wasmPath,log:m=>{if(seq===token)emit('log',m)},onState:s=>{
   if(seq!==token)return
   if(s==='discovering')set(s,'正在搜索设备',0)
   if(s==='connecting')set(s,'正在连接蓝牙',0)
   if(s==='securing')set(s,'正在建立安全会话',1)
  }})
  await session.connect(text);if(token!==seq)return
  target.value=parse(text).name;await scan()
 }catch(e){if(seq===token)fail(e)}
}
async function scan(){
 if(!session||session.state!=='selecting')return
 const token=seq,revision=networkRevision;choose(-2);set('scanning','设备正在扫描 Wi-Fi',2)
 try{
  const [list,current]=await Promise.all([session.scan(),props.preferCurrentWifi?currentWifi():null]);if(token!==seq)return
  phone=revision===networkRevision?current:null
  aps.value=list.filter(a=>a.ssid.length).sort((a,b)=>b.rssi-a.rssi).map(a=>({...a,text:label(a)}))
  const i=recommend(aps.value,phone)
  preferred.value=i;expanded.value=i<0;choose(i<0?-2:i)
  canRemember.value=!!(props.reuseSessionCredentials&&ttl.value>0&&phone?.bssid&&i>=0&&!open.value)
  if(!canRemember.value)forget();else batch.available(aps.value[i],phone)
  set('pick',i<0?'选择 Wi-Fi':'连接手机当前网络',2);emit('log',`扫描完成 · ${list.length} 条`)
 }catch(e){if(seq===token)fail(e)}
}
async function submit(){
 if(phase.value!=='pick'||idx.value===-2)return
 const token=seq,ap=aps.value[idx.value]||{ssid:manual.value,auth:isOpen.value?0:null}
 const before=phone
 async function send(password,save=false){
  if(token!==seq)return
  pass.value='';set('applying','正在连接 Wi-Fi',3)
  const result=await session.provision(ap,password,(s,t)=>{if(seq===token)heading.value=`正在联网 · ${t}s${s.remaining!=null?' · 剩余尝试 '+s.remaining+' 次':''}`})
  if(token!==seq)return
  if(save&&optIn.value&&phone===before&&props.reuseSessionCredentials)batch.remember(ap,phone,password,ttl.value)
  ip.value=result.ip;release();set('done','已连接 Wi-Fi',3);emit('success',{ip:result.ip})
 }
 try{
  if(reuse.value){
   set('confirming','确认目标设备',2)
   const confirm=()=>new Promise(resolve=>wx.showModal({title:'确认发送 Wi-Fi 密码',content:`设备：${target.value}\n网络：${ap.text}\n请确认这是你信任的设备。`,confirmText:'确认发送',cancelText:'返回',success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
   const status=await batch.reuse(ap,before,confirm,()=>currentWifi(),password=>send(password))
   if(token!==seq)return
   if(status==='expired'){networkChanged();choose(-2);message.value='网络变化或密码已过期，请重新选网或扫描'}
   set('pick','选择 Wi-Fi',2);return
  }
  const password=open.value?'':pass.value
  message.value=validateWifi(ap.ssid,password,ap.auth);if(message.value)return
  const save=canRemember.value&&idx.value===preferred.value&&optIn.value
  batch.clear();await send(password,save)
 }catch(e){if(seq===token)fail(e)}
}
</script>
<style scoped>
.recommend{padding:8rpx 24rpx 24rpx;border-radius:16rpx;margin-top:16rpx}.network{font-weight:600;overflow-wrap:anywhere;font-size:34rpx;white-space:pre-wrap}
.panel{background:white;color:#1b313b;padding:32rpx;border-radius:24rpx;border:1px solid #dce6eb}.row,.steps{display:flex;justify-content:space-between;align-items:center;gap:12rpx}.brand{font-weight:700;font-size:32rpx}.tag,.hint,.signal{font-size:24rpx;color:#526470}.title{font-size:40rpx;font-weight:600;margin-top:32rpx}.hint,.error,.ok{margin-top:16rpx;line-height:1.6}.steps{margin:32rpx 0;color:#647480;font-size:24rpx}.steps text{flex:1;border-top:6rpx solid #e5ebee;padding-top:12rpx}.steps .active{border-color:#007665;color:#006856}.link,.ok{color:#006856}.link{font-size:26rpx;padding:16rpx 0}.manual{text-align:center;margin-top:12rpx}.ap{padding:22rpx 12rpx;border-bottom:1px solid #edf1f5}.chosen{background:#ddf4ec}.list{max-height:410rpx}.ssid{max-width:52%;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}.error{color:#a53124}.panel input,.secondary{background:#f2f6fa;color:#183741}.panel input{padding:22rpx;border-radius:12rpx;margin-top:16rpx}.panel button{margin-top:24rpx;border-radius:14rpx;font-size:30rpx}.primary{background:#006c62;color:white}.primary[disabled]{opacity:.55}
</style>
