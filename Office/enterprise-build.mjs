import {readFile,writeFile,mkdir,rm,readdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPublicKey,createHash} from 'node:crypto';
import {Script} from 'node:vm';
const here=dirname(fileURLToPath(import.meta.url));
export function validateEnterpriseConfig(c){
 if(!c||Object.keys(c).sort().join(',')!=='publicKey,recipient')throw Error('Expected publicKey and recipient only');
 if(typeof c.recipient!=='string'||c.recipient.length>254||!/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(c.recipient))throw Error('Invalid administrator email');
 const k=c.publicKey;
 if(!k||Object.keys(k).some(x=>!['kty','crv','x','y','ext','key_ops'].includes(x))||k.kty!=='EC'||k.crv!=='P-256'||(k.ext!==undefined&&k.ext!==true)||(k.key_ops!==undefined&&(!Array.isArray(k.key_ops)||k.key_ops.length!==1||k.key_ops[0]!=='verify')))throw Error('Expected public P-256 verification key');
 for(const x of ['x','y'])if(typeof k[x]!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(k[x])||Buffer.from(k[x],'base64url').toString('base64url')!==k[x])throw Error('Invalid public coordinate');
 const key=createPublicKey({key:{kty:k.kty,crv:k.crv,x:k.x,y:k.y},format:'jwk'}).export({format:'jwk'});
 return {publicKey:key,recipient:c.recipient};
}
export async function buildEnterprise({html,config,dir}){
 const validated=validateEnterpriseConfig(config);
 const modules=await Promise.all(['access-control','access-activation','access-activation-ui','access-transport'].map(n=>readFile(resolve(here,'src',n+'.js'),'utf8')));
 const script='const ENTERPRISE_CONFIG='+JSON.stringify(validated).replace(/</g,'\\u003c')+';\n'+modules.join('\n')+'\nstartEnterpriseActivation();\n';
 new Script(script);
 const hash="'sha256-"+createHash('sha256').update(script).digest('base64')+"'";
 // Staging build: deliberately inert until the permission gate and registry transport are integrated.
 const page='<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src '+hash+'; connect-src \'self\'; base-uri \'none\'; form-action \'none\'"><title>MetaMago Enterprise — staging</title><h1>MetaMago Enterprise</h1><p>Build di collaudo: funzionalità non ancora abilitate.</p><section id="enterpriseActivation" aria-label="Attivazione"></section><script>'+script+'</script></html>';
 if(!html.includes("connect-src 'none'"))throw Error('Unexpected Community CSP');
 await rm(dir,{recursive:true,force:true});await mkdir(dir,{recursive:true});
 await writeFile(resolve(dir,'index.html'),page);
 await writeFile(resolve(dir,'LICENSE.txt'),await readFile(resolve(here,'..','LICENSE')));
 if((await readdir(dir)).sort().join(',')!=='LICENSE.txt,index.html')throw Error('Unexpected Enterprise files');
}
