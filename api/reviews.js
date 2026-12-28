'use strict';
// Server only. Store credentials in the hosting environment, never in the HTML.
const stars={ONE:1,TWO:2,THREE:3,FOUR:4,FIVE:5};
function publicReview(r){
 const parts=String(r.reviewer?.displayName||'').trim().split(/\s+/);
 const name=r.reviewer?.isAnonymous||!parts[0]?'Google-Gast':parts[0]+(parts.length>1?' '+parts.at(-1)[0]+'.':'');
 const date=new Date(r.createTime);
 return {name,rating:stars[r.starRating],text:String(r.comment||'').trim(),
 date:Number.isFinite(+date)?date.toLocaleDateString('de-DE',{month:'long',year:'numeric',timeZone:'Europe/Berlin'}):''};
}
module.exports=async function reviews(req,res){
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Content-Type','application/json; charset=utf-8');
 const fail=status=>{res.statusCode=status;res.end('{}')};
 if(req.method!=='GET')return fail(405);
 const {GBP_LOCATION,GBP_CLIENT_ID,GBP_CLIENT_SECRET,GBP_REFRESH_TOKEN}=process.env;
 if(!/^accounts\/\d+\/locations\/\d+$/.test(GBP_LOCATION||'')||!GBP_CLIENT_ID||!GBP_CLIENT_SECRET||!GBP_REFRESH_TOKEN)return fail(503);
 try{
  const signal=AbortSignal.timeout(5200);
  const auth=await fetch('https://oauth2.googleapis.com/token',{method:'POST',signal,body:new URLSearchParams({
    client_id:GBP_CLIENT_ID,client_secret:GBP_CLIENT_SECRET,refresh_token:GBP_REFRESH_TOKEN,grant_type:'refresh_token'})});
  if(!auth.ok)return fail(502);
  const {access_token}=await auth.json();if(!access_token)return fail(502);
  const response=await fetch('https://mybusiness.googleapis.com/v4/'+GBP_LOCATION+'/reviews?pageSize=50&orderBy=updateTime%20desc',{
   headers:{Authorization:'Bearer '+access_token},signal});
  if(!response.ok)return fail(502);
  const raw=await response.json();
  if(!Array.isArray(raw.reviews))return fail(502);
  const reviews=raw.reviews.map(publicReview).filter(r=>r.text&&r.rating).slice(0,10);
  res.end(JSON.stringify({rating:raw.averageRating,count:raw.totalReviewCount,reviews}));
 }catch{return fail(502)}
};
