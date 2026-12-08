import { describe, expect, it } from 'vitest';
import { requireHenauOpenId } from './henau.js';

describe('HENAU identity claim boundary',()=>{
 it('uses the documented henau_openid claim without treating OIDC sub as equivalent',()=>{
  expect(requireHenauOpenId({henau_openid:'Hn-CaseSensitive-42',sub:'different-oidc-sub'})).toBe('Hn-CaseSensitive-42');
 });
 it('normalizes the same unique identifier from base, userinfo and login profile shapes',()=>{
  const subject='Hn-Shared-Subject';
  expect([
   requireHenauOpenId({henau_openid:subject,scope:'henauapi_base'}),
   requireHenauOpenId({henau_openid:subject,scope:'henauapi_userinfo'}),
   requireHenauOpenId({henau_openid:subject,scope:'henauapi_login'}),
  ]).toEqual([subject,subject,subject]);
 });
 it('rejects missing, empty, overlong and control-character subject values without fallback',()=>{
  for(const profile of [{sub:'available-only-as-sub'},{henau_openid:''},{henau_openid:'x'.repeat(256)},{henau_openid:'x\n'}])expect(()=>requireHenauOpenId(profile)).toThrow();
 });
});
