async function loadEnterpriseRegistry({base=location.href,fetcher=fetch,timeout=10000}={}){
 const page=new URL(base);
 if(page.protocol!=='https:'||page.username||page.password)throw Error('HTTPS required');
 const url=new URL('./autorizzazioni.json',page);
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),timeout);
 let reader;
 try{
  const response=await fetcher(url.href,{method:'GET',mode:'same-origin',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal});
  if(!response.ok||response.redirected||response.url!==url.href||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))throw Error('Invalid registry response');
  const limit=1500000,length=response.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit))throw Error('Registry too large');
  if(!response.body)throw Error('Missing registry body');
  reader=response.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});let size=0,result='';
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw Error('Registry too large');result+=decoder.decode(value,{stream:true})}
  return result+decoder.decode();
 }finally{clearTimeout(timer);abort.abort();if(reader)try{await reader.cancel()}catch{}}
}
async function startEnterpriseActivation(){
 const container=document.getElementById('enterpriseActivation');
 try{
  if(location.protocol!=='https:')throw Error('HTTPS required');
  const publicKey=await crypto.subtle.importKey('jwk',ENTERPRISE_CONFIG.publicKey,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const controller=createEmployeeActivation({enterprise:true,storage:localStorage,publicKey,recipient:ENTERPRISE_CONFIG.recipient,loadRegistry:()=>loadEnterpriseRegistry()});
  await mountEmployeeActivation(container,controller);
 }catch{container.textContent='Attivazione non disponibile. Verifica HTTPS e configurazione con l’amministratore.'}
}
