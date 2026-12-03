import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const rootDir=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({locale:'it-IT',offline:true});
 const errors=[],network=[],downloads=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
 page.on('download',d=>downloads.push(d.suggestedFilename()));
 await page.goto(pathToFileURL(resolve(rootDir,'Office','MetaMago-Office.html')).href);
 for(const ext of ['docx','xlsx','pptx']){
  const bytes=Array.from(await readFile(resolve(rootDir,'Test','Prova.'+ext)));
  const result=await page.evaluate(async({bytes,ext})=>{
   const original=new Uint8Array(bytes),before=await detectDocumentProtection(original,ext);
   const meta=await inspect(original,ext),ns=PROTECTION_XML[formats[ext]];
   const main=target(one(elems(meta.rel.documentElement).filter(e=>e.getAttribute('Type')===officeRel+'officeDocument'),'main'));
   const mainDoc=await xmlpart(meta.z,main),rs=await protectionRelationships(meta.z,main);
   const seed=(doc,name)=>{for(const n of protectionChildren(doc.documentElement,ns,name))n.remove();const n=doc.createElementNS(ns,name);n.setAttribute('synthetic','PRIVATE_TEST_VALUE');doc.documentElement.append(n)};
   if(ext==='docx'){
    const setting=rs.find(r=>r.getAttribute('Type')===officeRel+'settings');
    if(!setting)throw Error('Expected fixture settings relationship');
    const path=protectionRelatedPath(main,setting),doc=await xmlpart(meta.z,path);
    seed(doc,'documentProtection');seed(doc,'writeProtection');meta.z.file(path,serialize(doc));
   }else if(ext==='xlsx'){
    seed(mainDoc,'workbookProtection');seed(mainDoc,'fileSharing');
    const sheet=protectionChildren(protectionChildren(mainDoc.documentElement,ns,'sheets')[0],ns,'sheet')[0];
    const r=rs.find(x=>x.getAttribute('Id')===sheet.getAttributeNS(officeRel.slice(0,-1),'id'));
    const path=protectionRelatedPath(main,r),doc=await xmlpart(meta.z,path);
    seed(doc,'sheetProtection');meta.z.file(path,serialize(doc));meta.z.file(main,serialize(mainDoc));
   }else{seed(mainDoc,'modifyVerifier');meta.z.file(main,serialize(mainDoc))}
   const seeded=await meta.z.generateAsync({type:'uint8array'}),snapshot=seeded.slice();
   const after=await detectDocumentProtection(seeded,ext);
   if(seeded.some((x,i)=>x!==snapshot[i])||original.some((x,i)=>x!==bytes[i]))throw Error('Input changed');
   meta.z.file('_xmlsignatures/origin.sigs','synthetic signature indicator');
   const signed=await detectDocumentProtection(await meta.z.generateAsync({type:'uint8array'}),ext);
   return {before,after,signed};
  },{bytes,ext});
  const get=(r,k)=>r.findings.find(f=>f.key===k)?.status;
  assert.equal(get(result.before,'encrypted'),'absent');
  assert.equal(get(result.after,'encrypted'),'absent');
  for(const key of ext==='docx'?['editRestriction','writeRestriction']:ext==='xlsx'?['worksheetProtection','workbookProtection','writeRestriction']:['editRestriction'])assert.equal(get(result.after,key),'present',ext+' '+key);
  assert.equal(get(result.signed,'signature'),'present');assert.equal(result.signed.partial,true);
  assert.ok(!JSON.stringify(result).includes('PRIVATE_TEST_VALUE'));
 }
 const pdf=await page.evaluate(async()=>{
  const doc=await PDFLib.PDFDocument.create({updateMetadata:false});doc.addPage();
  const bytes=await doc.save(),snapshot=bytes.slice(),plain=await detectDocumentProtection(bytes,'pdf');
  const owner='Synthetic-owner-2026!',user='Synthetic-reader-2026!';
  const restricted=await protectPdf(bytes,{owner,user:'',print:'low',modify:'none',extract:false});
  const locked=await protectPdf(bytes,{owner,user,print:'none',modify:'none',extract:false});
  const result={plain,restricted:await detectDocumentProtection(restricted,'pdf'),locked:await detectDocumentProtection(locked,'pdf'),invalid:await detectDocumentProtection(new Uint8Array([1,2,3]),'pdf'),compound:await detectDocumentProtection(new Uint8Array([208,207,17,224,161,177,26,225]),'xlsx'),unsupported:await detectDocumentProtection(bytes,'doc')};
  if(bytes.some((x,i)=>x!==snapshot[i]))throw Error('PDF input changed');return result;
 });
 const get=(r,k)=>r.findings.find(f=>f.key===k)?.status;
 assert.equal(get(pdf.plain,'encrypted'),'absent');
 assert.equal(get(pdf.restricted,'encrypted'),'present');
 for(const k of ['printRestriction','copyRestriction','editRestriction'])assert.equal(get(pdf.restricted,k),'present');
 assert.equal(get(pdf.locked,'encrypted'),'present');assert.equal(pdf.locked.partial,true);assert.equal(get(pdf.locked,'editRestriction'),'unknown');
 assert.equal(pdf.compound.reason,'compound-container');assert.equal(get(pdf.compound,'encrypted'),'unknown');
 assert.equal(pdf.invalid.partial,true);assert.equal(pdf.unsupported.reason,'unsupported-format');
 await page.evaluate(()=>goView('inspect'));
 const input=page.locator('#protectionFile'),status=page.locator('#protectionStatus');
 for(const ext of ['docx','xlsx','pptx']){
  await input.setInputFiles(resolve(rootDir,'Test','Prova.'+ext));
  await page.waitForFunction(()=>!document.querySelector('#protectionChoose').disabled&& !document.querySelector('#protectionResult').hidden);
  assert.match(await page.locator('#protectionName').textContent(),new RegExp('Prova'));
  assert.ok(await page.locator('#protectionFindings [data-finding="encrypted"]').count());
  assert.equal(await page.evaluate(()=>document.activeElement.id),'protectionName');
 }
 await input.setInputFiles({name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from([1,2,3])});
 await page.waitForFunction(()=>!document.querySelector('#protectionChoose').disabled&&!document.querySelector('#protectionResult').hidden);
 assert.match(await status.textContent(),/non conclusiva/i);
 assert.equal(await page.locator('#protectionFindings [data-status="present"]').count(),0);
 await page.locator('#protectionClear').click();
 assert.equal(await page.locator('#protectionResult').isVisible(),false);
 assert.equal(await page.locator('#protectionName').textContent(),'');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'protectionChoose');
 assert.equal(await status.getAttribute('role'),'status');
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.locator('#protectionChoose').isVisible(),true);
 assert.equal(await page.locator('#protectionChoose').isEnabled(),true);
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);assert.deepEqual(downloads,[]);
 console.log('PASS read-only protection indicators, input preservation, unsupported cases and offline execution');
}finally{await browser.close()}
