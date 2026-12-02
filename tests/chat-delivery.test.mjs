// Node24: node --experimental-transform-types --import ../livemarket-ms-payments/tests/register-ts.mjs --test tests/chat-delivery.test.mjs
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Hono} from '../../livemarket-ms-logistic/node_modules/hono/dist/index.js';
import {sign} from '../../livemarket-ms-logistic/node_modules/hono/dist/middleware/jwt/index.js';
import ms5 from '../../livemarket-ms-messaging/src/index.ts';
import chatAccess from '../../livemarket-ms-logistic/src/routes/chat-access.routes.ts';
import orders from '../../livemarket-ms-logistic/src/routes/orders.routes.ts';
import deliveries from '../../livemarket-ms-logistic/src/routes/deliveries.routes.ts';
import drivers from '../../livemarket-ms-logistic/src/routes/drivers.routes.ts';
import paymentQuote from '../../livemarket-ms-logistic/src/routes/payment-quote.routes.ts';
import {trustedOrderQuote} from '../../livemarket-ms-payments/src/services/ms4-client.ts';
import {deliveryAvailability} from '../../livemarket-ms-logistic/src/services/order.service.ts';
import publicRoutes from '../../livemarket-ms-auth/src/routes/public.ts';
import {initDb} from '../../livemarket-ms-logistic/src/lib/supabase.ts';
import {ApiError} from '../../livemarket-ms-logistic/src/lib/errors.ts';
const buyer=crypto.randomUUID(),seller=crypto.randomUUID(),store=crypto.randomUUID(),driver=crypto.randomUUID(),stranger=crypto.randomUUID(),product=crypto.randomUUID(),orderId=crypto.randomUUID(),chatId=crypto.randomUUID(),deliveryId=crypto.randomUUID();
const env={JWT_SECRET:'fixture-secret',SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture-key',SUPABASE_ANON_KEY:'fixture-anon',MS4_URL:'https://ms4.invalid',MS5_INTERNAL_KEY:'fixture-internal',MS1_URL:'https://ms1.invalid',MS6_URL:'https://ms6.invalid',PAYMENTS_INTERNAL_KEY:'fixture-payments',MS2_URL:'https://ms2.invalid',MS2_INTERNAL_KEY:'fixture-stock',MS2_INVENTORY_OUTBOX_VERIFIED:'true'};
initDb(env);
const ms4=new Hono().route('/api/ms5/order-access',chatAccess).route('/api/orders',orders).route('/api/deliveries',deliveries).route('/api/drivers',drivers);
ms4.onError((e,c)=>c.json({success:false,error:e.message},e instanceof ApiError?e.status:503));
const token=(sub,role,store_id)=>sign({sub,role,store_id,iss:'ms1-auth',exp:Math.floor(Date.now()/1000)+120},env.JWT_SECRET);
const call=async(app,path,sub,role,method='GET',body,store_id)=>app.request(path,{method,headers:{Authorization:'Bearer '+await token(sub,role,store_id),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})},env);

test('MS6 valida la misma cotización DELIVERY sin exigir fecha de recogida ni crear pagos',async t=>{
 const quotes=new Hono().route('/api/internal/orders',paymentQuote);
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(new URL(url).hostname==='ms4.invalid')return quotes.fetch(new Request(url,options),env);
  assert.equal(options.method,'GET');assert.ok(String(url).includes('/rest/v1/orders?'));
  return Response.json([{id:orderId,customer_id:buyer,store_id:store,delivery_type:'DELIVERY',status:'PENDING_PAYMENT',payment_status:'PENDING',reservation_expires_at:new Date(Date.now()+900000).toISOString(),pickup_deadline:null,total:'20',currency:'BOB'}]);
 });
 const quote=await trustedOrderQuote(env,orderId);assert.equal(quote.payable,true);assert.equal(quote.amount,'20');
});

