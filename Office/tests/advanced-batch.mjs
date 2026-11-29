import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../src/advanced-batch.js',import.meta.url),'utf8');
const create=vm.runInNewContext(source+'\ncreateAdvancedBatch');
const statuses=b=>Array.from(b.snapshot(),j=>j.status);
let attempts=0,active=0,peak=0;
const b=create([1,2,3],async n=>{active++;peak=Math.max(peak,active);try{if(n===2&&attempts++===0)throw Error('private')}finally{active--}});
await b.run();assert.deepEqual(statuses(b),['success','failed','success']);
assert.equal(peak,1);assert.equal(b.retryFailed(),true);await b.run();assert.deepEqual(statuses(b),['success','success','success']);
let p;p=create([1,2],async n=>{if(n===1)p.pause()});await p.run();assert.deepEqual(statuses(p),['success','pending']);await p.run();assert.deepEqual(statuses(p),['success','success']);
let c;c=create([1,2],async (_,ctx)=>{c.cancel();assert.equal(ctx.isCancelled(),true)});await c.run();assert.deepEqual(statuses(c),['cancelled','cancelled']);assert.equal(c.retryFailed(),false);
console.log('Advanced batch scheduler tests passed');

 // Integration safety: no overlapping runs, no retry while active, no private snapshot data.
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 let calls=0;
 const concurrent=create([{secret:'private-document'}],async()=>{calls++;await gate});
 const first=concurrent.run();
 await concurrent.run();
 assert.equal(calls,1);
 assert.equal(concurrent.retryFailed(),false);
 assert.equal(JSON.stringify(concurrent.snapshot()).includes('private-document'),false);
 release();await first;
 assert.deepEqual(statuses(concurrent),['success']);
 const observer=create([1],async()=>{}, {onChange(){throw Error('observer failure')}});
 await observer.run();assert.deepEqual(statuses(observer),['success']);
 const cancelled=create([1,2],async()=>{throw Error('must not run')});
 cancelled.cancel();await cancelled.run();
 assert.deepEqual(statuses(cancelled),['cancelled','cancelled']);
 console.log('Advanced batch integration safety tests passed');

 // Preview integration: cancellation after a yielded row must not inspect another file.
 const inspected=[];
 let preview;
 preview=create(['first','second'],async file=>{
  inspected.push(file);
  await Promise.resolve();
  preview.cancel();
 });
 await preview.run();
 assert.deepEqual(inspected,['first']);
 assert.deepEqual(statuses(preview),['cancelled','cancelled']);
 const build=await readFile(new URL('../build.mjs',import.meta.url),'utf8');
 const batch=await readFile(new URL('../src/batch.js',import.meta.url),'utf8');
 assert.ok(build.includes("'src/advanced-batch.js','src/batch.js'"));
 assert.ok(batch.includes('createAdvancedBatch(batchFiles,async file=>'));
 assert.ok(batch.includes('if(batchCancelled)scheduler.cancel()'));
 assert.ok(batch.includes('await batchRunWithPause(scheduler);'));
 console.log('Batch preview integration checks passed');

 // Copy pipeline contract: failed documents do not prevent subsequent copies;
 // cancellation discards staged output and prevents subsequent processing.
 const staged=[],visited=[];
 let copies;
 copies=create([1,2,3],async n=>{visited.push(n);if(n===2)throw Error('verification failed');staged.push(n)});
 await copies.run();
 assert.deepEqual(staged,[1,3]);
 assert.deepEqual(statuses(copies),['success','failed','success']);
 let stop;const discarded=[];
 stop=create([1,2],async(n,ctx)=>{discarded.push(n);stop.cancel();assert.equal(ctx.isCancelled(),true)});
 await stop.run();
 assert.deepEqual(discarded,[1]);
 assert.deepEqual(statuses(stop),['cancelled','cancelled']);
 console.log('Copy scheduling contract tests passed');

 // Smart Batch Interface: use the actual row-state adapter without DOM setup.
 const adapterSource=batch.match(/function batchApplyJobStates\(rows,snapshot\)\{[^\n]+\}/)?.[0];
 assert.ok(adapterSource);
 const apply=vm.runInNewContext(adapterSource+'\nbatchApplyJobStates');
 const uiRows=[{status:'Pronto',file:{name:'same.pdf'}},{status:'Pronto',file:{name:'same.pdf'}}];
 const transitions=[];
 let ui;
 ui=create([1,2],async n=>{assert.equal(uiRows[n-1].jobState,'running');if(n===1)ui.cancel()},{onChange:s=>{apply(uiRows,s);transitions.push(uiRows.map(r=>r.jobState))}});
 await ui.run();
 assert.deepEqual(uiRows.map(r=>r.jobState),['cancelled','cancelled']);
 assert.deepEqual(uiRows.map(r=>r.status),['Pronto','Pronto']);
 assert.ok(transitions.some(s=>s[0]==='running'&&s[1]==='pending'));
 apply(uiRows,[{id:0,status:'success'},{id:1,status:'failed'}]);
 assert.deepEqual(uiRows.map(r=>r.jobState),['success','failed']);
 assert.ok(batch.includes('status.dataset.batchState'));
 console.log('Smart Batch row state tests passed');

 // Smart Batch counters: exercise the actual production aggregation helper.
 const countSource=batch.match(/function batchJobCounts\(rows\)\{[^\n]+\}/)?.[0];
 assert.ok(countSource);
 const count=vm.runInNewContext(countSource+'\nbatchJobCounts');
 const model=(...states)=>states.map(jobState=>({jobState}));
 assert.equal(count([]).percent,0);
 assert.equal(count(model('pending','running')).done,0);
 const mixed=count(model('success','failed','running','pending','cancelled'));
 assert.equal(mixed.total,5);assert.equal(mixed.done,3);assert.equal(mixed.percent,60);
 for(const key of ['success','failed','running','pending','cancelled'])assert.equal(mixed[key],1);
 assert.equal(count(model('cancelled','failed','success')).percent,100);
 assert.equal(count(model('success','pending','pending')).percent,33);
 assert.ok(batch.includes('batchRenderCounters(ready)'));
 assert.ok(batch.includes('batchRenderCounters(rows)'));
 console.log('Smart Batch progress counter tests passed');

 // Exercise the production pause controller with the real scheduler.
 const pauseSource=batch.match(/function createBatchPauseController\(scheduler,onState=\(\)=>\{\}\)\{[^\n]+\}/)?.[0];
 assert.ok(pauseSource);
 const controller=vm.runInNewContext(pauseSource+'\ncreateBatchPauseController');
 for(const cancel of [false,true]){
  const visited=[],stagedCopies=[];
  let ctl,signal;
  const pausedGate=new Promise(resolve=>{signal=resolve});
  const engine=create([1,2,3],async n=>{visited.push(n);if(n===1)ctl.toggle();stagedCopies.push(n)});
  ctl=controller(engine,state=>{if(state==='paused')signal()});
  const run=ctl.run();
  await pausedGate;
  assert.deepEqual(visited,[1]);
  assert.deepEqual(statuses(engine),['success','pending','pending']);
  if(cancel)ctl.cancel();else ctl.toggle();
  await run;
  assert.deepEqual(visited,cancel?[1]:[1,2,3]);
  assert.deepEqual(stagedCopies,visited);
  assert.deepEqual(statuses(engine),cancel?['success','cancelled','cancelled']:['success','success','success']);
 }
 assert.ok(batch.includes('await batchRunWithPause(scheduler)'));
 assert.ok(batch.includes('batchPauseController?.cancel()'));
 console.log('Smart Batch pause/resume tests passed');

 // Selective retry uses production orchestration and scheduler, not filename matching.
 const retrySource=batch.match(/async function batchRetrySelected\(scheduler,rows,choose,run,isCancelled\)\{[^\n]+\}/)?.[0];
 assert.ok(retrySource);
 const retrySelected=vm.runInNewContext(retrySource+'\nbatchRetrySelected');
 const visits=[],outputs=[],attemptsById=new Map();
 const selective=create([0,1,2],async id=>{visits.push(id);const attempts=(attemptsById.get(id)||0)+1;attemptsById.set(id,attempts);if(id!==0&&attempts===1)throw Error('failed');outputs.push(id)});
 let choices=0;
 const result=await retrySelected(selective,[{name:'a'},{name:'same'},{name:'same'}],async()=>choices++===0?[2,0,999]:[],s=>s.run(),()=>false);
 assert.deepEqual(visits,[0,1,2,2]);
 assert.deepEqual(outputs,[0,2]);
 assert.deepEqual(Array.from(result,j=>j.status),['success','failed','success']);
 assert.equal(selective.retryFailed([]),false);
 assert.equal(selective.retryFailed([0,2]),false);
 let cancelRetry=false;
 const interrupted=create([0],async()=>{throw Error('failed')});
 await retrySelected(interrupted,[],async()=>{cancelRetry=true;return [0]},s=>s.run(),()=>cancelRetry);
 assert.deepEqual(statuses(interrupted),['failed']);
 console.log('Selective retry tests passed');

 // Regression: discarded staged copies must never remain successful in counters.
 const abortSource=batch.match(/function batchAbortRows\(rows\)\{[^\n]+\}/)?.[0];
 assert.ok(abortSource);
 let rendered;
 const abort=vm.runInNewContext(abortSource+'\nbatchAbortRows',{tr:s=>s,batchRender:rows=>{rendered=rows}});
 const aborted=[{status:'Copia verificata',jobState:'success'},{status:'Pronto',jobState:'pending'},{status:'Errore',jobState:'failed'},{status:'Escluso',jobState:'failed'}];
 abort(aborted);
 assert.equal(rendered,aborted);
 assert.deepEqual(aborted.map(r=>r.jobState),['cancelled','cancelled','failed','failed']);
 assert.equal(count(aborted).success,0);
 assert.equal(count(aborted).percent,100);
 assert.ok(batch.includes("r.jobState='failed';r.error=tr(direct?"));
 // Retry after a successful pause/resume must not repeat completed jobs.
 const combinedVisits=[];
 let combinedCtl,combinedSignal,combinedAttempt=0;
 const combinedGate=new Promise(resolve=>{combinedSignal=resolve});
 const combined=create([0,1,2],async id=>{combinedVisits.push(id);if(id===0)combinedCtl.toggle();if(id===1&&combinedAttempt++===0)throw Error('retry')});
 combinedCtl=controller(combined,state=>{if(state==='paused')combinedSignal()});
 const combinedRun=combinedCtl.run();
 await combinedGate;combinedCtl.toggle();await combinedRun;
 assert.equal(combined.retryFailed([1]),true);await combined.run();
 assert.deepEqual(combinedVisits,[0,1,2,1]);
 assert.deepEqual(statuses(combined),['success','success','success']);
 console.log('Combined Smart Batch regression tests passed');

 const presetSource=batch.slice(batch.indexOf("const BATCH_PRESET_KEY="),batch.indexOf("function batchPresetInit()"));
 const preset=vm.runInNewContext(presetSource+'\n({sanitize:batchPresetSanitize,read:batchPresetRead,apply:batchPresetApply})');
 const sanitized=preset.sanitize({batchAuthorMode:'replace',batchPrivacyPdf:true,batchOwner:'secret',batchAuthors:'private',batchOutputMode:'invalid',batchPreflight:'true'});
 assert.equal(JSON.stringify(sanitized),JSON.stringify({batchAuthorMode:'replace',batchPrivacyPdf:true}));
 assert.equal(preset.read({getItem:()=>'{invalid'}).length,0);
 assert.equal(preset.read({getItem:()=>{throw Error('blocked')}}).length,0);
 const restored=preset.read({getItem:()=>JSON.stringify([{name:'Privacy',settings:{batchPrivacyPdf:true,batchUser:'secret'}}])});
 assert.equal(restored.length,1);assert.equal(restored[0].settings.batchUser,undefined);
 const controls=new Map();const lookup=id=>{if(!controls.has(id))controls.set(id,{value:'old secret',checked:true});return controls.get(id)};
 preset.apply(restored[0].settings,lookup);
 assert.equal(lookup('batchPrivacyPdf').checked,true);
 assert.equal(lookup('batchProtectOn').checked,false);
 assert.equal(lookup('batchOwner').value,'');
 assert.equal(lookup('batchAuthors').value,'');
 assert.equal(lookup('batchAuthorMode').value,'keep');
 console.log('Batch preset privacy and restore tests passed');

 const totalsSource=batch.match(/function batchPrivacyTotals\(rows\)\{[^\n]+\}/)?.[0];
 assert.ok(totalsSource);
 const totals=vm.runInNewContext(totalsSource+'\nbatchPrivacyTotals');
 const snap=(pairs,partial=false)=>({partial,findings:pairs.map(([key,status])=>({key,status}))});
 const pair={jobState:'success',privacyBefore:snap([['author','present'],['title','present'],['other','absent']]),privacyAfter:snap([['author','absent'],['title','unknown'],['other','present']],true)};
 const aggregate=totals([pair,{...pair,jobState:'failed'},{...pair,jobState:'cancelled'},{jobState:'success'}]);
 assert.deepEqual(JSON.parse(JSON.stringify(aggregate)),{paired:1,unpaired:3,before:2,after:1,unknown:1,partial:1,removed:1,added:1});
 assert.equal(totals([{...pair,privacyAfter:snap([],true)}]).removed,0);
 assert.equal(totals([]).paired,0);
 assert.ok(batch.includes('await batchPrivacySnapshot(result,null,ext)'));
 console.log('Aggregate privacy comparison tests passed');

 // Exercise the real summary report, including privacy totals and data minimization.
 const auditSource=await readFile(new URL('../src/audit.js',import.meta.url),'utf8');
 const summarySource=auditSource.slice(auditSource.indexOf('function batchSummaryReport('),auditSource.indexOf('function batchSummaryControls('));
 const summaryReport=vm.runInNewContext(totalsSource+'\n'+summarySource+'\nbatchSummaryReport',{tr:x=>x});
 const secretRow={...pair,status:'Copia verificata',file:{name:'PRIVATE_FILE.docx'},name:'PRIVATE_COPY.docx',error:'PRIVATE_ERROR',fingerprint:'PRIVATE_HASH',auditChanges:[{before:'PRIVATE_AUTHOR',after:'PRIVATE_PASSWORD'}]};
 const failedRow={...secretRow,jobState:'failed',status:'Errore'};
 const summaryFinal=summaryReport([secretRow,failedRow],'completed',true);
 const summaryJSON=JSON.stringify(summaryFinal);
 assert.ok(!summaryJSON.includes('PRIVATE_'));
 const reportRow=(report,label)=>report.rows.find(row=>row[1]===label);
 assert.equal(reportRow(summaryFinal,'Copie verificate')[3],'1');
 assert.equal(reportRow(summaryFinal,'Errori')[3],'1');
 assert.equal(reportRow(summaryFinal,'Documenti confrontati')[3],'1');
 assert.equal(reportRow(summaryFinal,'Non confrontati')[3],'1');
 assert.deepEqual(Array.from(reportRow(summaryFinal,'Rilevazioni').slice(2,4)),['2','1']);
 assert.equal(reportRow(summaryFinal,'Non verificabili')[3],'1');
 const summaryPreview=summaryReport([{...secretRow,status:'Pronto'}],'preview',true);
 assert.equal(reportRow(summaryPreview,'Pronti')[3],'1');
 assert.equal(reportRow(summaryPreview,'Copie verificate'),undefined);
 assert.equal(reportRow(summaryPreview,'Rimosse'),undefined);
 const summaryFailed=summaryReport([secretRow],'failed',true);
 assert.equal(reportRow(summaryFailed,'Copie verificate')[3],'0');
 assert.equal(reportRow(summaryFailed,'Documenti confrontati')[3],'0');
 assert.equal(reportRow(summaryFailed,'Rimosse'),undefined);
 assert.equal(reportRow(summaryReport([secretRow],'completed',false),'Rilevazioni'),undefined);
 console.log('Batch summary report privacy and phase tests passed');

 // Regression: the bundled classic script can call clearBatchAudit before audit.js
 // initializes its state (refreshModels -> batchInvalidate -> clearBatchAudit).
 const earlyAuditElements=new Map();
 const earlyAuditLookup=id=>{if(!earlyAuditElements.has(id))earlyAuditElements.set(id,{});return earlyAuditElements.get(id)};
 const earlyAuditContext=vm.createContext({tr:x=>x,$:earlyAuditLookup,busy:false,state:null,lastResult:null});
 vm.runInContext('clearBatchAudit();\n'+auditSource,earlyAuditContext);
 assert.equal(earlyAuditElements.get('batchReport').hidden,true);
 assert.equal(vm.runInContext('batchSummaryAudit',earlyAuditContext),null);
 assert.equal(vm.runInContext('batchAudit',earlyAuditContext),null);
 vm.runInContext('batchSummaryAudit={rows:[]};batchAudit={rows:[]};clearBatchAudit();',earlyAuditContext);
 assert.equal(vm.runInContext('batchSummaryAudit',earlyAuditContext),null);
 assert.equal(vm.runInContext('batchAudit',earlyAuditContext),null);
 console.log('Batch report early initialization regression passed');

 // Deterministic DOM allocation benchmark using production renderer.
 const renderSource=batch.slice(batch.indexOf('const batchRowCache=new WeakMap();'),batch.indexOf('function batchRender(rows)')+batch.slice(batch.indexOf('function batchRender(rows)')).indexOf('\n'));
 assert.ok(renderSource.includes('function batchRender(rows)'));
 let allocations=0;
 function fakeNode(){return {children:[],dataset:{},append(...nodes){this.children.push(...nodes)},insertBefore(node,before){const old=this.children.indexOf(node);if(old>=0)this.children.splice(old,1);const pos=this.children.indexOf(before);this.children.splice(pos<0?this.children.length:pos,0,node);node.remove=()=>{const i=this.children.indexOf(node);if(i>=0)this.children.splice(i,1)}},get lastElementChild(){return this.children.at(-1)}}}
 const renderBox=fakeNode();
 const renderer=vm.runInNewContext(renderSource+'\nbatchRender',{tr:x=>x,$:()=>renderBox,document:{createElement(){allocations++;return fakeNode()}}});
 const benchmarkRows=Array.from({length:100},(_,i)=>({file:{name:'file'+i},jobState:'pending',status:'Pronto'}));
 renderer(benchmarkRows);const firstAllocations=allocations;assert.equal(firstAllocations,300);
 const retained=renderBox.children[50];
 for(const row of benchmarkRows){row.jobState='running';renderer(benchmarkRows);row.jobState='success';renderer(benchmarkRows)}
 assert.equal(allocations,900);
 renderer(benchmarkRows);assert.equal(allocations,900);
 const lastNode=renderBox.children[99];renderer(benchmarkRows.slice(1));assert.equal(renderBox.children.length,99);assert.equal(renderBox.children[98],lastNode);
 renderer([]);assert.equal(renderBox.children.length,0);
 console.log('DOM allocation benchmark: '+allocations+' nodes vs '+(201*300)+' full-render baseline');
