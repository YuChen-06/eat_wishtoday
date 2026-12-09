import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { Type } from 'typebox';
import { Value } from 'typebox/value';
import { ProblemResponses, AdminCatalogImportUploadSchema, AdminCatalogImportSummarySchema, AdminCatalogImportCommitHeadersSchema, AdminCatalogImportCommitResultSchema, AdminCatalogCsvColumns, AdminCatalogCsvFormat, PricingNoteSchema, type AdminCatalogImportSummary } from '@eat/contracts';
import { failure, withTx, type Principal } from './commands.js';
import { recordAdminAudit } from './admin-audit.js';
import { allowed, grantExists, hasPermission, hasSchoolPermission } from './auth/permissions.js';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 500;
const CSV_COLUMNS = AdminCatalogCsvColumns;
const CSV_FORMAT = AdminCatalogCsvFormat;
type CatalogCsvRecord = Record<typeof CSV_COLUMNS[number], string | number>;
type CsvRow = { campusName:string;canteenName:string;floorName:string;stallName:string;stallId: string; dishKey: string; dishName: string; pricingMode:'fixed'|'variable'; pricingNote?: string; enabled: string; price: string; currency: string; csvRow?:number };
type PreviewRow = AdminCatalogImportSummary['rows'][number] & { action: 'create'|'update'|'unchanged'|'error'; enabled: boolean };
type PrincipalResolver = (request: any, reply: any) => Promise<Principal|null>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseCsv(bytes: Buffer): { digest: string; rows: CsvRow[] } {
  if (bytes.byteLength > MAX_FILE_BYTES) throw Object.assign(new Error('CSV 文件超过 2 MiB 限制'), { statusCode: 413, code: 'import_file_too_large' });
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const records = parse(text, { bom: true, columns: true, trim: true, skip_empty_lines: true, max_record_size: 16 * 1024 }) as Record<string,string>[];
  const headers=records.length?Object.keys(records[0]!):[];
  if (headers.join('\0') !== CSV_COLUMNS.join('\0') && headers.join('\0') !== CSV_COLUMNS.slice(0,-1).join('\0')) throw Object.assign(new Error('CSV 表头与当前菜单格式不一致'), { statusCode: 422, code: 'import_headers_invalid' });
  const restore=(value:string|undefined)=>value?.replace(/^'(?=[\s]*[=+\-@])/,'')??'';
  const rows:CsvRow[]=records.map(({schemaVersion,...row},index)=>{
    if(schemaVersion!=='1')throw Object.assign(new Error(`第 ${index+2} 行的 schemaVersion 必须为 1`),{statusCode:422,code:'import_version_mismatch'});
    const enabled = row.pricingNote === undefined && (row.enabled === '1' || row.enabled === '') ? String(row.enabled === '1') : row.enabled;
    return {...row,campusName:restore(row.campusName),canteenName:restore(row.canteenName),floorName:restore(row.floorName),stallName:restore(row.stallName),dishName:restore(row.dishName),pricingMode:row.pricingMode as 'fixed'|'variable',pricingNote:row.pricingNote?.replace(/^'(?='*\s*[=+\-@])/,'').trim(),enabled,csvRow:index+2} as CsvRow;
  }).filter(row=>row.dishKey!==''||row.dishName!=='');
  if (!rows.length) throw Object.assign(new Error('CSV 至少需要一行菜单数据'), { statusCode: 422, code: 'import_csv_empty' });
  if (rows.length > MAX_ROWS) throw Object.assign(new Error(`CSV 最多包含 ${MAX_ROWS} 行数据`), { statusCode: 413, code: 'import_too_many_rows' });
  return { digest: createHash('sha256').update(bytes).digest('hex'), rows };
}