test('MS1 informa solo disponibilidad real sin identidades de repartidores',async t=>{
 let count=1;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  if(String(url).includes('/b2b_stores')){assert.equal(opts.method,'GET');return Response.json({profile_id:store});}
  assert.equal(opts.method,'HEAD');assert.ok(String(url).includes('is_active=eq.true'));
  return new Response(null,{headers:{'content-range':`0-0/${count}`}});
 });
 for(const expected of [true,false]){count=expected?1:0;const r=await publicRoutes.request('/stores/'+store+'/delivery',{},env);assert.equal(r.status,200);assert.deepEqual(await r.json(),{success:true,data:{store_id:store,delivery_available:expected}});}
});

test('comprador y vendedor comparten chat, historial, reintento, SSE; ajeno y disputa quedan aislados',async t=>{
 const members=new Set(),messages=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const u=new URL(url),p=u.pathname;
  if(u.hostname==='ms4.invalid')return ms4.fetch(new Request(url,opts),env);
  if(p==='/rest/v1/orders')return Response.json([{id:orderId,customer_id:buyer,store_id:store}]);
  if(p.endsWith('/rpc/ms5_open_order')){const b=JSON.parse(opts.body);assert.equal(b.p_store,store);members.add(b.p_actor);return Response.json({id:chatId,status:'OPEN'});}
  if(p.endsWith('/ms5_conversations'))return Response.json([{id:chatId,order_id:orderId,store_id:store,status:'OPEN'}]);
  if(p.endsWith('/ms5_conversation_participants')){const actor=u.searchParams.get('user_id').slice(3);return Response.json(members.has(actor)?[{user_id:actor}]:[]);}
  if(p.endsWith('/rpc/ms5_send_message')){const b=JSON.parse(opts.body);let message=messages.find(m=>m.client===b.p_client);if(!message){message={id:crypto.randomUUID(),client:b.p_client,sender_id:b.p_actor,body:b.p_body,created_at:new Date().toISOString()};messages.unshift(message);}return Response.json(message);}
  if(p.endsWith('/ms5_messages'))return Response.json(messages.slice(0,Number(u.searchParams.get('limit'))));
  if(p.endsWith('/ms5_disputes'))return Response.json([]);
  throw Error('Unexpected/financial call '+p);
 });
 for(const [id,role,sid] of [[buyer,'B2C'],[seller,'B2B',store]]){
  const r=await call(ms5,'/api/conversations',id,role,'POST',{order_id:orderId},sid);assert.equal(r.status,200);assert.equal((await r.json()).data.id,chatId);
 }
 assert.equal((await call(ms5,'/api/conversations',stranger,'B2C','POST',{order_id:orderId})).status,404);
 const body={client_message_id:crypto.randomUUID(),text:'Mensaje persistente'};
 for(let i=0;i<2;i++)assert.equal((await call(ms5,'/api/conversations/'+chatId+'/messages',buyer,'B2C','POST',body)).status,200);
 for(const [id,role,sid] of [[buyer,'B2C'],[seller,'B2B',store]]){
  const r=await call(ms5,'/api/conversations/'+chatId+'/messages',id,role,'GET',undefined,sid);const data=await r.json();assert.equal(data.data.messages.length,1);assert.equal(data.data.messages[0].body,body.text);
 }
 for(let reconnect=0;reconnect<2;reconnect++){
  const controller=new AbortController();
  const r=await ms5.request('/api/conversations/'+chatId+'/events',{headers:{Authorization:'Bearer '+await token(buyer,'B2C')},signal:controller.signal},env);
  const reader=r.body.getReader();assert.match(new TextDecoder().decode((await reader.read()).value),/event: refresh/);controller.abort();await reader.cancel();
 }
 assert.equal((await call(ms5,'/api/disputes',buyer,'B2C','POST',{order_id:orderId,reason:'Problema de prueba'})).status,503);
});

