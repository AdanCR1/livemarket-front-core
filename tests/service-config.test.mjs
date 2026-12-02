import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveServiceUrl } from '../src/lib/server/service-config.ts';

test('el binding runtime reemplaza la URL incorporada al build', () => {
  assert.equal(resolveServiceUrl('MS4',new URL('https://market.invalid'),
    {MS4_URL:'https://runtime.invalid'},{MS4:'https://build.invalid'}),'https://runtime.invalid');
});
test('producción no utiliza localhost ni una URL implícita', () => {
  const request=new URL('https://market.invalid');
  for(const value of [undefined,'http://127.0.0.1:8788','https://user:pass@orders.invalid',
    'https://orders.invalid/api','http://orders.invalid','https://orders.invalid/?token=fixture']) {
    assert.throws(()=>resolveServiceUrl('MS4',request,{MS4_URL:value},{}));
  }
});
test('DEV permite el puerto local configurado y valida el protocolo', () => {
  assert.equal(resolveServiceUrl('MS6',new URL('http://localhost:4321'),
    {PUBLIC_MS6_URL:'http://127.0.0.1:8787'},{}),'http://127.0.0.1:8787');
  assert.throws(()=>resolveServiceUrl('MS6',new URL('http://localhost:4321'),{MS6_URL:'ftp://127.0.0.1:8787'},{}));
});
