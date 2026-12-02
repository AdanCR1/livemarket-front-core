import { expect, test } from '@playwright/test';
const origin=process.env.MARKETCLOUD_TEST_ORIGIN||'http://localhost:4321';
test.use({channel:'msedge'});

test('el QR conserva pago pendiente hasta recibir confirmación de MS4',async({context,page})=>{
  const id='10000000-0000-4000-8000-000000000001';
  const claims=Buffer.from(JSON.stringify({role:'B2C',exp:Math.floor(Date.now()/1000)+120})).toString('base64url');
  await context.addCookies([{name:'mc_session',value:`e30.${claims}.test`,url:origin,httpOnly:true}]);
  let paid=false;
  const order=()=>({id,store_id:id,customer_id:id,total:'20.00',currency:'BOB',
    status:paid?'CONFIRMED':'PENDING_PAYMENT',payment_status:paid?'PAID':'PENDING',
    delivery_type:'PICKUP',created_at:'2026-11-05T12:00:00Z',
    reservation_expires_at:new Date(Date.now()+600000).toISOString(),order_items:[]});
  await page.route('**/api/orders?scope=purchases',route=>route.fulfill({json:{success:true,data:[order()]}}));
  await page.route(`**/api/orders/${id}`,route=>route.fulfill({json:{success:true,data:order()}}));
  await page.route('**/api/payments/qr',route=>route.fulfill({json:{success:true,data:{
    payment_id:id,qr_token:'MC-QR-browser-fixture-only',amount:'20.00',currency:'BOB',purpose:'ORDER_PAYMENT',
    expires_at:new Date(Date.now()+600000).toISOString(),
  }}}));
  await page.goto(origin+'/mis-pedidos');
  await page.getByRole('button',{name:'Pagar con QR'}).click();
  const dialog=page.getByRole('dialog',{name:'Pago QR'});
  await expect(dialog.getByText('Escanea el QR desde Solari Móvil', {exact:false})).toBeVisible();
  await expect(dialog.getByText('Pago confirmado.',{exact:false})).toHaveCount(0);
  paid=true;
  await expect(dialog.getByText('Pago confirmado.',{exact:false})).toBeVisible({timeout:10000});
});