test('DELIVERY verifica flota, reserva precios del servidor y conserva idempotencia sin cobrar',async t=>{
 let active=true,created=false,reserves=0,planStatus=200,planAllowed=true;
 const address='Ciudad, calle Real número 23';
 const snapshot={id:orderId,customer_id:buyer,store_id:store,delivery_type:'DELIVERY',address_snapshot:address,status:'PENDING_PAYMENT',payment_status:'PENDING',total:'20',currency:'BOB',order_items:[{product_id:product,quantity:2}]};
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const u=new URL(url),p=u.pathname;
  if(p.startsWith('/api/internal/store-plan/'))return Response.json({success:planStatus===200,data:{store_id:store,can_accept_orders:planAllowed,plan:planAllowed?'PRO':'FREE'}},{status:planStatus});
  if(p.endsWith('/delivery'))return Response.json({success:true,data:{store_id:store,delivery_available:active}});
  if(p==='/rest/v1/orders')return Response.json(created?[snapshot]:[]);
  if(p.endsWith('/inventory/reserve')){reserves++;return Response.json({reservation_id:'res_fixture',expires_at:new Date(Date.now()+900000).toISOString(),currency:'BOB',items:[{product_id:product,name:'Producto',unit_price:'10',quantity:2}]});}
  if(p.endsWith('/rpc/ms4_create_order')){const b=JSON.parse(opts.body).p_input;assert.equal(b.delivery_type,'DELIVERY');assert.equal(b.delivery_address,address);assert.equal(b.items[0].unit_price,'10');created=true;return Response.json({id:orderId});}
  throw Error('Unexpected/financial call '+p);
 });
 const send=async(addressValue=address)=>ms4.request('/api/orders',{method:'POST',headers:{Authorization:'Bearer '+await token(buyer,'B2C'),'Idempotency-Key':'fixture-delivery-key','Content-Type':'application/json'},body:JSON.stringify({store_id:store,delivery_type:'DELIVERY',delivery_address:addressValue,items:[{product_id:product,quantity:2}],amount:0.01})},env);
 active=false;assert.equal((await send()).status,409);assert.equal(reserves,0);
 planStatus=503;assert.equal((await send()).status,503);assert.equal(reserves,0);
 planStatus=200;planAllowed=false;assert.equal((await send()).status,403);assert.equal(reserves,0);
 planAllowed=true;
 active=true;assert.equal((await send('corta')).status,400);
 for(let i=0;i<2;i++)assert.equal((await send()).status,201);
 assert.equal(reserves,1);assert.equal((await send('Otra dirección diferente')).status,409);
 active=false;
 const disabled=await ms4.request('/api/orders/delivery-availability/'+store,{headers:{Authorization:'Bearer '+await token(buyer,'B2C')}},env);
 assert.equal((await disabled.json()).data.delivery_available,false);
});

test('elegibilidad dinámica por plan vigente y flota independiente; falla cerrada',async t=>{
 let plan='PRO',allowed=true,fleet=true,status=200,otherStore=false,fleetCalls=0;
 t.mock.method(globalThis,'fetch',async url=>{
  if(new URL(url).pathname.startsWith('/api/internal/store-plan/'))return Response.json({success:status===200,data:{store_id:otherStore?stranger:store,plan,can_accept_orders:allowed}},{status});
  fleetCalls++;return Response.json({success:true,data:{store_id:store,delivery_available:fleet}});
 });
 for(const [name,valid,expected] of [['FREE',false,false],['FREE',true,false],['PRO',true,true],['ENTERPRISE',true,true],['PRO',false,false],['ENTERPRISE',false,false],['UNKNOWN',true,false]]){
  plan=name;allowed=valid;const before=fleetCalls;
  assert.equal(await deliveryAvailability(store,env),expected,name+' '+valid);
  assert.equal(fleetCalls-before,expected?1:0,'No consultar flota sin derecho por plan');
 }
 plan='PRO';allowed=true;fleet=false;assert.equal(await deliveryAvailability(store,env),false);
 fleet=true;status=503;const before=fleetCalls;
 await assert.rejects(deliveryAvailability(store,env),error=>error.status===503);
 assert.equal(fleetCalls,before);
 status=200;otherStore=true;
 await assert.rejects(deliveryAvailability(store,env),error=>error.code==='PLAN_INVALID_RESPONSE');
});

