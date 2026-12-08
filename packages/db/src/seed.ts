import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { createDb } from './index.js';
const tables=['schools','campuses','canteens','floors','stalls','dishes','offerings','offering_schedules','availability_exceptions','price_history','users','favorites','ratings','meal_logs','decision_events'] as const;
export type SeedFixture=Partial<Record<(typeof tables)[number] | 'schedules' | 'exceptions' | 'prices',Record<string,unknown>[]>>;
/** Insert deterministic synthetic facts. Existing IDs remain untouched; never truncate a development database. */
export async function seedFixture(pool:Pool,fixture:SeedFixture) {
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  for(const table of tables){
   const alias=table==='offering_schedules'?'schedules':table==='availability_exceptions'?'exceptions':table==='price_history'?'prices':table;
   const rows=fixture[table]??fixture[alias as keyof SeedFixture]??[];
   for(const row of rows){
    const keys=Object.keys(row);
    if(keys.some(key=>! /^[a-z][a-z0-9_]*$/.test(key)))throw new Error('Invalid fixture field');
    await client.query(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_,i)=>'$'+(i+1)).join(',')}) ON CONFLICT DO NOTHING`,keys.map(key=>typeof row[key]==='object'&&row[key]!==null?JSON.stringify(row[key]):row[key]));
   }
  }
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href){
 const url=process.env.DATABASE_URL;if(!url)throw new Error('DATABASE_URL is required');
 const explicitPath=process.argv[2]??process.env.FIXTURE_PATH;
 const paths=explicitPath?[explicitPath]:['fixtures/stage03.json','fixtures/preview-catalog.json'];
 const {pool}=createDb(url);try{for(const path of paths){const fixture=JSON.parse(await readFile(path,'utf8')) as SeedFixture;await seedFixture(pool,fixture);console.log(`Seeded fixture ${path}`);}}finally{await pool.end();}
}
