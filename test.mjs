import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createProvisioner,parse} from './index.js'
import {check} from './lab.js'
const frames=JSON.parse(fs.readFileSync(new URL('./fixture.json',import.meta.url)))
globalThis.WXWebAssembly={instantiate:p=>WebAssembly.instantiate(fs.readFileSync(new URL('./vendor/0.1.0/esp_prov.wasm',import.meta.url)),{})}
await check(()=>{},frames)
const s=createProvisioner()
await assert.rejects(s.scan(),{code:'STATE'})
await assert.rejects(s.connect('invalid'),{code:'QR',retryable:true})
const payload=name=>JSON.stringify({ver:'v1',transport:'ble',name,username:'test',pop:'test-only'})
for(const name of ['C5PROV_F09010','PROV_123456','产品-01','ESP32-S3-Lab'])assert.equal(parse(payload(name)).name,name)
for(const name of ['',null,' ','bad\nname','a'.repeat(30),'测'.repeat(10)])assert.throws(()=>parse(payload(name)))
let listener
const qr=JSON.stringify({ver:'v1',transport:'ble',name:'C5PROV_AABBCC',username:'test',pop:'test-only'})
globalThis.wx={openBluetoothAdapter:o=>o.success(),onBluetoothDeviceFound:f=>listener=f,offBluetoothDeviceFound:()=>listener=null,startBluetoothDevicesDiscovery:o=>o.success(),stopBluetoothDevicesDiscovery(){},closeBluetoothAdapter(){}}
const connecting=s.connect(qr)
await new Promise(r=>setTimeout(r,0));assert.ok(listener)
const other=createProvisioner();await assert.rejects(other.connect(qr),{code:'BUSY'});other.close()
s.close();s.close();await assert.rejects(connecting,{code:'CANCELLED'});assert.equal(listener,null)
console.log('PASS offline, invalid state/QR, concurrent session, cancel and cleanup')
import {currentWifi,recommend,batchMemory} from './current-wifi.js'
const fake=wifi=>({startWifi:o=>o.success(),getConnectedWifi:o=>o.success({wifi})})
const p=await currentWifi(fake({SSID:'家 5G',BSSID:'AA:BB:CC:DD:EE:FF',secure:true}))
const a={ssid:[...Buffer.from('家 5G')],auth:3,rssi:-60,channel:6},b={...a,rssi:-50,channel:36}
assert.equal(recommend([a,b],p),1);assert.equal(recommend([a],p),0)
assert.equal(recommend([a],{...p,ssid:'家 5g'}),-1)
assert.equal(recommend([a,{...b,auth:0}],p),-1);assert.equal(recommend([a],null),-1)
assert.equal(await currentWifi({}),null);assert.equal(await currentWifi({startWifi:o=>o.fail({errCode:12007}),getConnectedWifi(){}}),null)
const partial=await currentWifi({startWifi:o=>o.success(),getConnectedWifi:o=>o.partialInfo?o.success({wifi:{SSID:p.ssid}}):o.fail({errCode:12010})})
assert.equal(recommend([a],partial),0);assert.equal(partial.bssid,'')
const m=batchMemory();let sends=0
const ok=async()=>true,read=async()=>p,send=async v=>{assert.equal(v,'test-only');sends++}
m.remember(a,p,'test-only',600)
assert.equal(await m.reuse(a,p,async()=>false,read,send),'cancel');assert.equal(sends,0)
assert.equal(await m.reuse(a,p,ok,read,send),'sent');assert.equal(sends,1)
assert.equal(await m.reuse(a,p,ok,async()=>({...p,bssid:'different'}),send),'expired');assert.equal(sends,1)
m.remember(a,partial,'test-only',600);assert.equal(m.available(a,partial),false)
m.remember(a,p,'test-only',600);m.clear();assert.equal(m.available(a,p),false)
m.remember(a,p,'test-only',600)
const replace=()=>{m.clear();m.remember(a,p,'replacement',600)}
assert.equal(await m.reuse(a,p,async()=>{replace();return true},read,send),'expired')
assert.equal(await m.reuse(a,p,ok,async()=>{replace();return p},send),'expired')
assert.equal(sends,1);assert.ok(m.available(a,p));m.clear()
const clock=Date.now;let now=0;Date.now=()=>now
try{m.remember(a,p,'test-only',900);now=599999;assert.ok(m.available(a,p));now++;assert.equal(m.available(a,p),false)}finally{Date.now=clock;m.clear()}
console.log('PASS M4: SSID, bands, fallback, explicit confirm, network switch, clear, TTL')