test('READY/PAID → código → ASSIGNED → IN_TRANSIT/GPS privado → DELIVERED → confirmación',async t=>{
 let row=null,codeHash,planCalls=0;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const u=new URL(url),p=u.pathname;
  if(p.startsWith('/api/internal/store-plan/')){planCalls++;return Response.json({success:false},{status:503});}
  if(p==='/rest/v1/orders')return Response.json([{id:orderId,customer_id:buyer,store_id:store,delivery_type:'DELIVERY',status:'READY',payment_status:'PAID'}]);
  if(p==='/rest/v1/deliveries'){
   if(opts.method==='POST'){assert.equal(row,null,'No duplicate delivery');const b=JSON.parse(opts.body);assert.equal(b.status,'PENDING_PAIRING');codeHash=b.pairing_code_hash;row={...b,id:deliveryId,driver_id:null,last_latitude:null,last_longitude:null};return Response.json({id:deliveryId});}
   return Response.json(row?[row]:[]);
  }
  const b=JSON.parse(opts.body??'{}');
  if(p.endsWith('/rpc/ms4_pair_delivery')){assert.equal(b.p_hash,codeHash);assert.equal(b.p_driver_id,driver);row.driver_id=driver;row.status='ASSIGNED';}
  else if(p.endsWith('/rpc/ms4_claim_by_code')){assert.equal(b.p_hash,codeHash);assert.equal(b.p_driver_id,driver);return Response.json({success:true,data:{id:deliveryId}});}
  else if(p.endsWith('/rpc/ms4_delivery_status')){assert.ok((row.status==='ASSIGNED'&&b.p_status==='IN_TRANSIT')||(row.status==='IN_TRANSIT'&&b.p_status==='DELIVERED'));row.status=b.p_status;}
  else if(p.endsWith('/rpc/ms4_set_location')){row.last_latitude=b.p_lat;row.last_longitude=b.p_lng;}
  else if(p.endsWith('/rpc/ms4_delivery_confirm')){assert.equal(row.status,'DELIVERED');assert.equal(b.p_customer_id,buyer);row.status='CONFIRMED_CUSTOMER';}
  else throw Error('Unexpected/financial call '+p);
  return Response.json({success:true});
 });
 const created=await call(ms4,'/api/deliveries',seller,'B2B','POST',{order_id:orderId},store);assert.equal(created.status,201);
 const code=(await created.json()).data.pairing_code;assert.match(code,/^[A-Z0-9]{6}$/);
 assert.equal((await call(ms4,'/api/deliveries/'+deliveryId+'/pair',driver,'DRIVER','POST',{code},crypto.randomUUID())).status,404);
 assert.equal((await call(ms4,'/api/deliveries/'+deliveryId+'/pair',driver,'DRIVER','POST',{code},store)).status,200);
 const claim=await call(ms4,'/api/deliveries/claim-by-code',driver,'DRIVER','POST',{code},store);assert.equal(claim.status,200);assert.equal((await claim.json()).data.id,deliveryId);
 const assignments=await call(ms4,'/api/drivers/deliveries',driver,'DRIVER','GET',undefined,store);assert.equal(assignments.status,200);assert.equal((await assignments.json()).data[0].id,deliveryId);
 assert.equal((await call(ms4,'/api/deliveries/'+deliveryId+'/status',driver,'DRIVER','PATCH',{status:'DELIVERED'},store)).status,409);
 assert.equal((await call(ms4,'/api/deliveries/'+deliveryId+'/status',driver,'DRIVER','PATCH',{status:'IN_TRANSIT'},store)).status,200);
 assert.equal((await call(ms4,'/api/deliveries/'+deliveryId+'/location',driver,'DRIVER','POST',{lat:91,lng:0},store)).status,400);
 assert.equal((await call(ms4,'/api/deliveries/'+deliveryId+'/location',driver,'DRIVER','POST',{lat:-19.04,lng:-65.25},store)).status,200);
 const detail=await call(ms4,'/api/deliveries/'+deliveryId,buyer,'B2C');assert.equal((await detail.json()).data.last_latitude,-19.04);
 assert.equal((await call(ms4,'/api/deliveries/'+deliveryId,stranger,'B2C')).status,404);
 assert.equal((await call(ms4,'/api/deliveries/'+deliveryId+'/status',driver,'DRIVER','PATCH',{status:'DELIVERED'},store)).status,200);
 const stopped=await call(ms4,'/api/deliveries/'+deliveryId,buyer,'B2C');assert.equal((await stopped.json()).data.last_latitude,null);
 assert.equal((await call(ms4,'/api/deliveries/'+deliveryId+'/confirm',buyer,'B2C','POST')).status,200);assert.equal(row.status,'CONFIRMED_CUSTOMER');
 assert.equal(planCalls,0,'El seguimiento, GPS y recepción existentes no dependen de MS6');
});

