export type Resource = 'campuses' | 'canteens' | 'floors' | 'stalls' | 'dishes' | 'offerings';
export type Row = { id: string; revision: number; enabled: boolean; archivedAt: string | null; [key: string]: unknown };
export type CatalogPage = { items: Row[]; nextCursor: string | null };
export type Field = { key: string; label: string; kind?: 'text' | 'number' | 'parent' | 'choice' | 'textarea' | 'lines'; resource?: Resource; options?: { value: string; label: string }[]; hint?: string; listed?: boolean };
type Config = { label: string; fields: Field[] };

const pricingOptions = [{ value: 'fixed', label: '固定价格' }, { value: 'variable', label: '现场定价' }];

// `listed: false` keeps long text out of the table; it still appears in the editor.
export const configs: Record<Resource, Config> = {
  campuses: { label: '校区', fields: [{ key: 'name', label: '名称' }, { key: 'slug', label: '标识' }, { key: 'address', label: '地址', kind: 'textarea' }, { key: 'overview', label: '一句话介绍', kind: 'textarea', listed: false }, { key: 'colleges', label: '入驻学院', kind: 'lines', hint: '每行一个', listed: false }, { key: 'majors', label: '专业', kind: 'lines', hint: '每行一个', listed: false }, { key: 'guidance', label: '新生提示', kind: 'lines', hint: '每行一条', listed: false }, { key: 'sortOrder', label: '排序', kind: 'number' }] },
  canteens: { label: '食堂', fields: [{ key: 'name', label: '名称' }, { key: 'campusId', label: '校区', kind: 'parent', resource: 'campuses' }, { key: 'slug', label: '标识' }, { key: 'sortOrder', label: '排序', kind: 'number' }] },
  floors: { label: '楼层', fields: [{ key: 'label', label: '楼层' }, { key: 'canteenId', label: '食堂', kind: 'parent', resource: 'canteens' }, { key: 'sortOrder', label: '排序', kind: 'number' }] },
  stalls: { label: '窗口', fields: [{ key: 'name', label: '名称' }, { key: 'floorId', label: '楼层', kind: 'parent', resource: 'floors' }, { key: 'slug', label: '标识' }, { key: 'sortOrder', label: '排序', kind: 'number' }] },
  dishes: { label: '菜品', fields: [{ key: 'name', label: '名称' }, { key: 'canonicalKey', label: '菜品键' }] },
  offerings: { label: '供应项', fields: [{ key: 'dishId', label: '菜品', kind: 'parent', resource: 'dishes' }, { key: 'stallId', label: '窗口', kind: 'parent', resource: 'stalls' }, { key: 'pricingMode', label: '价格方式', kind: 'choice', options: pricingOptions }, { key: 'pricingNote', label: '计价说明', listed: false }] },
};
export const resources = Object.keys(configs) as Resource[];
export const isResource = (value: unknown): value is Resource => typeof value === 'string' && Object.hasOwn(configs, value);
export const rowLabel = (row: Row) => String(row.name ?? row.label ?? row.dishName ?? row.slug ?? row.id);
export const statusLabel = (row: Row) => row.archivedAt ? '已归档' : row.enabled ? '已启用' : '已停用';

export const auditActionName = (action: string) => ({ create: '新建', update: '编辑', archive: '归档', restore: '恢复', enable: '启用', disable: '停用', 'price.create': '新增价格', 'schedule.replace': '更新排班', 'exception.create': '新增例外', 'media.attach': '添加照片', 'media.update': '更新照片', 'media.detach': '移除照片', 'submission.accept': '采纳提交', 'submission.reject': '拒绝提交', 'announcement.create': '创建公告', 'announcement.update': '更新公告', 'announcement.archive': '归档公告' } as Record<string, string>)[action] ?? action;
export const auditResourceName = (kind: string) => ({ campus: '校区', canteen: '食堂', floor: '楼层', stall: '窗口', dish: '菜品', offering: '供应项', price: '价格', schedule: '排班', exception: '营业例外', media: '照片', submission: '用户提交', announcement: '公告' } as Record<string, string>)[kind] ?? kind;
export const resourceForIssue = (kind: string): Resource => ({ campus: 'campuses', canteen: 'canteens', floor: 'floors', stall: 'stalls', dish: 'dishes' } as Record<string, Resource>)[kind] ?? 'offerings';
