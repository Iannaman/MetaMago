import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
const ctx=vm.createContext({crypto:webcrypto,atob,btoa,TextDecoder,TextEncoder});
vm.runInContext(await readFile(new URL('../src/access-control.js',import.meta.url),'utf8'),ctx);
const {accessNewToken,accessTokenHash,accessValidate,accessAllows}=ctx;
const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
const token=accessNewToken(),hash=await accessTokenHash(token);
assert.equal(token.length,43);assert.notEqual(token,accessNewToken());
const now=Date.parse('2026-11-29T12:00:00.000Z');
const registry={version:1,issuedAt:'2026-11-29T00:00:00.000Z',expiresAt:'2026-12-01T00:00:00.000Z',users:[{tokenHash:hash,enabled:true,expiresAt:'2026-11-30T00:00:00.000Z',features:['metadata','unlock']}]};
async function sign(r){const bytes=new TextEncoder().encode(JSON.stringify(r));const sig=await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.privateKey,bytes);return JSON.stringify({version:1,payload:Buffer.from(bytes).toString('base64url'),signature:Buffer.from(sig).toString('base64url')})}
const validate=(e,t=token,n=now)=>accessValidate(e,t,keys.publicKey,n);
const signed=await sign(registry),ok=await validate(signed);
assert.equal(ok.authorized,true);assert.equal(accessAllows(ok,'unlock',now),true);assert.equal(accessAllows(ok,'batch',now),false);assert.equal(accessAllows(ok,'unlock',ok.validUntil),false);
assert.ok(!JSON.stringify(ok).includes(hash));assert.ok(!JSON.stringify(ok).includes(token));
assert.equal((await validate(signed,accessNewToken())).authorized,false);
assert.equal((await validate(signed,'invalid')).authorized,false);
assert.equal((await validate(signed,token,Date.parse(registry.expiresAt))).authorized,false);
assert.equal((await validate(signed,token,Date.parse(registry.users[0].expiresAt))).authorized,false);
const tampered=JSON.parse(signed);tampered.payload=Buffer.from(JSON.stringify({...registry,users:[]})).toString('base64url');assert.equal((await validate(JSON.stringify(tampered))).reason,'signature');
for(const change of [r=>r.users[0].enabled=false,r=>r.users.push({...r.users[0]}),r=>r.users[0].features.push('unknown'),r=>r.users[0].features.push('unlock'),r=>r.issuedAt='2026-11-30T00:00:00.000Z',r=>r.expiresAt='2027-12-01T00:00:00.000Z',r=>r.users[0].expiresAt='2026-02-30T00:00:00.000Z',r=>r.users[0].email='private@example.invalid',r=>r.version=2]){
 const r=structuredClone(registry);change(r);assert.equal((await validate(await sign(r))).authorized,false);
}
assert.equal((await validate('not json')).authorized,false);
const other=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
assert.equal((await accessValidate(signed,token,other.publicKey,now)).authorized,false);
console.log('PASS signed registry, token, permissions, expiry, revocation and malformed input');
