// Read-only protection indicators. No credentials, metadata values or source bytes in results.
// Findings describe supported declarations, not proof of enforced access control.
const PROTECTION_KEYS={
 Word:['encrypted','signature','irm','final','editRestriction','writeRestriction'],
 Excel:['encrypted','signature','irm','final','worksheetProtection','workbookProtection','writeRestriction'],
 PowerPoint:['encrypted','signature','irm','final','editRestriction'],
 PDF:['encrypted','signature','printRestriction','copyRestriction','editRestriction']
};
const PROTECTION_XML={
 Word:'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
 Excel:'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
 PowerPoint:'http://schemas.openxmlformats.org/presentationml/2006/main'
};
function protectionResult(format,reason=''){
 return {format,partial:!!reason,reason,findings:(PROTECTION_KEYS[format]||[]).map(key=>({key,status:'unknown'}))};
}
function protectionSet(result,key,status){const f=result.findings.find(x=>x.key===key);if(f)f.status=status}
function protectionFinish(result){result.partial=result.partial||result.findings.some(f=>f.status==='unknown');return result}
function protectionDeclaration(nodes){return nodes.length>1?'unknown':nodes.length?'present':'absent'}
function protectionChildren(node,ns,name){return elems(node).filter(e=>e.namespaceURI===ns&&e.localName===name)}
function protectionRelPath(main){const i=main.lastIndexOf('/');return main.slice(0,i+1)+'_rels/'+main.slice(i+1)+'.rels'}
async function protectionRelationships(z,main){
 const path=protectionRelPath(main);if(!z.file(path))return [];
 const rr=root(await xmlpart(z,path),NS.rel,'Relationships'),rs=elems(rr),ids=new Set();
 for(const r of rs){const id=r.getAttribute('Id');if(r.namespaceURI!==NS.rel||r.localName!=='Relationship'||!id||ids.has(id))throw Error('Invalid relationships');ids.add(id)}
 return rs;
}
function protectionRelatedPath(main,r){
 const raw=r.getAttribute('Target')||'',p=target(r);
 return raw.startsWith('/')?p:main.slice(0,main.lastIndexOf('/')+1)+p;
}
async function detectOfficeProtection(bytes,ext){
 const format=formats[ext],out=protectionResult(format);
 if(bytes.byteLength>MAX||!bytes.byteLength)return protectionResult(format,'size-limit');
 // A compound-file header alone does not establish that the package is encrypted.
 if([208,207,17,224,161,177,26,225].every((v,i)=>bytes[i]===v))return protectionResult(format,'compound-container');
 try{
  const directory=preflightZip(bytes),z=await JSZip.loadAsync(bytes);checkZip(z);
  if(Object.keys(z.files).length!==directory.size||Object.keys(z.files).some(n=>!directory.has(n)))throw Error('Invalid directory');
  const rel=root(await xmlpart(z,'_rels/.rels'),NS.rel,'Relationships'),ct=root(await xmlpart(z,'[Content_Types].xml'),NS.ct,'Types');
  const declarations=[...elems(rel).map(e=>e.getAttribute('Type')||''),...elems(ct).map(e=>e.getAttribute('ContentType')||'')];
  const signature=Object.keys(z.files).some(p=>/^_xmlsignatures\//i.test(p))||declarations.some(v=>/digital-signature/i.test(v));
  const irm=declarations.some(v=>/rightsmanagement/i.test(v));
  const encrypted=declarations.some(v=>/encryptedpackage/i.test(v));
  if(signature||irm||encrypted){if(signature)protectionSet(out,'signature','present');if(irm)protectionSet(out,'irm','present');if(encrypted)protectionSet(out,'encrypted','present');out.reason='unsupported-protection';return protectionFinish(out)}
  const meta=await inspect(bytes,ext),main=target(one(elems(meta.rel.documentElement).filter(e=>e.getAttribute('Type')===officeRel+'officeDocument'),'main'));
  for(const key of ['encrypted','signature','irm'])protectionSet(out,key,'absent');
  protectionSet(out,'final',meta.final?'present':'absent');
  const ns=PROTECTION_XML[format],mainRoot=root(await xmlpart(meta.z,main),ns,{Word:'document',Excel:'workbook',PowerPoint:'presentation'}[format]);
  const rs=await protectionRelationships(meta.z,main);
  if(format==='Word'){
   const settings=rs.filter(r=>r.getAttribute('Type')===officeRel+'settings');
   if(settings.length>1)throw Error('Ambiguous settings');
   const s=settings.length?root(await xmlpart(meta.z,protectionRelatedPath(main,settings[0])),ns,'settings'):null;
   for(const [key,name] of [['editRestriction','documentProtection'],['writeRestriction','writeProtection']])protectionSet(out,key,s?protectionDeclaration(protectionChildren(s,ns,name)):'absent');
  }else if(format==='Excel'){
   protectionSet(out,'workbookProtection',protectionDeclaration(protectionChildren(mainRoot,ns,'workbookProtection')));
   protectionSet(out,'writeRestriction',protectionDeclaration(protectionChildren(mainRoot,ns,'fileSharing')));
   const sheets=one(protectionChildren(mainRoot,ns,'sheets'),'sheets');if(!sheets)throw Error('Missing sheets');
   let found=false,unknown=false;const all=protectionChildren(sheets,ns,'sheet');if(!all.length)throw Error('Empty sheets');
   // Bound scan independently of the package size. Non-worksheet sheets are not assessed.
   if(all.length>300)unknown=true;
   for(const sheet of all.slice(0,300)){
    const id=sheet.getAttributeNS(officeRel.slice(0,-1),'id'),r=rs.find(x=>x.getAttribute('Id')===id);
    if(!id||!r||r.getAttribute('Type')!==officeRel+'worksheet'){unknown=true;continue}
    try{const sr=root(await xmlpart(meta.z,protectionRelatedPath(main,r)),ns,'worksheet'),status=protectionDeclaration(protectionChildren(sr,ns,'sheetProtection'));if(status==='present')found=true;else if(status==='unknown')unknown=true}catch{unknown=true}
   }
   protectionSet(out,'worksheetProtection',found?'present':unknown?'unknown':'absent');if(unknown)out.partial=true;
  }else protectionSet(out,'editRestriction',protectionDeclaration(protectionChildren(mainRoot,ns,'modifyVerifier')));
 }catch{out.partial=true;out.reason='unsupported-or-invalid'}
 return protectionFinish(out);
}
async function detectPdfProtection(bytes){
 const out=protectionResult('PDF');
 if(!bytes.byteLength||bytes.byteLength>PDF_MAX)return protectionResult('PDF','size-limit');
 try{
  const p=await inspectPdfReadOnly(bytes);
  if(typeof p.encrypted==='boolean')protectionSet(out,'encrypted',p.encrypted?'present':'absent');
  if(p.locked){out.reason='password-required';return protectionFinish(out)}
  const complete=!p.partial&&p.check===0&&!p.strictParseFailed;
  if(p.counts?.signature>0)protectionSet(out,'signature','present');else if(complete&&p.counts?.signature===0)protectionSet(out,'signature','absent');
  for(const [key,flags] of [['printRestriction',['printlow','printhigh']],['copyRestriction',['extract']],['editRestriction',['modifyassembly','modifyforms','modifyannotations','modifyother']]]){
   const values=flags.map(k=>p.capabilities?.[k]);
   protectionSet(out,key,values.includes(false)&&p.encrypted?'present':complete&&(p.encrypted===false||values.every(v=>v===true))?'absent':'unknown');
  }
  if(!complete)out.partial=true;
 }catch{out.partial=true;out.reason='unsupported-or-invalid'}
 return protectionFinish(out);
}
async function detectDocumentProtection(bytes,ext){
 if(!(bytes instanceof Uint8Array)||typeof ext!=='string')return protectionResult('Unknown','invalid-input');
 ext=ext.toLowerCase();if(ext==='pdf')return detectPdfProtection(bytes);
 if(!Object.hasOwn(formats,ext))return protectionResult('Unknown','unsupported-format');
 return detectOfficeProtection(bytes,ext);
}
