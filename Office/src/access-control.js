// Administrative activation only; never a document-level authorization boundary.
const ACCESS_FEATURES=Object.freeze(['metadata','pdf','privacy','batch','protection','unlock','reports']);
const ACCESS_MAX_AGE=30*24*60*60*1000;
function accessDecode(s,max){
 if(typeof s!=='string'||!s.length||s.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(s))throw Error('encoding');
 const raw=atob(s.replace(/-/g,'+').replace(/_/g,'/'));
 if(raw.length>max||btoa(raw).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')!==s)throw Error('encoding');
 return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
function accessEncode(b){return btoa(Array.from(b,x=>String.fromCharCode(x)).join('')).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')}
function accessNewToken(){return accessEncode(crypto.getRandomValues(new Uint8Array(32)))}
async function accessTokenHash(token){
 const bytes=accessDecode(token,32);if(bytes.length!==32)throw Error('token');
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
function accessShape(o,keys){return !!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))}
function accessTime(s){if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s))throw Error('time');const t=Date.parse(s);if(!Number.isFinite(t)||new Date(t).toISOString()!==s)throw Error('time');return t}
function accessDenied(reason){return Object.freeze({authorized:false,reason,features:Object.freeze([]),validUntil:0})}
async function accessValidate(envelopeText,token,publicKey,now=Date.now()){
 try{
  if(!Number.isSafeInteger(now)||typeof envelopeText!=='string'||envelopeText.length>1500000)return accessDenied('invalid');
  const e=JSON.parse(envelopeText);
  if(!accessShape(e,['version','payload','signature'])||e.version!==1)return accessDenied('invalid');
  const payload=accessDecode(e.payload,1000000),sig=accessDecode(e.signature,64);
  if(sig.length!==64||publicKey?.type!=='public'||publicKey.algorithm?.name!=='ECDSA'||publicKey.algorithm?.namedCurve!=='P-256')return accessDenied('invalid');
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,sig,payload))return accessDenied('signature');
  const r=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(payload));
  if(!accessShape(r,['version','issuedAt','expiresAt','users'])||r.version!==1||!Array.isArray(r.users)||r.users.length>5000)return accessDenied('invalid');
  const issued=accessTime(r.issuedAt),expires=accessTime(r.expiresAt);
  if(issued>now||expires<=now||expires<=issued||expires-issued>ACCESS_MAX_AGE)return accessDenied('registry-time');
  const hash=await accessTokenHash(token),seen=new Set();let match=null;
  for(const u of r.users){
   if(!accessShape(u,['tokenHash','enabled','expiresAt','features'])||typeof u.tokenHash!=='string'||!/^[0-9a-f]{64}$/.test(u.tokenHash)||seen.has(u.tokenHash)||typeof u.enabled!=='boolean'||!Array.isArray(u.features)||u.features.length>ACCESS_FEATURES.length||new Set(u.features).size!==u.features.length||u.features.some(f=>!ACCESS_FEATURES.includes(f)))return accessDenied('invalid');
   seen.add(u.tokenHash);const until=accessTime(u.expiresAt);
   if(u.tokenHash===hash)match={u,until};
  }
  if(!match||!match.u.enabled||match.until<=now)return accessDenied('not-authorized');
  return Object.freeze({authorized:true,reason:'approved',features:Object.freeze([...match.u.features]),validUntil:Math.min(expires,match.until)});
 }catch{return accessDenied('invalid')}
}
function accessAllows(decision,feature,now=Date.now()){return Number.isSafeInteger(now)&&ACCESS_FEATURES.includes(feature)&&decision?.authorized===true&&now<decision.validUntil&&decision.features.includes(feature)}
