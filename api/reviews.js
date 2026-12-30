'use strict';
// Verified public review feed. Never take a URL from the request.
const source='https://script.google.com/macros/s/AKfycbwy_atBflRkHxSMeppdr1nALWJ_lAzc6JxbFDdw2cJT3g21BAJjG16OkmjbsUwRdSEfZQ/exec';
module.exports=async function reviews(req,res){
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('Cache-Control','private, no-store');
 const fail=status=>{res.statusCode=status;res.end('{}')};
 if(req.method!=='GET')return fail(405);
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(source))return fail(503);
 try{
 const signal=AbortSignal.timeout(5200);
 let response=await fetch(source,{signal,redirect:'manual'});
 if([302,303].includes(response.status)){
 const url=new URL(response.headers.get('location'));
 if(url.origin!=='https://script.googleusercontent.com'||url.username||url.password)return fail(502);
 response=await fetch(url,{signal,redirect:'error'});
 }
 if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))return fail(502);
 const {rating,count,reviews}=await response.json();
 if(!Number.isFinite(rating)||rating<1||rating>5||!Number.isSafeInteger(count)||count<1||!Array.isArray(reviews))return fail(502);
 const clean=reviews.filter(r=>r&&typeof r.name==='string'&&typeof r.text==='string'&&r.text.trim()&&typeof r.date==='string'&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5).slice(0,10).map(({name,text,date,rating})=>({name,text:text.split('\n\n(Translated by Google)')[0].trim()||text,date,rating}));
 if(!clean.length)return fail(502);
 res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=300');
 res.end(JSON.stringify({rating,count,reviews:clean}));
 }catch{return fail(502)}
};
