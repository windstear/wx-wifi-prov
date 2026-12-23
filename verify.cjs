// Offline ABI contract test only. No BLE, no production credentials.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto')
const dir=__dirname+'/vendor/0.1.0/',m=require(dir+'manifest.json')
const bytes=fs.readFileSync(dir+'esp_prov.wasm')
assert.deepEqual([m.name,m.version,m.abi,m.security,m.patch,m.file,m.bytes],['sec2-rust','0.1.0',1,2,1,'esp_prov.wasm',bytes.length])
assert.equal(m.sha256,'cec2b73def6de8f85560afca14a1bf4bd657afed2dbc9f2580e9ebc32caea63f')
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),m.sha256)
const mod=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(mod),[])
const w=new WebAssembly.Instance(mod).exports,f=require('./fixture.json').map(s=>Buffer.from(s,'hex'))
function call(op,data=[]){const p=w.buffer();new Uint8Array(w.memory.buffer,p,data.length).set(data);const n=w.run(op,data.length);assert(n>=0&&n<=4096);return Buffer.from(new Uint8Array(w.memory.buffer,p,n))}
const pair=(s,t)=>[s.length,...Buffer.from(s+t)]
assert.deepEqual(call(1,[...Array.from({length:32},(_,i)=>i+1),...pair('test','test-only')]),f[0]);assert.deepEqual(call(2,f[1]),f[2]);call(3,f[3]);let i=4
for(const [op,input] of [[10],[12],[14,[0,0]],[22,pair('lab','test1234')],[24],[20]]){
 assert.deepEqual(call(op,input),f[i++]);const value=JSON.parse(call(op+1,f[i++]).toString())
 if(op===14)assert.equal(value[0].channel,36)
 if(op===20)assert.equal(value.ip,'192.0.2.1')
}
call(0);assert.equal(i,16);console.log('PASS: pinned binary, ABI 1, 16 frames, channel 36, LAN IP')