function spreadsheetSafe(value: string): string {
  return /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function serializeCsv(rows: CatalogCsvRecord[]): string {
  return stringify([CSV_COLUMNS, ...rows.map(row => CSV_COLUMNS.map(column => {
    const value = row[column];
    if (column === 'pricingNote' && typeof value === 'string') return value.replace(/^('*)(?=\s*[=+\-@])/, "'$1");
    return typeof value === 'string' ? spreadsheetSafe(value) : value;
  }))]);
}

async function upload(request: any) {
  const part = await request.file();
  if (!part) throw Object.assign(new Error('请上传一个 CSV 文件'), { statusCode: 422, code: 'import_file_required' });
  const bytes = await part.toBuffer();
  if (part.file.truncated || bytes.byteLength > MAX_FILE_BYTES) throw Object.assign(new Error('CSV 文件超过 2 MiB 限制'), { statusCode: 413, code: 'import_file_too_large' });
  try { return parseCsv(bytes); }
  catch (error: any) {
    if (error.statusCode) throw error;
    throw Object.assign(new Error('CSV 内容无效或不是有效的 UTF-8'), { statusCode: 422, code: 'import_csv_invalid' });
  }
}

async function plan(db: pg.PoolClient, principal: Principal, file: ReturnType<typeof parseCsv>, lockGrants = false) {
  const input = file.rows;
  const revision = Number((await db.query('SELECT catalog_revision FROM schools WHERE id=$1 AND enabled AND archived_at IS NULL', [principal.schoolId])).rows[0]?.catalog_revision ?? -1);
  const schoolWideEdit = lockGrants
    ? await allowed(db, principal, 'catalog.edit', { campusId: null, canteenId: null, stallId: null })
    : await hasSchoolPermission(db, principal, 'catalog.edit');
  const uniqueStalls = [...new Set(input.map(row => row.stallId).filter(value => uuid.test(value)))];
  const stalls = uniqueStalls.length ? (await db.query(`SELECT st.id,st.name AS stall_name,f.label AS floor_name,cn.name AS canteen_name,ca.name AS campus_name,st.enabled AS stall_enabled,st.archived_at AS stall_archived,f.enabled AS floor_enabled,f.archived_at AS floor_archived,cn.enabled AS canteen_enabled,cn.archived_at AS canteen_archived,ca.enabled AS campus_enabled,ca.archived_at AS campus_archived,ca.id AS campus_id,cn.id AS canteen_id
    FROM stalls st JOIN floors f ON f.id=st.floor_id AND f.school_id=st.school_id JOIN canteens cn ON cn.id=f.canteen_id AND cn.school_id=f.school_id JOIN campuses ca ON ca.id=cn.campus_id AND ca.school_id=cn.school_id
    WHERE st.school_id=$1 AND st.id=ANY($2::uuid[]) AND ${grantExists({ user: '$3', school: '$1', permission: 'catalog.edit', scope: { campus: 'ca.id', canteen: 'cn.id', stall: 'st.id' } })}`, [principal.schoolId, uniqueStalls, principal.id])).rows : [];
  const stallMap = new Map(stalls.map((row: any) => [row.id, row]));
  const keys = [...new Set(input.map(row => row.dishKey).filter(value => /^[a-z0-9][a-z0-9._-]{0,79}$/.test(value)))];
  const dishes = keys.length ? (await db.query('SELECT id,canonical_key,name,enabled,archived_at FROM dishes WHERE school_id=$1 AND canonical_key=ANY($2::text[])', [principal.schoolId, keys])).rows : [];
  const dishMap = new Map(dishes.map((row: any) => [row.canonical_key, row]));
  const dishIds = dishes.map((row: any) => row.id);
  const importedOfferings = input.filter(row => dishMap.has(row.dishKey) && stallMap.has(row.stallId));
  const sharedDishIds = !schoolWideEdit && dishIds.length ? new Set((await db.query(`SELECT DISTINCT o.dish_id FROM offerings o
    WHERE o.school_id=$1 AND o.dish_id=ANY($2::uuid[]) AND NOT EXISTS (
      SELECT 1 FROM unnest($3::uuid[],$4::uuid[]) AS imported(dish_id,stall_id)
      WHERE imported.dish_id=o.dish_id AND imported.stall_id=o.stall_id
    )`, [principal.schoolId, dishIds, importedOfferings.map(row => dishMap.get(row.dishKey).id), importedOfferings.map(row => row.stallId)])).rows.map((row: any) => row.dish_id)) : new Set();
  const offerings = dishIds.length && uniqueStalls.length ? (await db.query('SELECT id,dish_id,stall_id,pricing_mode,pricing_note,enabled,archived_at FROM offerings WHERE school_id=$1 AND dish_id=ANY($2::uuid[]) AND stall_id=ANY($3::uuid[])', [principal.schoolId, dishIds, uniqueStalls])).rows : [];
  const offeringMap = new Map(offerings.map((row: any) => [`${row.stall_id}:${row.dish_id}`, row]));
  const prices = offerings.length ? (await db.query('SELECT DISTINCT ON(offering_id) offering_id,id,amount,currency FROM price_history WHERE offering_id=ANY($1::uuid[]) AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) ORDER BY offering_id,valid_from DESC', [offerings.map((row: any) => row.id)])).rows : [];
  const priceMap = new Map(prices.map((row: any) => [row.offering_id, row]));
  const futurePrices = offerings.length ? new Set((await db.query('SELECT DISTINCT offering_id FROM price_history WHERE offering_id=ANY($1::uuid[]) AND valid_from>now()', [offerings.map((row: any) => row.id)])).rows.map((row: any) => row.offering_id)) : new Set();
  const identities = new Set<string>();
  const keyNames = new Map<string, string>();
  const rows: PreviewRow[] = input.map((row, index) => {
    const errors: PreviewRow['errors'] = [];
    const rowNumber=row.csvRow??index+2;
    if (!uuid.test(row.stallId)) errors.push({ field: 'stallId', reason: '必须是有效的窗口 UUID' });
    const stall: any = stallMap.get(row.stallId);
    if (uuid.test(row.stallId) && !stall) errors.push({ field: 'stallId', reason: '窗口不存在或不在当前授权范围' });
    else if (stall && (!stall.stall_enabled || stall.stall_archived || !stall.floor_enabled || stall.floor_archived || !stall.canteen_enabled || stall.canteen_archived || !stall.campus_enabled || stall.campus_archived)) errors.push({ field: 'stallId', reason: '窗口所属目录已停用或归档' });
    if(stall&&[['campusName',stall.campus_name],['canteenName',stall.canteen_name],['floorName',stall.floor_name],['stallName',stall.stall_name]].some(([field,value])=>row[field as keyof CsvRow]!==value))errors.push({field:'stallId',reason:'校区、食堂、楼层或窗口名称与窗口 ID 不匹配'});
    if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(row.dishKey)) errors.push({ field: 'dishKey', reason: '使用 1–80 位小写字母、数字、点、下划线或连字符' });
    if (!row.dishName || row.dishName.length > 200) errors.push({ field: 'dishName', reason: '菜品名称必须为 1–200 个字符' });
    if (!['true', 'false'].includes(row.enabled)) errors.push({ field: 'enabled', reason: '只能填写 true 或 false' });
    if(row.pricingMode!=='fixed'&&row.pricingMode!=='variable')errors.push({field:'pricingMode',reason:'只能填写 fixed 或 variable'});
    if (row.price !== '' && !/^\d{1,10}(\.\d{1,2})?$/.test(row.price)) errors.push({ field: 'price', reason: '价格必须为非负数且最多两位小数' });
    if(row.pricingMode==='variable'&&row.price!=='')errors.push({field:'price',reason:'现场定价不得填写固定价格'});
    const noteValid = !row.pricingNote || Value.Check(PricingNoteSchema, row.pricingNote);
    if (!noteValid) errors.push({ field: 'pricingNote', reason: '计价说明须为 1–200 个字符的单行文本' });
    if (row.pricingNote && row.pricingMode !== 'variable') errors.push({ field: 'pricingNote', reason: '仅现场定价可填写计价说明' });
    if (!/^[A-Z]{3}$/.test(row.currency)) errors.push({ field: 'currency', reason: '必须填写 3 位大写货币代码' });
    const identity = `${row.stallId}:${row.dishKey}`;
    if (identities.has(identity)) errors.push({ field: 'stallId', reason: '同一窗口和菜品键在文件中重复' });
    identities.add(identity);
    const priorName = keyNames.get(row.dishKey);
    if (priorName !== undefined && priorName !== row.dishName) errors.push({ field: 'dishName', reason: '相同菜品键对应了不同名称' });
    else keyNames.set(row.dishKey, row.dishName);
    const dish: any = dishMap.get(row.dishKey);
    if (dish?.archived_at) errors.push({ field: 'dishKey', reason: '对应菜品已归档，需先在目录中恢复' });
    else if (dish && !dish.enabled) errors.push({ field: 'dishKey', reason: '对应菜品已停用，需先在目录中启用' });
    if (!schoolWideEdit && dish && dish.name !== row.dishName && sharedDishIds.has(dish.id)) errors.push({ field: 'dishName', reason: '菜品还关联导入范围外的窗口，需使用学校级授权统一修改' });
    const offering: any = dish && offeringMap.get(`${row.stallId}:${dish.id}`);
    if (offering?.archived_at) errors.push({ field: 'stallId', reason: '对应供应项已归档，需先在目录中恢复' });
    const currentPrice = offering && priceMap.get(offering.id);
    const pricingNote = row.pricingMode === 'variable' && noteValid
      ? (row.pricingNote ?? offering?.pricing_note) || null
      : null;
    const enabled = row.enabled === 'true';
    const priceChanged = row.price !== '' && (!currentPrice || currentPrice.amount !== Number(row.price).toFixed(2) || currentPrice.currency !== row.currency);
    const closesPrice = offering?.pricing_mode === 'fixed' && row.pricingMode === 'variable';
    if ((priceChanged || closesPrice) && offering && futurePrices.has(offering.id)) errors.push({ field: 'price', reason: '该供应项已有未来生效价格，请先调整价格计划' });
    const unchanged = !!dish && dish.name === row.dishName && !!offering && offering.pricing_mode===row.pricingMode && offering.pricing_note === pricingNote && offering.enabled === enabled && (row.pricingMode==='variable'||row.price === '' || currentPrice?.amount === Number(row.price).toFixed(2) && currentPrice?.currency === row.currency);
    const action = errors.length ? 'error' : !offering ? 'create' : unchanged ? 'unchanged' : 'update';
    return { row: rowNumber, action, campusName:row.campusName, canteenName:row.canteenName, floorName:row.floorName, stallName:row.stallName, stallId: row.stallId, dishKey: row.dishKey, dishName: row.dishName, pricingMode:row.pricingMode, pricingNote, offeringId: offering?.id ?? null, price: row.price, currency: row.currency, enabled, errors, warnings: enabled && row.pricingMode==='fixed'&&row.price === '' && !currentPrice ? ['固定价格供应项没有当前价格，将由数据质量检查提示'] : [] };
  });
  const counts = { create: 0, update: 0, unchanged: 0, warning: 0, error: 0 };
  for (const row of rows) { if (row.action === 'error') counts.error++; else counts[row.action]++; counts.warning += row.warnings.length; }
  const priceState = rows.map(({ offeringId }) => offeringId && [priceMap.get(offeringId) ?? null, futurePrices.has(offeringId)]);
  const digest = createHash('sha256').update(file.digest).update(JSON.stringify(priceState)).digest('hex');
  return { digest, revision, counts, rows, stalls: stallMap };
}

export function registerAdminCatalogImportRoutes(app: FastifyInstance, db: () => pg.Pool, user: PrincipalResolver) {
  const uploadPart = AdminCatalogImportUploadSchema;
  app.post('/api/v1/admin/catalog-import/preview', { schema: { description: `Upload the current menu CSV as multipart field file; max 2 MiB, 500 rows, 16 KiB per record. ${CSV_FORMAT}`, consumes: ['multipart/form-data'], body: uploadPart, response: { 200: AdminCatalogImportSummarySchema, ...ProblemResponses } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply); if (!principal) return;
    try {
      const file = await upload(request);
      const result = await withTx(db(), client => plan(client, principal, file), { isolation: 'REPEATABLE READ', readOnly: true });
      return { digest: result.digest, catalogRevision: result.revision, counts: result.counts, rows: result.rows };
    } catch (error: any) { if (error.statusCode) throw error; throw failure(422, error.code ?? 'import_invalid', 'CSV 无法解析'); }
  });

  app.post('/api/v1/admin/catalog-import/commit', { schema: { description: 'Re-upload the exact previewed CSV as multipart field file for explicit transactional commit.', consumes: ['multipart/form-data'], body: uploadPart, headers: AdminCatalogImportCommitHeadersSchema, response: { 200: AdminCatalogImportCommitResultSchema, ...ProblemResponses } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply); if (!principal) return;
    try {
      const file = await upload(request);
      return await withTx(db(), async (client) => {
        const school = await client.query('SELECT catalog_revision FROM schools WHERE id=$1 AND enabled AND archived_at IS NULL', [principal.schoolId]);
        const revision = Number(school.rows[0]?.catalog_revision ?? -1);
        const expected = Number(String(request.headers['if-match']).replaceAll('"', ''));
        if (revision !== expected) throw failure(412, 'revision_mismatch', '预览后目录发生变化，请重新预览');
        const preview = await plan(client, principal, file, true);
        const afterPlan = await client.query('SELECT catalog_revision FROM schools WHERE id=$1 AND enabled AND archived_at IS NULL', [principal.schoolId]);
        if (Number(afterPlan.rows[0]?.catalog_revision ?? -1) !== expected) throw failure(412, 'revision_mismatch', '预览后目录发生变化，请重新预览');
        if (preview.digest !== request.headers['x-import-digest']) throw failure(409, 'import_preview_stale', '文件或当前价格发生变化，请重新预览后再提交');
        if (preview.counts.error) throw failure(422, 'import_validation_failed', '请修复预览中的错误后重试');
        for (const [stallId, stall] of preview.stalls) {
          if (!await allowed(client, principal, 'catalog.edit', { campusId: stall.campus_id, canteenId: stall.canteen_id, stallId })) {
            throw failure(403, 'forbidden', '没有该目录范围的权限');
          }
        }
        let created = 0, updated = 0, unchanged = 0;
        const auditByStall = new Map<string, { resourceId:string; created:number; updated:number; unchanged:number; rows:number; pricingNotesChanged:number }>();
        for (const row of [...preview.rows].sort((a, b) => a.dishKey.localeCompare(b.dishKey) || a.stallId.localeCompare(b.stallId))) {
          const oldDish = await client.query('SELECT id,name,revision FROM dishes WHERE school_id=$1 AND canonical_key=$2 FOR UPDATE', [principal.schoolId, row.dishKey]);
          let dishId: string;
          if (!oldDish.rowCount) {
            dishId = (await client.query('INSERT INTO dishes(school_id,name,canonical_key) VALUES($1,$2,$3) RETURNING id', [principal.schoolId, row.dishName, row.dishKey])).rows[0].id;
          } else {
            dishId = oldDish.rows[0].id;
            if (oldDish.rows[0].name !== row.dishName) await client.query('UPDATE dishes SET name=$2,revision=revision+1 WHERE id=$1', [dishId, row.dishName]);
          }
          const offering = (await client.query('SELECT id,enabled,pricing_mode,pricing_note FROM offerings WHERE school_id=$1 AND dish_id=$2 AND stall_id=$3 FOR UPDATE', [principal.schoolId, dishId, row.stallId])).rows[0];
          const offeringId = offering?.id ?? (await client.query('INSERT INTO offerings(school_id,dish_id,stall_id,pricing_mode,pricing_note,enabled) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [principal.schoolId, dishId, row.stallId, row.pricingMode, row.pricingNote, row.enabled])).rows[0].id;
          const current = await client.query('SELECT id,amount,currency FROM price_history WHERE offering_id=$1 AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) ORDER BY valid_from DESC LIMIT 1 FOR UPDATE', [offeringId]);
          const priceChanged = row.pricingMode==='fixed'&&row.price !== '' && (!current.rowCount || String(current.rows[0].amount) !== Number(row.price).toFixed(2) || current.rows[0].currency !== row.currency);
          const closesPrice = offering?.pricing_mode === 'fixed' && row.pricingMode === 'variable';
          if ((priceChanged || closesPrice) && current.rowCount) await client.query('UPDATE price_history SET valid_until=now() WHERE id=$1', [current.rows[0].id]);
          if (priceChanged) await client.query('INSERT INTO price_history(offering_id,amount,currency,valid_from) VALUES($1,$2,$3,now())', [offeringId, row.price, row.currency]);
          const noteChanged = (offering?.pricing_note ?? null) !== row.pricingNote;
          if (offering && (priceChanged || noteChanged || offering.enabled !== row.enabled || offering.pricing_mode !== row.pricingMode)) {
            await client.query('UPDATE offerings SET enabled=$2,pricing_mode=$3,pricing_note=$4,revision=revision+1 WHERE id=$1', [offeringId, row.enabled,row.pricingMode,row.pricingNote]);
          }
          if (row.action === 'create') created++; else if (row.action === 'unchanged') unchanged++; else updated++;
          const batch = auditByStall.get(row.stallId) ?? { resourceId: offeringId, created: 0, updated: 0, unchanged: 0, rows: 0, pricingNotesChanged: 0 };
          if (row.action === 'create') batch.created++;
          else if (row.action === 'unchanged') batch.unchanged++;
          else batch.updated++;
          batch.rows++;
          if (noteChanged) batch.pricingNotesChanged++;
          auditByStall.set(row.stallId, batch);
        }
        const changes = created + updated;
        let nextRevision = revision;
        if (changes) {
          const bumped = await client.query('UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$1 AND catalog_revision=$2 AND enabled AND archived_at IS NULL RETURNING catalog_revision', [principal.schoolId, expected]);
          if (!bumped.rowCount) throw failure(412, 'revision_mismatch', '提交期间目录发生变化，请重新预览');
          nextRevision = Number(bumped.rows[0].catalog_revision);
          for (const [stallId, batch] of auditByStall) {
            if (!batch.created && !batch.updated) continue;
            const stall: any = preview.stalls.get(stallId);
            await recordAdminAudit(client, { schoolId: principal.schoolId, actorUserId: principal.id, action: batch.created ? 'create' : 'update', resourceType: 'offering', resourceId: batch.resourceId, campusId: stall.campus_id, canteenId: stall.canteen_id, stallId, requestId: request.id, metadata: { operation: 'catalog_csv_import', digest: file.digest, previewDigest: preview.digest, ...batch } });
          }
        }
        else {
          const currentRevision = await client.query('SELECT catalog_revision FROM schools WHERE id=$1 AND enabled AND archived_at IS NULL', [principal.schoolId]);
          if (Number(currentRevision.rows[0]?.catalog_revision ?? -1) !== expected) throw failure(412, 'revision_mismatch', '提交期间目录发生变化，请重新预览');
          nextRevision = expected;
        }
        return { created, updated, unchanged, catalogRevision: nextRevision };
      });
    } catch (error: any) {
      if (error.statusCode) throw error;
      const status = ['40P01', '40001', '23505', '23P01'].includes(error.code) ? 409 : 500;
      throw failure(status, status === 409 ? 'import_conflict' : error.code ?? 'internal_error', status >= 500 ? '事务失败，未提交任何目录变更' : '导入冲突，请重试');
    }
  });

  app.get('/api/v1/admin/catalog-import/template', { schema: { description: `Download the current school- and grant-scoped menu CSV template. ${CSV_FORMAT}`, response: { 200: Type.String(), ...ProblemResponses } } }, async(request:any,reply:any)=>{
    const principal=await user(request,reply);if(!principal)return;
    if(!await hasPermission(db(),principal,'catalog.read'))throw failure(403,'forbidden','需要目录读取权限');
    try {
      const result=await db().query(`SELECT ca.name AS campus_name,cn.name AS canteen_name,f.label AS floor_name,st.name AS stall_name,st.id
        FROM stalls st JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id
        WHERE st.school_id=$1 AND st.enabled AND st.archived_at IS NULL AND f.enabled AND f.archived_at IS NULL AND cn.enabled AND cn.archived_at IS NULL AND ca.enabled AND ca.archived_at IS NULL
        AND ${grantExists({ user: '$2', school: '$1', permission: 'catalog.read', scope: { campus: 'ca.id', canteen: 'cn.id', stall: 'st.id' } })}
        ORDER BY ca.name,cn.name,f.sort_order,f.label,st.name LIMIT 2001`,[principal.schoolId,principal.id]);
      if(result.rows.length>2000)throw failure(413,'template_too_large','当前模板最多支持 2000 个授权窗口');
      const rows:CatalogCsvRecord[]=result.rows.map((row:any)=>({schemaVersion:1,campusName:row.campus_name,canteenName:row.canteen_name,floorName:row.floor_name,stallName:row.stall_name,stallId:row.id,dishKey:'',dishName:'',pricingMode:'fixed',price:'',currency:'CNY',enabled:'true',pricingNote:''}));
      const csv=serializeCsv(rows);
      reply.header('Content-Type','text/csv; charset=utf-8').header('Content-Disposition','attachment; filename="campus-menu-template.csv"').header('Cache-Control','private, no-store');
      return reply.send(Buffer.from(`\uFEFF${csv}`,'utf8'));
    } catch (error: any) { if (error.statusCode) throw error; throw failure(500, 'template_failed', '菜单模板生成失败'); }
  });

  app.get('/api/v1/admin/catalog-import/export', { schema: { description: `Export the current school- and grant-scoped menu CSV. ${CSV_FORMAT}`, response: { 200: Type.String(), ...ProblemResponses } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply); if (!principal) return;
    if(!await hasPermission(db(),principal,'catalog.read'))throw failure(403,'forbidden','需要目录读取权限');
    try {
      const result = await db().query(`SELECT ca.name AS "campusName",cn.name AS "canteenName",f.label AS "floorName",st.name AS "stallName",st.id AS "stallId",d.canonical_key AS "dishKey",d.name AS "dishName",o.pricing_mode AS "pricingMode",o.pricing_note AS "pricingNote",o.enabled::text AS enabled,p.amount::text AS price,p.currency
        FROM offerings o JOIN dishes d ON d.id=o.dish_id AND d.school_id=o.school_id JOIN stalls st ON st.id=o.stall_id AND st.school_id=o.school_id
        JOIN floors f ON f.id=st.floor_id AND f.school_id=st.school_id JOIN canteens cn ON cn.id=f.canteen_id AND cn.school_id=f.school_id JOIN campuses ca ON ca.id=cn.campus_id AND ca.school_id=cn.school_id
        LEFT JOIN LATERAL(SELECT amount,currency FROM price_history WHERE offering_id=o.id AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) ORDER BY valid_from DESC LIMIT 1) p ON true
        WHERE o.school_id=$1 AND o.archived_at IS NULL AND d.archived_at IS NULL AND d.enabled AND st.archived_at IS NULL AND st.enabled AND f.archived_at IS NULL AND f.enabled AND cn.archived_at IS NULL AND cn.enabled AND ca.archived_at IS NULL AND ca.enabled AND d.canonical_key IS NOT NULL AND ${grantExists({ user: '$2', school: '$1', permission: 'catalog.read', scope: { campus: 'ca.id', canteen: 'cn.id', stall: 'st.id' } })}
        ORDER BY st.id,d.canonical_key LIMIT 2001`, [principal.schoolId, principal.id]);
      if (result.rows.length > 2000) throw failure(413, 'export_too_large', '当前 CSV 导出最多支持 2000 个供应项');
      const rows:CatalogCsvRecord[] = result.rows.map((row: any) => ({schemaVersion:1,campusName:row.campusName,canteenName:row.canteenName,floorName:row.floorName,stallName:row.stallName,stallId:row.stallId,dishKey:row.dishKey,dishName:row.dishName,pricingMode:row.pricingMode,price:row.pricingMode==='fixed'?row.price??'':'',currency:row.currency??'CNY',enabled:row.enabled,pricingNote:row.pricingNote??''}));
      const csv = serializeCsv(rows);
      reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="catalog.csv"').header('Cache-Control', 'private, no-store');
      return reply.send(Buffer.from(`\uFEFF${csv}`, 'utf8'));
    } catch (error: any) { if (error.statusCode) throw error; throw failure(500, 'export_failed', '目录导出失败'); }
  });
}
