import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { expect, it } from 'vitest';
import { isolatedDatabase } from '../../../scripts/isolated-database.mjs';

it('upgrades an existing catalog database with audit storage and permission',async()=>{
  await isolatedDatabase('admin_audit_upgrade',async(databaseUrl:string)=>{
    const pool=new pg.Pool({connectionString:databaseUrl});
    const work=await mkdtemp(join(tmpdir(),'eat-migration-'));
    try{
      const source=resolve('packages/db/migrations'),before=join(work,'before'),meta=join(before,'meta');
      await mkdir(meta,{recursive:true});
      const journal=JSON.parse(await readFile(join(source,'meta/_journal.json'),'utf8')) as {entries:{idx:number;tag:string}[];version:string;dialect:string};
      for(const entry of journal.entries.filter(item=>item.idx<9))await cp(join(source,`${entry.tag}.sql`),join(before,`${entry.tag}.sql`));
      await writeFile(join(meta,'_journal.json'),JSON.stringify({...journal,entries:journal.entries.filter(item=>item.idx<9)}));
      await migrate(drizzle(pool),{migrationsFolder:before});
      expect((await pool.query("SELECT to_regclass('public.admin_audit_events') AS relation")).rows[0].relation).toBeNull();
      await migrate(drizzle(pool),{migrationsFolder:source});
      expect((await pool.query("SELECT to_regclass('public.admin_audit_events') AS relation")).rows[0].relation).toBe('admin_audit_events');
      expect((await pool.query("SELECT p.code FROM permissions p JOIN role_permissions rp ON rp.permission_id=p.id JOIN roles r ON r.id=rp.role_id WHERE r.code='catalog_manager' AND p.code='catalog.audit.read'")).rowCount).toBe(1);
    }finally{await pool.end();await rm(work,{recursive:true,force:true});}
  });
});
