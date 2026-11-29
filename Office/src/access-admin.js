// Requires access-control.js; no storage or network operations.
async function adminDerive(password,salt){
 if(typeof password!=='string'||password.length<16||password.length>1024)throw Error('Use a passphrase of at least 16 characters');
 const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function adminGenerate(password){
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const key=await adminDerive(password,salt),raw=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
 try{
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,raw);
 return {vault:{version:1,salt:accessEncode(salt),iv:accessEncode(iv),ciphertext:accessEncode(new Uint8Array(ciphertext))},publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey)};
 }finally{raw.fill(0)}
}
async function adminOpen(vault,password){
 if(!accessShape(vault,['version','salt','iv','ciphertext'])||vault.version!==1)throw Error('Invalid vault');
 const salt=accessDecode(vault.salt,16),iv=accessDecode(vault.iv,12);
 if(salt.length!==16||iv.length!==12)throw Error('Invalid vault');
 const key=await adminDerive(password,salt),raw=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,accessDecode(vault.ciphertext,512)));
 try{return await crypto.subtle.importKey('pkcs8',raw,{name:'ECDSA',namedCurve:'P-256'},false,['sign'])}finally{raw.fill(0)}
}
async function adminSign(users,privateKey,now=Date.now()){
 const registry={version:1,issuedAt:new Date(now).toISOString(),expiresAt:new Date(now+7*86400000).toISOString(),users};
 const payload=new TextEncoder().encode(JSON.stringify(registry));
 if(payload.length>1000000||users.length>5000)throw Error('Registry too large');
 const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,payload);
 return JSON.stringify({version:1,payload:accessEncode(payload),signature:accessEncode(new Uint8Array(signature))});
}
