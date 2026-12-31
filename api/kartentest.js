'use strict';
// Separate Preview. All access restricted to fictitious appointments in TEST 2027.
const {randomBytes,timingSafeEqual,createHmac}=require('node:crypto');
const db='https://api.airtable.com/v0/appUlFoWL79cPbo4Z/tblVZ8inEbo6EmCbr';
const version='Karte-Test-2026-12-30-v1';
const iso=n=>new Date(n).toISOString();
const hour=3600000;
const rec=s=>/^rec[a-zA-Z0-9]{14}$/.test(s);
function ensure(ok,message='Daten stimmen nicht überein. Bitte Vorgang prüfen.'){
 if(!ok)throw Object.assign(Error(message),{safe:true})
}
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function services(env,send=fetch){
 let lastRequest=0;
 async function air(id,fields){
  const delay=220-(Date.now()-lastRequest);if(delay>0)await new Promise(r=>setTimeout(r,delay));lastRequest=Date.now();
  ensure((!id&&fields)||rec(id));
  const result=await send(db+(id?'/'+id:''),{method:!id?'POST':fields?'PATCH':'GET',
   headers:{Authorization:'Bearer '+env.AIRTABLE_TEST_TOKEN.trim(),'Content-Type':'application/json'},
   body:fields?JSON.stringify({fields}):undefined,redirect:'error',signal:AbortSignal.timeout(9000)});
  ensure(result.ok,'Testtabelle nicht erreichbar. Berechtigungen und Felder prüfen.');
  const row=await result.json();ensure(rec(row.id)&&(!id||row.id===id));return {...row.fields,id:row.id}
 }
 async function stripe(path,fields,key){
  const res=await send('https://api.stripe.com/v1/'+path,{method:fields?'POST':'GET',headers:{
   Authorization:'Bearer '+env.STRIPE_TEST_KEY,'Content-Type':'application/x-www-form-urlencoded',
   ...(key?{'Idempotency-Key':key}:{})},body:fields?new URLSearchParams(fields):undefined,redirect:'error',signal:AbortSignal.timeout(12000)});
  const data=await res.json();
  if(!res.ok&&res.status===402&&data.error?.payment_intent?.livemode===false)return data.error.payment_intent;
  ensure(res.ok&&data.livemode===false,'Stripe hat den Test nicht bestätigt. Bitte Status erneut prüfen.');return data
 }
 return {air,stripe,secret:env.CHECKOUT_TEST_SECRET,origin:'https://'+env.VERCEL_URL}
}
function verifyFirst(f){
 ensure(f.Freigabe==='TEST bestätigt'&&f.Kundentyp==='Neukunde'&&/^test-[a-f0-9]{32}$/.test(f.Testkunde)
 &&/^[a-f0-9]{64}$/.test(f.Buchungsreferenz)&&f['Version Kartenvereinbarung']===version
 &&f['Version Stornobedingungen']===version&&Number.isFinite(Date.parse(f['Kartenvereinbarung bestätigt am']))
 &&Number.isFinite(Date.parse(f['Stornobedingungen bestätigt am']))&&f.Betrag===120&&f.Anzahlung===60);
}
function balance(f,t,now){
 verifyFirst(f);
 ensure(t.id!==f.id&&t['Ersttermin-ID']===f.id&&f.Testkunde===t.Testkunde&&t.Kundentyp==='Bestandskunde'&&t.Freigabe==='TEST Folgetermin'
 &&f['Stripe Zahlungsstatus']==='paid-test'&&f.Kartenstatus==='Hinterlegt'&&!f['Widerrufen am']
 &&/^pm_[A-Za-z0-9]+$/.test(f['Stripe PaymentMethod ID'])&&/^cus_[A-Za-z0-9]+$/.test(f['Stripe Customer ID'])
 &&t['Version Stornobedingungen']===version,'Keine gültige Kartenvereinbarung oder Kundenzuordnung.');
 const start=Date.parse(t.Terminbeginn),cancel=Date.parse(t['Absage am']),visit=Date.parse(f['Erstbesuch am']),accepted=Date.parse(t['Stornobedingungen bestätigt am']);
 ensure(visit>=Date.parse(f['Kartenvereinbarung bestätigt am'])&&visit<=accepted&&accepted<start&&accepted<=now,'Erstbesuch und Folgetermin prüfen.');
 ensure((t.Ausfallart==='Nichterscheinen'&&!t['Absage am']&&now>start)||(t.Ausfallart==='Absage'&&cancel>=accepted&&cancel<=now&&cancel<start&&start-cancel<48*hour),'Kein berechtigter Testausfall. Ab 48 Stunden Vorlauf fällt keine Gebühr an.');
 const price=t.Betrag*100,fee=Number(t['Ausfallbetrag Cent']),paid=Number(t['Bereits gezahlt Cent']);
 ensure([price,fee,paid].every(Number.isSafeInteger)&&price>0&&price<=12000&&fee>0&&fee*2<=price&&paid>=0&&paid<fee&&/^\d+$/.test(t['Bereits gezahlt Cent']),'Kein offener Betrag oder mehr als 50 %.');
 return fee-paid
}
async function run(b,{air,stripe,origin,secret},now=Date.now()){
 const {action,id}=b;
 if(action==='start'){
  ensure(b.agreement===true&&b.terms===true,'Bitte beide Vereinbarungen getrennt bestätigen.');
  const times=['2027-01-04T12:00:00+01:00','2027-01-05T13:00:00+01:00','2027-01-06T09:00:00+01:00'];
  if(b.slot!==undefined)ensure(times.includes(b.slot),'Bitte einen der drei Testtermine auswählen.');
  const first=await air(null,{...(b.slot?{Terminbeginn:b.slot,Leistungen:'TEST · Shih Tzu S · Baden & Schnitt · starke Verfilzung','Gesamtdauer Minuten':180,'Nachpuffer Minuten':30}:{}),Testkunde:'test-'+randomBytes(16).toString('hex'),Buchungsreferenz:randomBytes(32).toString('hex'),
   Kundentyp:'Neukunde',Freigabe:'TEST bestätigt',Betrag:120,Preisobergrenze:150,Anzahlung:60,
   'Version Stornobedingungen':version,'Stornobedingungen bestätigt am':iso(now),'Version Kartenvereinbarung':version,'Kartenvereinbarung bestätigt am':iso(now),Kartenstatus:'Ausstehend'});
  return {id:first.id,message:'Testkunde angelegt. Jetzt die Anzahlung öffnen.'}
 }
 ensure(rec(id));const f=await air(id);verifyFirst(f);
 const session=f['Stripe Checkout Session ID'],customer=f['Stripe Customer ID'],pm=f['Stripe PaymentMethod ID'];
 const home=origin+'/kartentest.html?return=1#'+id;
 if(action==='checkout'){
  ensure(!f['Widerrufen am']&&!f['Stripe Payment Intent ID']&&now-Date.parse(f['Kartenvereinbarung bestätigt am'])<24*hour,'Der Testlink ist abgelaufen oder bereits bezahlt.');
  if(session)ensure(/^cs_test_\w+$/.test(session));
  const s=session?await stripe('checkout/sessions/'+session):await stripe('checkout/sessions',{
   mode:'payment',customer_creation:'always','payment_method_types[0]':'card','payment_intent_data[setup_future_usage]':'off_session',
   'payment_intent_data[metadata][first]':id,client_reference_id:id,'metadata[reference]':f.Buchungsreferenz,
   'line_items[0][price_data][currency]':'eur','line_items[0][price_data][unit_amount]':f.Anzahlung*100,
   'line_items[0][price_data][product_data][name]':'Le petit Louis · Testanzahlung','line_items[0][quantity]':1,
   success_url:home,cancel_url:home},'lpl-first-'+id);
  ensure(/^cs_test_\w+$/.test(s.id)&&s.client_reference_id===id&&s.amount_total===6000&&s.currency==='eur'&&s.status==='open'&&new URL(s.url).origin==='https://checkout.stripe.com');
  if(!session)await air(id,{'Stripe Checkout Session ID':s.id});return {id,url:s.url,message:'Nur Stripe-Testdaten verwenden.'}
 }
 if(action==='sync'){
  if(!session)return {id,open:true,message:'Noch kein Checkout. Du kannst die Testanzahlung öffnen.'};
  ensure(/^cs_test_\w+$/.test(session),'Bitte erst die Testanzahlung öffnen.');
  const s=await stripe('checkout/sessions/'+session+'?expand[]=payment_intent.payment_method');
  ensure(s.id===session&&s.mode==='payment'&&s.client_reference_id===id&&s.metadata.reference===f.Buchungsreferenz&&s.amount_total===6000&&s.currency==='eur');
  if(s.payment_status!=='paid')return {id,slot:f.Terminbeginn,open:s.status==='open',message:'Anzahlung noch offen. Keine Karte freigegeben.'};
  const p=s.payment_intent,m=p?.payment_method;
  ensure(p?.livemode===false&&p.status==='succeeded'&&p.setup_future_usage==='off_session'&&p.amount_received===6000&&p.currency==='eur'&&p.metadata.first===id
    &&/^pi_\w+$/.test(p.id)&&m?.livemode===false&&m.type==='card'&&/^pm_\w+$/.test(m.id)&&/^cus_\w+$/.test(s.customer)&&s.customer===p.customer&&s.customer===m.customer);
  ensure(!f['Widerrufen am']&&(!customer||(customer===s.customer&&pm===m.id&&f['Stripe Payment Intent ID']===p.id)));
  if(!customer)await air(id,{'Stripe Customer ID':s.customer,'Stripe PaymentMethod ID':m.id,'Stripe Payment Intent ID':p.id,'Stripe Zahlungsstatus':'paid-test',Kartenstatus:'Hinterlegt'});
  return {id,paid:true,slot:f.Terminbeginn,message:'Anzahlung bestätigt. Karte beim Stripe-Testkunden hinterlegt.'}
 }
 ensure(customer&&pm&&((action==='revoke'&&f.Kartenstatus==='Widerrufen')||(f.Kartenstatus==='Hinterlegt'&&!f['Widerrufen am'])),'Keine aktive Testkarte. Bitte Zahlungsstatus prüfen.');
 if(action==='revoke'){
  ensure(/^pm_[a-zA-Z0-9]+$/.test(pm));
  const method=await stripe('payment_methods/'+pm);ensure(method.customer===customer||(!method.customer&&f['Widerrufen am']));
  if(!f['Widerrufen am'])await air(id,{'Widerrufen am':iso(now),Kartenstatus:'Widerrufen'});
  if(method.customer)await stripe('payment_methods/'+pm+'/detach',{},'detach-'+id);
  await air(id,{Kartenstatus:'Entfernt','Stripe PaymentMethod ID':null});
  return {id,message:'Einwilligung widerrufen. Testkarte entfernt.'}
 }
 // Advance only the synthetic test clock to after the first visit.
 const visit=Date.parse(f['Kartenvereinbarung bestätigt am'])+24*hour;
 const clock=visit+8*24*hour;
 if(action==='follow'){
  ensure(b.attended===true&&b.terms===true&&['missed','late','ontime'].includes(b.reason),'Erstbesuch und neue Stornobedingungen bestätigen.');
  ensure(Number.isSafeInteger(b.fee)&&b.fee>=0&&b.fee<=4500&&Number.isSafeInteger(b.paid)&&b.paid>=0&&b.paid<=9000,'Testbeträge prüfen.');
  if(!f['Erstbesuch am'])await air(id,{'Erstbesuch am':iso(visit)});
  const start=clock-hour;
  const t=await air(null,{'Ersttermin-ID':id,Testkunde:f.Testkunde,Kundentyp:'Bestandskunde',Freigabe:'TEST Folgetermin',
   Buchungsreferenz:randomBytes(32).toString('hex'),Betrag:90,Anzahlung:0,Terminbeginn:iso(start),
   'Stornobedingungen bestätigt am':iso(visit+hour),'Version Stornobedingungen':version,
   Ausfallart:b.reason==='missed'?'Nichterscheinen':'Absage',...(b.reason==='missed'?{}:{'Absage am':iso(start-(b.reason==='late'?47:48)*hour)}),
   'Ausfallbetrag Cent':String(b.fee),'Bereits gezahlt Cent':String(b.paid),Ausfallstatus:'Offen'});
  return {id,follow:t.id,message:'Folgetermin angelegt. Derselbe Testkunde, keine neue Karte oder Anzahlung.'}
 }
 ensure(rec(b.follow));const t=await air(b.follow);
 const amount=balance(f,t,clock);
 const meta={id,follow:t.id,amount,reason:t.Ausfallart,start:t.Terminbeginn,cancel:t['Absage am']||null,fee:t['Ausfallbetrag Cent'],paid:t['Bereits gezahlt Cent']};
 const sign=time=>createHmac('sha256',secret).update(JSON.stringify([meta,time,pm,customer,version])).digest('hex');
 const pi=t['Ausfall Payment Intent ID'];
 function validate(p){
  ensure(/^pi_\w+$/.test(p.id)&&p.livemode===false&&p.amount===amount&&p.currency==='eur'&&p.customer===customer&&p.metadata?.follow===t.id&&p.metadata?.first===id&&(!p.payment_method||p.payment_method===pm));
 }
 async function finish(p){
  validate(p);
  const state=p.status==='succeeded'&&p.amount_received===amount?'Bezahlt':
   ['requires_action','requires_payment_method','canceled'].includes(p.status)?'Zahlungsaufforderung vorbereiten':'Bei Stripe prüfen';
  await air(t.id,{Ausfallstatus:state});
  return {...meta,message:state};
 }
 if(pi){
  ensure(/^pi_\w+$/.test(pi));const p=await stripe('payment_intents/'+pi);ensure(p.id===pi);
  return finish(p)
 }
 ensure(t.Ausfallstatus==='Offen','Einzug bereits angestoßen. Stripe prüfen, nicht erneut belasten.');
 if(action==='review')return {...meta,token:sign(now),time:now,message:'Offenen Betrag und Ausfall vor der Freigabe prüfen.'};
 ensure(action==='charge'&&b.approve===true&&Number.isSafeInteger(b.time)&&now>=b.time&&now-b.time<300000&&same(b.token,sign(b.time)),'Freigabe fehlt oder ist veraltet. Bitte erneut prüfen.');
 const method=await stripe('payment_methods/'+pm);ensure(method.id===pm&&method.customer===customer&&method.type==='card');
 const latest=await air(id);ensure(latest.Kartenstatus==='Hinterlegt'&&!latest['Widerrufen am']&&latest['Stripe PaymentMethod ID']===pm&&latest['Stripe Customer ID']===customer);
 await air(t.id,{Ausfallstatus:'In Prüfung'});
 // One immutable intent per appointment, never automatically retry an uncertain debit.
 const p=await stripe('payment_intents',{amount,currency:'eur',customer,payment_method:pm,'payment_method_types[0]':'card',
  'metadata[follow]':t.id,'metadata[first]':id,description:'Test · Ausfallgebühr Le petit Louis'},'lpl-ausfall-'+t.id);
 validate(p);await air(t.id,{'Ausfall Payment Intent ID':p.id});
 if(p.status!=='requires_confirmation')return finish(p);
 const active=await air(id);ensure(!active['Widerrufen am']&&active.Kartenstatus==='Hinterlegt'&&active['Stripe PaymentMethod ID']===pm);
 const result=await stripe('payment_intents/'+p.id+'/confirm',{off_session:'true',payment_method:pm},'lpl-confirm-'+t.id);
 ensure(result.id===p.id);return finish(result)
}
function ticket(secret,id,expires){
 return createHmac('sha256',secret).update('resume-v1:'+id+':'+expires).digest('hex')
}
function hasTicket(req,secret,id,now){
 if(!rec(id)||req.headers['x-card-resume']!=='1')return false;
 const cookie=(req.headers.cookie||'').split(/;\s*/).find(x=>x.startsWith('__Host-cardtest-'+id+'='));
 if(!cookie)return false;
 const [expires,signature]=cookie.slice(cookie.indexOf('=')+1).split('.');
 return Number(expires)>now&&same(signature,ticket(secret,id,expires))
}
async function handler(req,res){
 const e=process.env;res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Robots-Tag','noindex');
 if(req.method!=='POST'||e.VERCEL_ENV!=='preview'||e.VERCEL_GIT_COMMIT_REF!=='kartentest'||!/^sk_test_/.test(e.STRIPE_TEST_KEY)||!/^pat[!-~]+$/.test((e.AIRTABLE_TEST_TOKEN||'').trim())||!e.VERCEL_URL||!(e.CHECKOUT_TEST_SECRET?.length>=32))return res.status(403).json({message:'Testzugang nicht eingerichtet oder Code ungültig.'});
 const secret=e.CHECKOUT_TEST_SECRET,body=req.body||{},now=Date.now();
 const origins=[e.VERCEL_URL,e.VERCEL_BRANCH_URL,'lepetitlouis-website-git-kartentest-lepetitlouis1.vercel.app'].filter(Boolean).map(h=>'https://'+h);
 const origin=req.headers.origin;
 const authenticated=same(req.headers['x-checkout-key'],secret);
 if(!origins.includes(origin)||(!authenticated&&(body.action==='start'||!hasTicket(req,secret,body.id,now))))return res.status(403).json({message:'Bitte den internen Testcode eingeben. Dein Vorgang bleibt erhalten.'});
 try{
  const result=await run(body,{...services(e),origin},now);
  if(authenticated&&rec(result.id)){
   const expires=now+1800000;
   res.setHeader('Set-Cookie','__Host-cardtest-'+result.id+'='+expires+'.'+ticket(secret,result.id,expires)+'; Path=/; Max-Age=1800; Secure; HttpOnly; SameSite=Lax')
  }
  return res.status(200).json(result)
 }
 catch(err){return res.status(409).json({message:err?.safe?err.message:'Status unklar. Bitte Stripe und Testtabelle prüfen, bevor ihr fortfahrt.'})}
}
module.exports=handler;
module.exports.run=run;
module.exports.services=services;
module.exports.balance=balance;
