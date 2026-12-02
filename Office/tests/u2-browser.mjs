import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {readFile,readdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import {buildEnterprise} from '../enterprise-build.mjs';
const root=resolve('dist/pages'),version=(await readFile('Office/VERSION','utf8')).trim();
const readDir=async dir=>Object.fromEntries(await Promise.all((await readdir(dir)).map(async n=>[n,await readFile(join(dir,n))])));
const free=await readDir(root),html=free['index.html'].toString();
const dir=await mkdtemp(join(tmpdir(),'metamago-u2-'));
const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const config={publicKey:pair.publicKey.export({format:'jwk'}),recipient:'admin@example.invalid'};
let browser,server;
try{
 const builds=[];
 for(const recipient of [config.recipient,'changed@example.invalid']){
  await buildEnterprise({html,config:{...config,recipient},dir:join(dir,'build'),version});
  builds.push(await readDir(join(dir,'build')));
 }
 const revision=b=>b['index.html'].toString().match(/<meta name="metamago-shell-revision" content="([a-f0-9]{64})">/)[1];
 assert.notEqual(revision(builds[0]),revision(builds[1]));
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem'),'-days','1','-subj','/CN=localhost'],{stdio:'ignore'});
 let phase=0,registry='{}',hits=0;
 const scopes=['/MetaMago/','/apache/apps/metamago/','/free/','/'];
 const types={html:'text/html',js:'application/javascript',webmanifest:'application/manifest+json',png:'image/png',txt:'text/plain',json:'application/json'};
 server=createServer({key:await readFile(join(dir,'key.pem')),cert:await readFile(join(dir,'cert.pem'))},(req,res)=>{
  const pathname=new URL(req.url,'https://localhost').pathname;
  const scope=scopes.find(s=>pathname.startsWith(s)),name=pathname.slice(scope.length)||'index.html';
  const files=scope==='/free/'?free:builds[phase];
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type',types[name.split('.').pop()]||'text/plain');
  if(name==='autorizzazioni.json'){hits++;res.end(registry);return}
  if(!Object.hasOwn(files,name)){res.writeHead(404).end();return}
  res.end(files[name]);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='https://localhost:'+server.address().port;
 browser=await chromium.launch({args:['--ignore-certificate-errors']});
 const ctx=await browser.newContext({ignoreHTTPSErrors:true});
 const openPage=async(scope)=>{
  const p=await ctx.newPage();
  p.on('pageerror',e=>console.error(scope,'pageerror',e.message));
  p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.error(scope,m.type(),m.text().slice(0,1000))});
  p.on('requestfailed',q=>console.error(scope,'requestfailed',q.url(),q.failure()));
  p.on('response',q=>{if(q.status()>=400)console.error(scope,'HTTP',q.status(),q.url())});
  await p.goto(origin+scope);
  try{await p.waitForFunction(()=>!!navigator.serviceWorker.controller)}
  catch(e){console.error(scope,await p.evaluate(async()=>({secure:isSecureContext,revision:document.querySelector('meta[name=metamago-shell-revision]')?.content,activation:document.querySelector('#enterpriseActivation')?.textContent,update:document.querySelector('#updateCheckStatus')?.textContent,registrations:(await navigator.serviceWorker.getRegistrations()).map(r=>({scope:r.scope,installing:r.installing?.state,waiting:r.waiting?.state,active:r.active?.state})),keys:await caches.keys()})));throw e}
  return p;
 };
 const check=async(p,expected)=>{await p.getByRole('button',{name:'Verifica autorizzazione'}).click();await p.waitForFunction(e=>document.querySelector('#enterpriseActivation [role=status]')?.textContent===e,expected)};
 const identity=()=>new Promise(resolve=>{
  const controller=navigator.serviceWorker.controller;
  if(!controller){resolve(null);return}
  const c=new MessageChannel(),timer=setTimeout(()=>{c.port1.close();resolve(null)},2000);
  c.port1.onmessage=e=>{clearTimeout(timer);c.port1.close();resolve(e.data)};
  try{controller.postMessage({type:'METAMAGO_VERSION'},[c.port2])}catch{clearTimeout(timer);c.port1.close();resolve(null)}
 });
 const signed=(token,enabled)=>{
  const now=Date.now(),payload=Buffer.from(JSON.stringify({version:1,issuedAt:new Date(now).toISOString(),expiresAt:new Date(now+86400000).toISOString(),users:[{tokenHash:createHash('sha256').update(Buffer.from(token,'base64url')).digest('hex'),enabled,expiresAt:new Date(now+3600000).toISOString(),features:['unlock']}]}));
  return JSON.stringify({version:1,payload:payload.toString('base64url'),signature:sign('sha256',payload,{key:pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url')});
 };
 const cachedRegistry=()=>caches.keys().then(async keys=>{for(const k of keys){for(const req of await (await caches.open(k)).keys())if(new URL(req.url).pathname.endsWith('/autorizzazioni.json'))return true}return false});
 const freePage=await openPage('/free/');
 assert.equal(await freePage.locator('#enterpriseActivation').count(),0);
 assert.equal(await freePage.locator('#mainContent').getAttribute('inert'),null);
 const freeKey='MetaMago-shell:'+origin+'/free/:'+version;
 await freePage.evaluate(()=>caches.open('unrelated-u2'));
 for(const scope of ['/MetaMago/','/apache/apps/metamago/','/']){
  phase=0;registry='{}';
  console.log('Testing scope',scope);let p=await openPage(scope);
  await p.waitForFunction(()=>/^[A-Za-z0-9_-]{43}$/.test(document.querySelector('#enterpriseActivation output')?.textContent||'')&&!document.querySelector('#enterpriseActivation button')?.disabled);
  const token=await p.locator('#enterpriseActivation output').textContent();
  assert.match(token,/^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(await p.evaluate(identity),{version,revision:revision(builds[0])});
  assert.equal(await p.locator('#mainContent').getAttribute('inert'),'');
  registry=signed(token,true);const before=hits;
  await check(p,'Autorizzazione verificata');assert.ok(hits>before);
  assert.equal(await p.locator('#mainContent').isVisible(),false);
  registry=signed(token,false);await check(p,'Autorizzazione non disponibile: not-authorized');
  assert.equal(await p.evaluate(cachedRegistry),false);
  registry=signed(token,true);await check(p,'Autorizzazione verificata');
  await ctx.setOffline(true);await check(p,'Autorizzazione non disponibile: unavailable');
  await p.reload();await p.waitForFunction(()=>document.querySelector('#enterpriseActivation [role=status]')?.textContent==='Autorizzazione non disponibile: unavailable');
  await freePage.reload();assert.equal(await freePage.locator('#editionTag').textContent(),'v'+version);
  await ctx.setOffline(false);
  phase=1;
  await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update()});
  // Observe and message the same waiting worker in one browser evaluation.
  // The registration can change between Playwright calls (including automatic activation).
  await p.waitForFunction(async rev=>{
   const r=await navigator.serviceWorker.getRegistration();
   const waiting=r?.waiting;
   if(waiting){try{waiting.postMessage({type:'METAMAGO_ACTIVATE'});return true}catch{return false}}
   const controller=navigator.serviceWorker.controller;
   if(!controller)return false;
   return new Promise(resolve=>{
    const m=new MessageChannel(),t=setTimeout(()=>{m.port1.close();resolve(false)},1000);
    m.port1.onmessage=e=>{clearTimeout(t);m.port1.close();resolve(e.data?.revision===rev)};
    try{controller.postMessage({type:'METAMAGO_VERSION'},[m.port2])}catch{clearTimeout(t);m.port1.close();resolve(false)}
   });
  },revision(builds[1]));
  await p.waitForFunction(async rev=>{const c=navigator.serviceWorker.controller;if(!c)return false;return new Promise(resolve=>{const m=new MessageChannel(),t=setTimeout(()=>resolve(false),1000);m.port1.onmessage=e=>{clearTimeout(t);m.port1.close();resolve(e.data?.revision===rev)};c.postMessage({type:'METAMAGO_VERSION'},[m.port2])})},revision(builds[1]));
  // A controller can answer messages while activation is still in progress.
  // Wait for activation to finish before issuing the navigation; otherwise an
  // in-flight automatic reload may still return the previous cached shell.
  await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r?.active?.state==='activated'&&navigator.serviceWorker.controller?.state==='activated'});
  // Navigate explicitly to the canonical shell URL after activation, rather than
  // using Chromium's reload path (which can retain the previous navigation).
  const expectedRevision=revision(builds[1]);
  // Use a fresh client to avoid Chromium retaining the previous document on
  // same-URL navigation. Inspect the actual DOM, not the evictable CDP body.
  const updated=await ctx.newPage();
  const navigation=await updated.goto(origin+scope+'index.html');
  assert.ok(navigation?.ok());
  try {
   await updated.waitForFunction(rev=>document.querySelector('meta[name=metamago-shell-revision]')?.content===rev,expectedRevision);
  } catch (error) {
   console.error('Updated shell diagnostics', JSON.stringify(await updated.evaluate(async ({scope,expectedRevision})=>{
    const entries=[];
    for(const key of await caches.keys()){
     const cache=await caches.open(key);
     const response=await cache.match(new URL(scope+'index.html',location.origin).href);
     entries.push({key,revision:response?(await response.text()).match(/<meta name="metamago-shell-revision" content="([^"]+)">/)?.[1]:null});
    }
    return {url:location.href,expectedRevision,actualRevision:document.querySelector('meta[name=metamago-shell-revision]')?.content,controller:navigator.serviceWorker.controller?.scriptURL,entries,registrations:(await navigator.serviceWorker.getRegistrations()).map(r=>({scope:r.scope,active:r.active?.state,waiting:r.waiting?.state}))};
   },{scope,expectedRevision})));
   throw error;
  }
  await updated.waitForFunction(()=>!!navigator.serviceWorker.controller);
  assert.deepEqual(await updated.evaluate(identity),{version,revision:expectedRevision});
  await p.close();
  p=updated;
  // Navigation can finish before clients.claim() restores the controller.
  await p.waitForFunction(async rev=>{const c=navigator.serviceWorker.controller;if(!c)return false;return new Promise(resolve=>{const m=new MessageChannel(),t=setTimeout(()=>{m.port1.close();resolve(false)},1000);m.port1.onmessage=e=>{clearTimeout(t);m.port1.close();resolve(e.data?.revision===rev)};c.postMessage({type:'METAMAGO_VERSION'},[m.port2])})},revision(builds[1]));
  await p.waitForFunction(rev=>document.querySelector('meta[name=metamago-shell-revision]')?.content===rev,revision(builds[1]));
  await ctx.setOffline(true);
  try {
   await p.goto(origin+scope);
   assert.equal(await p.locator('meta[name=metamago-shell-revision]').getAttribute('content'),expectedRevision);
   await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
   assert.deepEqual(await p.evaluate(identity),{version,revision:expectedRevision});
  } finally {await ctx.setOffline(false)}
  assert.equal(await p.locator('meta[name=metamago-shell-revision]').getAttribute('content'),revision(builds[1]));
  await p.waitForFunction(async ({version,revision})=>{
   const controller=navigator.serviceWorker.controller;if(!controller)return false;
   return new Promise(resolve=>{const m=new MessageChannel(),t=setTimeout(()=>{m.port1.close();resolve(false)},1000);m.port1.onmessage=e=>{clearTimeout(t);m.port1.close();resolve(e.data?.version===version&&e.data?.revision===revision)};try{controller.postMessage({type:'METAMAGO_VERSION'},[m.port2])}catch{clearTimeout(t);m.port1.close();resolve(false)}});
  },{version,revision:revision(builds[1])});
  const keys=await p.evaluate(()=>caches.keys());
  assert.ok(keys.includes(freeKey));assert.ok(keys.includes('unrelated-u2'));
  assert.ok(keys.includes('MetaMago-shell:'+origin+scope+':'+version+':'+revision(builds[1])));
  assert.ok(!keys.includes('MetaMago-shell:'+origin+scope+':'+version+':'+revision(builds[0])));
  assert.equal(await p.evaluate(cachedRegistry),false);
  await p.close();
 }
 assert.equal(await freePage.locator('#enterpriseActivation').count(),0);
 console.log('PASS U2 HTTPS root, Pages and Apache paths, same-version controller, revocation, offline and cache isolation');
}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true})}