test('navegador: dos sesiones, reconexión, historial, GPS y recepción sin cobros',{skip:process.env.MARKETCLOUD_BROWSER_TESTS!=='true',timeout:120000},async()=>{
 const {chromium,expect}=await import('@playwright/test');
 const origin=process.env.MARKETCLOUD_TEST_ORIGIN||'http://localhost:4321';
 assert.ok(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const messages=[];let delivery=null,events=0,paid=true,payable=false,qrRequests=0;
 const order=()=>({id:orderId,store_id:store,customer_id:buyer,status:payable?(paid?'CONFIRMED':'PENDING_PAYMENT'):'READY',payment_status:paid?'PAID':'PENDING',delivery_type:'DELIVERY',address_snapshot:'Calle de prueba 123',reservation_expires_at:new Date(Date.now()+600000).toISOString(),total:'20',currency:'BOB',created_at:new Date().toISOString(),order_items:[],deliveries:delivery?[{id:deliveryId}]:[]});
 try{
  const pages=[];
  for(const [id,role] of [[buyer,'B2C'],[seller,'B2B']]){
   const context=await browser.newContext({viewport:{width:1440,height:900}});
   const claims=Buffer.from(JSON.stringify({sub:id,role,store_id:store,exp:Math.floor(Date.now()/1000)+600})).toString('base64url');
   await context.addCookies([{name:'mc_session',value:`e30.${claims}.fixture`,url:origin,httpOnly:true}]);
   const page=await context.newPage();
   await page.route('**/api/**',async route=>{
    const u=new URL(route.request().url()),p=u.pathname;
    const fulfill=data=>route.fulfill({json:{success:true,data}});
    if(p==='/api/chat/conversations')return fulfill({id:chatId});
    if(p.endsWith('/events')){events++;if(events===1)return route.abort();return route.fulfill({contentType:'text/event-stream',body:'event: refresh\ndata: {}\n\n'});}
    if(p.endsWith('/messages')){
     if(route.request().method()==='POST'){
      const b=route.request().postDataJSON();if(!messages.some(m=>m.client===b.client_message_id))messages.push({id:crypto.randomUUID(),client:b.client_message_id,body:b.text,sender_id:id,created_at:new Date().toISOString()});
      return fulfill({id:messages.at(-1).id});
     }
     return fulfill({viewer_id:id,messages:[...messages].reverse(),next_cursor:null});
    }
    if(p.startsWith('/api/chat/'))return fulfill([]);
    if(p==='/api/orders')return fulfill([order()]);
    if(p==='/api/orders/'+orderId)return fulfill(order());
    if(p==='/api/panel/drivers')return fulfill([{driver_user_id:driver,full_name:'Repartidor de prueba',is_active:true}]);
    if(p==='/api/deliveries/create'){
     assert.equal(role,'B2B');delivery={id:deliveryId,status:'PENDING_PAIRING',driver_id:null,last_latitude:null,last_longitude:null};return fulfill({id:deliveryId,pairing_code:'H7K9P2'});
    }
    if(p==='/api/deliveries/'+deliveryId+'/confirm'){assert.equal(role,'B2C');delivery.status='CONFIRMED_CUSTOMER';return fulfill({success:true});}
    if(p==='/api/deliveries/'+deliveryId)return fulfill(delivery);
    if(p==='/api/payments/qr'){
     assert.equal(route.request().postDataJSON().order_id,orderId);qrRequests++;
     return fulfill({payment_id:orderId,qr_token:'MC-QR-fixture-only',amount:'20',currency:'BOB',purpose:'ORDER_PAYMENT',expires_at:new Date(Date.now()+600000).toISOString()});
    }
    if(p.includes('/payments/')||p.includes('/qr'))throw Error('Unexpected financial browser call');
    return fulfill([]);
   });
   await page.route('https://*.tile.openstreetmap.org/**',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jSZkAAAAASUVORK5CYII=','base64')}));
   pages.push(page);
  }
  const [customer,merchant]=pages;
  await customer.goto(origin+'/mis-pedidos');
  await merchant.goto(origin+'/panel');
  await merchant.getByRole('button',{name:'Pedidos',exact:true}).first().click();
  for(const page of pages)await page.getByRole('button',{name:'Abrir chat del pedido',exact:true}).click();
  await customer.getByRole('textbox',{name:'Mensaje',exact:true}).fill('Mensaje compartido entre sesiones');
  await customer.getByRole('button',{name:'Enviar',exact:true}).click();
  for(const page of pages)await expect(page.getByRole('list',{name:'Mensajes'})).toContainText('Mensaje compartido entre sesiones',{timeout:15000});
  assert.ok(events>=2,'SSE reconnect should reopen history');
  await customer.reload();await customer.getByRole('button',{name:'Abrir chat del pedido',exact:true}).click();
  await expect(customer.getByRole('list',{name:'Mensajes'})).toContainText('Mensaje compartido entre sesiones');
  await customer.getByRole('button',{name:'Reportar un problema'}).click();await expect(customer.getByRole('button',{name:'Enviar disputa (no disponible)',exact:true})).toBeDisabled();
  await merchant.getByRole('button',{name:'Consultar repartidores activos'}).click();await expect(merchant.getByText('Repartidor de prueba',{exact:true})).toBeVisible();
  await merchant.getByRole('button',{name:'Crear entrega',exact:true}).click();await expect(merchant.getByText('H7K9P2',{exact:true})).toBeVisible();
  delivery={...delivery,status:'IN_TRANSIT',driver_id:driver};
  await customer.getByRole('button',{name:'Actualizar entrega',exact:true}).click();await expect(customer.getByText('Esperando ubicación del repartidor',{exact:true})).toBeVisible();
  delivery.last_latitude=-19.04;delivery.last_longitude=-65.25;
  await customer.getByRole('button',{name:'Actualizar entrega',exact:true}).click();await expect(customer.getByRole('img',{name:'Ubicación actual del repartidor'})).toBeVisible();
  delivery.status='DELIVERED';await customer.getByRole('button',{name:'Actualizar entrega',exact:true}).click();await expect(customer.getByRole('img',{name:'Ubicación actual del repartidor'})).toHaveCount(0);
  await customer.getByRole('button',{name:'Confirmar recepción',exact:true}).click();await expect(customer.getByText('Recepción confirmada',{exact:true})).toBeVisible();
  // Separate unpaid DELIVERY fixture exercises the unchanged QR component, with no payment service writes.
  delivery=null;payable=true;paid=false;await customer.reload();
  await customer.getByRole('button',{name:'Pagar con QR',exact:true}).click();
  const dialog=customer.getByRole('dialog',{name:'Pago QR'});
  await expect(dialog.getByText('Entrega a domicilio',{exact:false})).toBeVisible();
  await expect(dialog.getByText('Escanea el QR desde Solari Móvil',{exact:false})).toBeVisible();assert.equal(qrRequests,1);
  paid=true;await expect(dialog.getByText('Pago confirmado.',{exact:false})).toBeVisible({timeout:10000});
 }finally{await browser.close();}
});
