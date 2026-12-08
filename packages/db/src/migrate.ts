import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import { createDb } from './index.js';
const url=process.env.DATABASE_URL;
if(!url) throw new Error('DATABASE_URL is required; migrations never run against an implicit database.');
const {db,pool}=createDb(url);
try{await migrate(db,{migrationsFolder:fileURLToPath(new URL('../migrations',import.meta.url))});}finally{await pool.end();}
