import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

describe('external identity uniqueness',()=>{
 const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL??process.env.DATABASE_URL});
 const first=randomUUID(),second=randomUUID(),subject=`henau-test-${randomUUID()}`;
 beforeAll(async()=>{
  await pool.query("INSERT INTO auth_user(id,name,email) VALUES($1,'Identity test',$2),($3,'Identity test 2',$4)",[first,`${first}@example.test`,second,`${second}@example.test`]);
  await pool.query("INSERT INTO auth_account(id,account_id,provider_id,user_id) VALUES($1,$2,'henau',$3)",[randomUUID(),subject,first]);
 });
 afterAll(async()=>{await pool.query('DELETE FROM auth_account WHERE user_id=ANY($1::text[])',[ [first,second] ]);await pool.query('DELETE FROM auth_user WHERE id=ANY($1::text[])',[[first,second]]);await pool.end();});
 it('rejects duplicate provider plus immutable subject across users',async()=>{
  await expect(pool.query("INSERT INTO auth_account(id,account_id,provider_id,user_id) VALUES($1,$2,'henau',$3)",[randomUUID(),subject,second])).rejects.toMatchObject({code:'23505'});
 });
});
