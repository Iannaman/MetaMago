import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateEnterpriseConfig,buildEnterprise} from '../enterprise-build.mjs';
const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const config={publicKey:publicKey.export({format:'jwk'}),recipient:'admin@example.invalid'};
assert.deepEqual(validateEnterpriseConfig(config),config);
for(const invalid of [{...config,extra:true},{...config,recipient:'a@b.it?bcc=x'},{...config,publicKey:privateKey.export({format:'jwk'})},{...config,publicKey:{...config.publicKey,x:'A'.repeat(43)}},{...config,publicKey:{...config.publicKey,crv:'P-384'}}])assert.throws(()=>validateEnterpriseConfig(invalid));
const dir=await mkdtemp(join(tmpdir(),'metamago-enterprise-'));
try{
 const html='<html><head><meta content="script-src HASH; connect-src \'none\'"></head><body><main id="mainContent"><h1>MetaMago</h1></main></body></html>';
 await buildEnterprise({html,config,dir,version:'3.7.0'});
 assert.deepEqual((await readdir(dir)).sort(),['LICENSE.txt','icon-192.png','icon-512.png','index.html','manifest.webmanifest','sw.js']);
 const page=await readFile(join(dir,'index.html'),'utf8');
 assert.ok(page.includes('<h1>MetaMago</h1>'));assert.ok(page.includes('<main inert hidden id="mainContent"'));assert.ok(page.includes('enterpriseActivation'));assert.ok(!page.includes(privateKey.export({format:'jwk'}).d));
 const manifest=JSON.parse(await readFile(join(dir,'manifest.webmanifest'),'utf8'));
 assert.equal(manifest.scope,'./');assert.equal(manifest.start_url,'./');
 const worker=await readFile(join(dir,'sw.js'),'utf8');
 assert.ok(worker.includes(createHash('sha256').update(page).digest('hex')));
 assert.ok(worker.includes("new URL('autorizzazioni.json',scope).pathname"));
 const script=page.match(/<script>([\s\S]*)<\/script>/)[1];
 assert.ok(page.includes("'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));
 await buildEnterprise({html,config,dir,version:'3.7.0'});assert.equal(await readFile(join(dir,'index.html'),'utf8'),page);
 await assert.rejects(buildEnterprise({html,config:{},dir,version:'3.7.0'}));assert.equal(await readFile(join(dir,'index.html'),'utf8'),page);
}finally{await rm(dir,{recursive:true,force:true})}
console.log('PASS Enterprise staging configuration and output isolation');
