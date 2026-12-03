// Enterprise-only controller. Community must never instantiate storage or fetch.
const ACTIVATION_STORAGE_KEY='metamago.enterprise.installation.v1';
function createEmployeeActivation({enterprise=false,storage,loadRegistry,publicKey,recipient='',clock=()=>Date.now()}={}){
 let token='',decision=accessDenied('not-checked'),generation=0;
 function initialize(){
  if(!enterprise)return false;
  try{let value=storage.getItem(ACTIVATION_STORAGE_KEY);
   if(value===null){value=accessNewToken();storage.setItem(ACTIVATION_STORAGE_KEY,value);if(storage.getItem(ACTIVATION_STORAGE_KEY)!==value)throw Error();}
   if(accessDecode(value,32).length!==32)throw Error();
   token=value;return true;
  }catch{token='';decision=accessDenied('storage');return false}
 }
 async function refresh(){
  if(!enterprise)return accessDenied('community');
  const current=++generation;decision=accessDenied('checking');
  if(!token&&!initialize())return decision;
  let next;
  try{next=await accessValidate(await loadRegistry(),token,publicKey,clock())}catch{next=accessDenied('unavailable')}
  if(current===generation)decision=next;
  return decision;
 }
 function requestLink(){
  if(!enterprise||!token||typeof recipient!=='string'||!/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(recipient))return '';
  return 'mailto:'+recipient+'?subject='+encodeURIComponent('MetaMago - richiesta attivazione')+'&body='+encodeURIComponent('Richiedo l’attivazione di MetaMago Enterprise.\nToken installazione: '+token);
 }
 return Object.freeze({initialize,refresh,requestLink,token:()=>enterprise?token:'',status:()=>decision,allows:feature=>enterprise&&accessAllows(decision,feature,clock())});
}
