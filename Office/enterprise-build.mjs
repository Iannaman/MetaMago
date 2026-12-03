import {readFile,writeFile,mkdir,rm,readdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPublicKey,createHash} from 'node:crypto';
import {buildPwa} from './pwa-build.mjs';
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
// Configured distribution uses the same complete application shell.
export async function configureApplication(html,config){
 const validated=validateEnterpriseConfig(config);
 const modules=await Promise.all(['access-control','access-activation','access-activation-ui','access-transport'].map(n=>readFile(resolve(here,'src',n+'.js'),'utf8').then(s=>s.replace(/\r\n?/g,'\n'))));
 const script='const ENTERPRISE_CONFIG='+JSON.stringify(validated).replace(/</g,'\\u003c')+';\n'+modules.join('\n')+'\nstartEnterpriseActivation();\n';
 new Script(script);
 const hash="'sha256-"+createHash('sha256').update(script).digest('base64')+"'";
 if(!html.includes("connect-src 'none'")||!html.includes('<main id="mainContent"')||!html.includes('</body>')||!html.includes('script-src '))throw Error('Unexpected application shell');
 // Until operation-level gates are implemented, keep the configured workspace inert.
 return html.replace("connect-src 'none'","connect-src 'self'").replace('script-src ','script-src '+hash+' ').replace('<main id="mainContent"','<main inert hidden id="mainContent"').replace(/<\/body>(?=\s*<\/html>\s*$)/i,()=>'<section id="enterpriseActivation" aria-label="Attivazione"><p>Attivazione in corso. Area documentale non ancora abilitata.</p></section><script>'+script+'</script></body>');
}
export async function buildEnterprise({html,config,dir,version}){
 const page=await configureApplication(html,config);
 const revision=createHash('sha256').update(page).digest('hex');
 const marked=page.replace('<head>','<head><meta name="metamago-shell-revision" content="'+revision+'">');
 if(marked===page)throw Error('Missing application head');
 await rm(dir,{recursive:true,force:true});await mkdir(dir,{recursive:true});
 await writeFile(resolve(dir,'index.html'),marked);
 await writeFile(resolve(dir,'LICENSE.txt'),await readFile(resolve(here,'..','LICENSE')));
 await buildPwa(dir,version,revision);
}
