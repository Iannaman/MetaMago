// Mounted only by the Enterprise distribution, with trusted build configuration.
function mountEmployeeActivation(container,controller){
 const make=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
 const heading=make('h2','Attivazione MetaMago Enterprise'),description=make('p','Richiedi l’autorizzazione per questa installazione. Il codice non identifica il dispositivo fisico.');
 const token=make('output',''),request=make('a','Richiedi autorizzazione via email'),refresh=make('button','Verifica autorizzazione'),status=make('p',''),list=make('ul','');
 refresh.type='button';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 container.replaceChildren(heading,description,token,request,refresh,status,list);
 const labels={metadata:'Metadati Office',pdf:'Metadati PDF',privacy:'Privacy Inspector',batch:'Advanced Batch',protection:'Gestione protezioni',unlock:'Sblocco documenti',reports:'Report avanzati'};
 function render(){
  token.textContent=controller.token()||'Codice non disponibile';
  const link=controller.requestLink();if(link)request.href=link;else request.removeAttribute('href');
  const d=controller.status();status.textContent=d.authorized&&Date.now()<d.validUntil?'Autorizzazione verificata':'Autorizzazione non disponibile: '+d.reason;
  list.replaceChildren(...ACCESS_FEATURES.map(f=>make('li',labels[f]+': '+(controller.allows(f)?'Autorizzato':'Non autorizzato'))));
 }
 async function check(){refresh.disabled=true;const pending=controller.refresh();render();try{await pending}finally{refresh.disabled=false;render()}}
 controller.initialize();render();refresh.addEventListener('click',check);return check();
}
