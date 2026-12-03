// Independent read-only panel: no retained document bytes, passwords or export.
const protectionLabels={encrypted:'Cifratura',signature:'Indicatori di firma digitale',irm:'Indicatori di protezione aziendale',final:'Contrassegnato come finale',editRestriction:'Restrizioni di modifica',writeRestriction:'Restrizioni di scrittura',worksheetProtection:'Protezione fogli',workbookProtection:'Protezione struttura',printRestriction:'Restrizioni di stampa',copyRestriction:'Restrizioni di copia'};
const protectionStates={present:'Presente',absent:'Non rilevata',unknown:'Non conclusivo'};
function clearProtectionManager(){ $('protectionFile').value='';$('protectionName').textContent='';$('protectionSummary').textContent='';$('protectionFindings').replaceChildren();$('protectionResult').hidden=true;$('protectionStatus').textContent=''; }
function renderProtectionManager(file,result){
 $('protectionName').textContent=file.name+' · '+result.format;
 for(const f of result.findings){const card=document.createElement('article'),h=document.createElement('h3'),p=document.createElement('p');card.className='finding';card.dataset.status=f.status;card.dataset.finding=f.key;h.textContent=tr(protectionLabels[f.key]||f.key);p.className='finding-state';p.textContent=tr(protectionStates[f.status]);card.append(h,p);$('protectionFindings').append(card)}
 const counts={present:0,absent:0,unknown:0};for(const f of result.findings)counts[f.status]++;
 $('protectionSummary').textContent=tr('Presenti')+': '+counts.present+' · '+tr('Non rilevate')+': '+counts.absent+' · '+tr('Non conclusive')+': '+counts.unknown;
 const advice=result.reason==='unsupported-format'?'Formato non supportato.':result.reason==='size-limit'?'File vuoto o superiore al limite consentito.':result.reason==='password-required'?'Password di apertura richiesta. Usa l’Inspector PDF per un controllo autorizzato.':result.reason==='compound-container'?'Contenitore Office non analizzabile: possibile cifratura o formato precedente.':result.partial?'Analisi non conclusiva: verifica nel programma originale.':'Controlli mirati completati. Verifica le protezioni nel programma originale.';
 $('protectionStatus').textContent=tr(advice)+' '+tr('Nessun documento modificato.');
 $('protectionResult').hidden=false;$('protectionName').focus();
}
async function runProtectionManager(file){
 if(busy||!file)return;clearProtectionManager();setBusy(true);$('protectionProgress').hidden=false;$('protectionStatus').textContent=tr('Analisi in corso…');
 try{const ext=file.name.split('.').pop().toLowerCase(),limit=ext==='pdf'?PDF_MAX:MAX;
 const result=!file.size||file.size>limit?protectionResult(formats[ext]||(ext==='pdf'?'PDF':'Unknown'),'size-limit'):await detectDocumentProtection(new Uint8Array(await file.arrayBuffer()),ext);
 renderProtectionManager(file,result);
 }catch{ $('protectionStatus').textContent=tr('Analisi non disponibile. Nessun documento modificato.'); }
 finally{$('protectionProgress').hidden=true;setBusy(false);$('protectionFile').value=''}
}
$('protectionChoose').onclick=()=>{if(!busy)$('protectionFile').click()};
$('protectionFile').onchange=e=>runProtectionManager(e.target.files[0]);
$('protectionClear').onclick=()=>{if(!busy){clearProtectionManager();$('protectionChoose').focus()}};
for(const event of ['dragenter','dragover'])$('protectionDrop').addEventListener(event,e=>{e.preventDefault();if(!busy)$('protectionDrop').classList.add('over')});
$('protectionDrop').ondragleave=()=>$('protectionDrop').classList.remove('over');
$('protectionDrop').ondrop=e=>{e.preventDefault();$('protectionDrop').classList.remove('over');if(busy)return;if(e.dataTransfer.files.length===1)runProtectionManager(e.dataTransfer.files[0]);else if(e.dataTransfer.files.length){clearProtectionManager();$('protectionStatus').textContent=tr('Seleziona un solo documento da analizzare.')}};
