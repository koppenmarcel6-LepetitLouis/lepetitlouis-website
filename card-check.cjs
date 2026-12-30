'use strict';
// Preview-only build check. Never log response bodies, headers or credentials.
async function check(env, send=fetch) {
 if(env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!=='kartentest')return ['SKIPPED'];
 const key=env.STRIPE_TEST_KEY||'', token=(env.AIRTABLE_TEST_TOKEN||'').trim(), secret=env.CHECKOUT_TEST_SECRET||'';
 async function read(name,url,credential,validate){
  try{
   const r=await send(url,{method:'GET',headers:{Authorization:'Bearer '+credential},redirect:'error',signal:AbortSignal.timeout(9000)});
   if(!r.ok)return name+' HTTP '+r.status;
   return name+(validate(await r.json())?' OK':' INVALID');
  }catch{return name+' UNAVAILABLE'}
 }
 return Promise.all([
 /^sk_test_[a-zA-Z0-9]+$/.test(key)?read('STRIPE','https://api.stripe.com/v1/balance',key,d=>d.object==='balance'&&d.livemode===false):'STRIPE FORMAT',
 /^pat[!-~]+$/.test(token)&&token!==secret?read('AIRTABLE','https://api.airtable.com/v0/appUlFoWL79cPbo4Z/tblVZ8inEbo6EmCbr?maxRecords=1&fields%5B%5D=Testkunde',token,d=>Array.isArray(d.records)):(!token?'AIRTABLE MISSING':!token.startsWith('pat')?'AIRTABLE PREFIX':'AIRTABLE CHECK INPUT'),
 secret.length>=32&&secret!==key&&secret!==token&&/^[\x20-\x7e]+$/.test(secret)&&secret.trim()===secret?'TESTCODE OK':'TESTCODE FORMAT'
 ])
}
if(require.main===module)check(process.env).then(results=>console.log('CARD PREVIEW CHECK | '+results.join(' | ')));
module.exports=check;
