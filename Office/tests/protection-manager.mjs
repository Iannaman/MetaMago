import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({locale:'it-IT',offline:true,viewport:{width:390,height:844}});
 const errors=[],requests=[],downloads=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});page.on('download',d=>downloads.push(d.suggestedFilename()));
 await page.goto(pathToFileURL(resolve(root,'Office','MetaMago-Office.html')).href);
 await page.evaluate(()=>goView('inspect',{focus:false}));
 const id=x=>page.locator('#'+x);
 assert.equal(await id('protectionChoose').isVisible(),true);
 for(const ext of ['xlsx','docx','pptx']){
  const buffer=await readFile(resolve(root,'Test','Prova.'+ext));
  await id('protectionFile').setInputFiles({name:'Synthetic.'+ext,mimeType:'application/octet-stream',buffer});
  await id('protectionResult').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#protectionProgress').hidden);
  assert.match(await id('protectionName').textContent(),new RegExp('Synthetic\\.'+ext));
  assert.ok(await id('protectionFindings').locator('[data-finding="encrypted"]').count());
  assert.match(await id('protectionSummary').textContent(),/Presenti/);
  assert.equal(await id('protectionName').evaluate(e=>e===document.activeElement),true);
  await id('protectionClear').click();
  assert.equal(await id('protectionResult').isVisible(),false);
  assert.equal(await id('protectionFindings').count(),1);
  assert.equal(await id('protectionFindings').locator('article').count(),0);
  assert.equal(await id('protectionChoose').evaluate(e=>e===document.activeElement),true);
 }
 const pdf=await page.evaluate(async()=>{const doc=await PDFLib.PDFDocument.create();doc.addPage();return Array.from(await doc.save())});
 await id('protectionFile').setInputFiles({name:'Synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from(pdf)});
 await id('protectionResult').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.querySelector('#protectionProgress').hidden);
 assert.equal(await id('protectionFindings').locator('[data-finding="encrypted"]').getAttribute('data-status'),'absent');
 await id('protectionFile').setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('test')});
 await page.waitForFunction(()=>document.querySelector('#protectionName').textContent.includes('invalid.txt')&&document.querySelector('#protectionProgress').hidden);
 assert.match(await id('protectionStatus').textContent(),/Formato non supportato/);
 assert.equal(await id('protectionFindings').locator('article').count(),0);
 await id('protectionClear').click();
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);assert.deepEqual(downloads,[]);
 console.log('PASS Smart Protection Manager selection, focus, clearing, four formats and unsupported input');
}finally{await browser.close()}
