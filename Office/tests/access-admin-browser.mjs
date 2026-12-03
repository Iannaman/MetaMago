import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({offline:true,acceptDownloads:true});
 const errors=[],network=[],downloads=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
 page.on('dialog',d=>d.accept());
 page.on('download',d=>downloads.push(d));
 await page.goto(new URL('../admin.html',import.meta.url).href);
 const id=x=>page.locator('#'+x);
 const waitStatus=s=>page.waitForFunction(s=>document.querySelector('#status').textContent.includes(s),s);
 const password='synthetic acceptance passphrase';
 assert.equal(await id('export').isDisabled(),true);
 await id('password').fill(password);await id('generate').click();await waitStatus('Chiavi generate');
 await page.waitForFunction(()=>!document.querySelector('#approve').disabled);
 const deadline=Date.now()+15000;while(downloads.length<2&&Date.now()<deadline)await new Promise(r=>setTimeout(r,50));
 const files={};for(const d of downloads)files[d.suggestedFilename()]=await readFile(await d.path());
 assert.ok(files['admin-key.enc.json']);assert.ok(files['public-key.json']);
 const token=await page.evaluate(()=>accessNewToken());
 await id('token').fill(token);await id('expiry').fill(new Date(Date.now()+86400000*2).toISOString().slice(0,10));
 await id('features').locator('input[value=unlock]').check();await id('approve').click();await waitStatus('Autorizzazione aggiornata');
 assert.equal(await id('token').inputValue(),'');
 async function exportRegistry(){const pending=page.waitForEvent('download');await id('export').click();const d=await pending;await waitStatus('Registro firmato esportato');return await readFile(await d.path())}
 const signed=await exportRegistry();
 const jwk=JSON.parse(files['public-key.json']);
 async function verified(bytes){return page.evaluate(async({envelope,token,jwk})=>accessValidate(envelope,token,await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['verify'])),{envelope:bytes.toString(),token,jwk})}
 assert.equal((await verified(signed)).authorized,true);
 await id('users').getByRole('button',{name:'Revoca',exact:true}).click();
 const revoked=await exportRegistry();assert.equal((await verified(revoked)).authorized,false);
 await id('close').click();await waitStatus('Sessione chiusa');assert.equal(await id('export').isDisabled(),true);
 for(const [idName,name] of [['vault','admin-key.enc.json'],['public','public-key.json']])await id(idName).setInputFiles({name,mimeType:'application/json',buffer:files[name]});
 await id('password').fill('incorrect synthetic passphrase');await id('open').click();await waitStatus('Operazione non riuscita');assert.equal(await id('export').isDisabled(),true);
 await id('password').fill(password);await id('open').click();await waitStatus('Chiavi aperte');
 await id('registry').setInputFiles({name:'autorizzazioni.json',mimeType:'application/json',buffer:revoked});await id('import').click();await waitStatus('Registro importato');
 assert.match(await id('users').textContent(),/Revocato/);
 assert.equal(await id('password').inputValue(),'');
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
 console.log('PASS offline administrator console, generated keys, approvals, revocation, import and export');
}finally{await browser.close()}
