import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOpsArgs } from './ops.mjs';

test('ops CLI accepts bounded read-only query arguments',()=>{
  assert.deepEqual(parseOpsArgs(['submissions:list','--school','00000000-0000-4000-8000-000000000001','--status','pending','--limit','10','--json']),{command:'submissions:list',positional:[],json:true,limit:10,school:'00000000-0000-4000-8000-000000000001',status:'pending'});
  assert.throws(()=>parseOpsArgs(['catalog:stats','--limit','101']),/1\.\.100/);
  assert.throws(()=>parseOpsArgs(['offering:get']),/requires one offering id/);
  assert.throws(()=>parseOpsArgs(['status','--execute','DELETE']),/Unknown option/);
});
