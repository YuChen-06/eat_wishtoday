import { Type, type Static, type TSchema } from 'typebox';
const Id = Type.String({ format: 'uuid' });
const Name = Type.String({ minLength: 1, maxLength: 200 });
const Instant = Type.String({ format: 'date-time' });
const DateOnly = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const Decimal = Type.String({ pattern: '^\\d{1,10}(\\.\\d{1,2})?$' });
const NullableInstant = Type.Union([Instant, Type.Null()]);
const object = <T extends Record<string, TSchema>>(properties: T, options: Record<string, unknown> = {}) => Type.Object(properties, { additionalProperties: false, ...options });
const page = <T extends TSchema>(item: T) => object({ items: Type.Array(item), nextCursor: Type.Union([Type.String(), Type.Null()]) });
export type AdminPage<T> = { items: T[]; nextCursor: string | null };

// Catalog
const SortOrder = Type.Integer({ minimum: -1000000, maximum: 1000000 });
export const PricingNoteSchema = Type.String({ minLength: 1, maxLength: 200, pattern: '^(?=.*\\S)[^\\u0000\\r\\n]+$', description: 'Variable-pricing display text, for example ¥1.48/50克. The whole-meal price is null.' });
const NullablePricingNote = Type.Union([PricingNoteSchema, Type.Null()]);
const OptionalFields = { sortOrder: Type.Optional(SortOrder), enabled: Type.Optional(Type.Boolean()), archived: Type.Optional(Type.Boolean()) };
const CampusList = Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { maxItems: 100 }));
const CampusFields = { address: Type.Optional(Type.String({ maxLength: 200 })), overview: Type.Optional(Type.String({ maxLength: 500 })), colleges: CampusList, majors: CampusList, guidance: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 500 }), { maxItems: 50 })) };
const CatalogFields = {
  campusId: Type.Optional(Id), canteenId: Type.Optional(Id), floorId: Type.Optional(Id), dishId: Type.Optional(Id), stallId: Type.Optional(Id),
  slug: Type.Optional(Name), name: Type.Optional(Name), label: Type.Optional(Name), canonicalKey: Type.Optional(Type.Union([Name, Type.Null()])), pricingMode: Type.Optional(Type.Union([Type.Literal('fixed'), Type.Literal('variable')])), pricingNote: Type.Optional(NullablePricingNote), ...CampusFields, ...OptionalFields,
};
export const AdminCatalogCreateSchema = Type.Object(CatalogFields, { additionalProperties: false, description: 'Allowed and required fields depend on the resource; application validation enforces resource-specific requirements.' });
export const AdminCatalogUpdateSchema = Type.Object({ slug: CatalogFields.slug, name: CatalogFields.name, label: CatalogFields.label, canonicalKey: CatalogFields.canonicalKey, pricingMode: CatalogFields.pricingMode, pricingNote: CatalogFields.pricingNote, ...CampusFields, ...OptionalFields }, { additionalProperties: false, minProperties: 1, description: 'Editable fields depend on the resource; parent identities cannot be changed.' });
export const AdminCatalogListQuerySchema = object({
  q: Type.Optional(Type.String({ maxLength: 100 })), enabled: Type.Optional(Type.Union([Type.Literal('true'), Type.Literal('false')])),
  archived: Type.Optional(Type.Union([Type.Literal('true'), Type.Literal('false')])), cursor: Type.Optional(Type.String({ maxLength: 2000 })), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  campusId: Type.Optional(Id), canteenId: Type.Optional(Id), floorId: Type.Optional(Id), stallId: Type.Optional(Id), dishId: Type.Optional(Id),
  sort: Type.Optional(Type.String({ maxLength: 64 })),
});
export const AdminResourceParamsSchema = object({ resource: Type.String() });
export const AdminResourceIdParamsSchema = object({ resource: Type.String(), id: Id });
export const AdminCampusSchema = object({ id: Id, slug: Name, name: Name, sortOrder: Type.Integer(), address: Type.String(), overview: Type.String(), colleges: Type.Array(Type.String()), majors: Type.Array(Type.String()), guidance: Type.Array(Type.String()), enabled: Type.Boolean(), archivedAt: NullableInstant, revision: Type.Integer() });
export const AdminCanteenSchema = object({ id: Id, campusId: Id, slug: Name, name: Name, sortOrder: Type.Integer(), enabled: Type.Boolean(), archivedAt: NullableInstant, revision: Type.Integer() });
export const AdminFloorSchema = object({ id: Id, canteenId: Id, label: Name, sortOrder: Type.Integer(), enabled: Type.Boolean(), archivedAt: NullableInstant, revision: Type.Integer() });
export const AdminStallSchema = object({ id: Id, floorId: Id, slug: Name, name: Name, sortOrder: Type.Integer(), enabled: Type.Boolean(), archivedAt: NullableInstant, revision: Type.Integer() });
export const AdminDishSchema = object({ id: Id, name: Name, canonicalKey: Type.Union([Name, Type.Null()]), enabled: Type.Boolean(), archivedAt: NullableInstant, revision: Type.Integer() });
export const AdminOfferingSchema = object({ id: Id, dishId: Id, stallId: Id, pricingMode: Type.Union([Type.Literal('fixed'), Type.Literal('variable')]), pricingNote: NullablePricingNote, enabled: Type.Boolean(), archivedAt: NullableInstant, revision: Type.Integer(), dishName: Type.String(), stallName: Type.String(), canteenName: Type.String(), campusId: Id, currentPrice: Type.Union([Decimal, Type.Null()]) });
export type AdminCampus = Static<typeof AdminCampusSchema>;
export type AdminCanteen = Static<typeof AdminCanteenSchema>;
export type AdminFloor = Static<typeof AdminFloorSchema>;
export type AdminStall = Static<typeof AdminStallSchema>;
export type AdminDish = Static<typeof AdminDishSchema>;
export type AdminOffering = Static<typeof AdminOfferingSchema>;
export const AdminCatalogItemSchema = Type.Union([AdminCampusSchema, AdminCanteenSchema, AdminFloorSchema, AdminStallSchema, AdminDishSchema, AdminOfferingSchema]);
export type AdminCatalogItem = Static<typeof AdminCatalogItemSchema>;
export const AdminCatalogPageSchema = page(AdminCatalogItemSchema);
export type AdminCatalogPage = Static<typeof AdminCatalogPageSchema>;
export const AdminEditHeadersSchema = Type.Object({ 'if-match': Type.Optional(Type.String({ maxLength: 64, description: 'Required for catalog edits; absence returns 428' })) }, { additionalProperties: true });
export const AdminCatalogBulkEditSchema = object({ items: Type.Array(object({ id: Id, revision: Type.Integer({ minimum: 1 }), changes: object({ enabled: Type.Optional(Type.Boolean()), archived: Type.Optional(Type.Boolean()), pricingMode: CatalogFields.pricingMode }, { minProperties: 1 }) }), { minItems: 1, maxItems: 100 }) });
export type AdminCatalogBulkEdit = Static<typeof AdminCatalogBulkEditSchema>;
export const AdminCatalogBulkEditResultSchema = object({ items: Type.Array(AdminCatalogItemSchema) });
export type AdminCatalogBulkEditResult = Static<typeof AdminCatalogBulkEditResultSchema>;
export const AdminMenuItemCreateSchema = object({ dishKey: Type.String({ pattern: '^[a-z0-9][a-z0-9._-]{0,79}$' }), dishName: Name, pricingMode: Type.Union([Type.Literal('fixed'), Type.Literal('variable')]), pricingNote: CatalogFields.pricingNote, price: Type.Optional(Decimal), enabled: Type.Optional(Type.Boolean()) });
export type AdminMenuItemCreate = Static<typeof AdminMenuItemCreateSchema>;
export const AdminMenuItemResultSchema = object({ dishId: Id, offeringId: Id, pricingMode: Type.String(), revision: Type.Integer() });
export type AdminMenuItemResult = Static<typeof AdminMenuItemResultSchema>;

// Offering availability
export const AdminOfferingParamsSchema = object({ offeringId: Id });
export const AdminAvailabilityQuerySchema = object({ cursor: Type.Optional(Type.String({ maxLength: 2000 })), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })) });
export const AdminPriceInputSchema = object({ amount: Decimal, currency: Type.String({ pattern: '^[A-Z]{3}$' }), validFrom: Instant, validUntil: Type.Optional(Instant) });
export const AdminPriceSchema = object({ id: Id, offeringId: Id, amount: Type.String(), currency: Type.String(), validFrom: Instant, validUntil: NullableInstant });
export type AdminPrice = Static<typeof AdminPriceSchema>;
export const AdminPricePageSchema = page(AdminPriceSchema);
export type AdminPricePage = Static<typeof AdminPricePageSchema>;
export const AdminOfferingScheduleInputSchema = object({ weekday: Type.Integer({ minimum: 0, maximum: 6 }), startMinute: Type.Integer({ minimum: 0, maximum: 1439 }), endMinute: Type.Integer({ minimum: 0, maximum: 1440 }), overnight: Type.Boolean() });
export const AdminOfferingScheduleChangeSchema = object({ effectiveDate: DateOnly, schedules: Type.Array(AdminOfferingScheduleInputSchema, { maxItems: 100 }) });
export const AdminOfferingScheduleSchema = object({ id: Id, weekday: Type.Integer({ minimum: 0, maximum: 6 }), startMinute: Type.Integer({ minimum: 0, maximum: 1439 }), endMinute: Type.Integer({ minimum: 0, maximum: 1440 }), overnight: Type.Boolean(), effectiveFrom: Type.Union([DateOnly, Type.Null()]), effectiveUntil: Type.Union([DateOnly, Type.Null()]) });
export type AdminOfferingSchedule = Static<typeof AdminOfferingScheduleSchema>;
export const AdminOfferingSchedulePageSchema = page(AdminOfferingScheduleSchema);
export type AdminOfferingSchedulePage = Static<typeof AdminOfferingSchedulePageSchema>;
export const AdminOfferingExceptionInputSchema = object({ localDate: DateOnly, startMinute: Type.Integer({ minimum: 0, maximum: 1439 }), endMinute: Type.Integer({ minimum: 1, maximum: 1440 }), kind: Type.Union([Type.Literal('open'), Type.Literal('closed')]) });
export const AdminOfferingExceptionSchema = Type.Intersect([AdminOfferingExceptionInputSchema, object({ id: Id })]);
export type AdminOfferingException = Static<typeof AdminOfferingExceptionSchema>;
export const AdminOfferingExceptionPageSchema = page(AdminOfferingExceptionSchema);
export type AdminOfferingExceptionPage = Static<typeof AdminOfferingExceptionPageSchema>;
export const AdminOfferingAvailabilitySchema = object({ prices: AdminPricePageSchema, schedules: AdminOfferingSchedulePageSchema, exceptions: AdminOfferingExceptionPageSchema });
export type AdminOfferingAvailability = Static<typeof AdminOfferingAvailabilitySchema>;

// Data quality and audit
export const AdminPageQuerySchema = object({ limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })), cursor: Type.Optional(Type.String({ maxLength: 2000 })) });
const QualityRule = Type.String({ maxLength: 80 });
export const AdminDataQualityIssueSchema = object({ rule: QualityRule, resourceType: Type.String(), resourceId: Id, label: Type.String(), reason: Type.String(), severity: Type.Union([Type.Literal('error'), Type.Literal('warning'), Type.Literal('info')]) });
export type AdminDataQualityIssue = Static<typeof AdminDataQualityIssueSchema>;
export const AdminDataQualityPageSchema = object({ items: Type.Array(AdminDataQualityIssueSchema), counts: Type.Record(QualityRule, Type.Integer({ minimum: 0 })), nextCursor: Type.Union([Type.String(), Type.Null()]) });
export type AdminDataQualityPage = Static<typeof AdminDataQualityPageSchema>;
export const AdminAuditQuerySchema = object({ limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })), cursor: Type.Optional(Type.String({ maxLength: 2000 })), fromDate: Type.Optional(Type.String({ format: 'date' })), toDate: Type.Optional(Type.String({ format: 'date' })), actorId: Type.Optional(Id), resourceType: Type.Optional(Type.String({ maxLength: 40 })), action: Type.Optional(Type.String({ maxLength: 40 })) });
export const AdminAuditEventSchema = object({ id: Id, occurredAt: Instant, actorId: Id, actorLabel: Type.String(), action: Type.String(), resourceType: Type.String(), resourceId: Id, requestId: Type.String(), metadata: Type.Record(Type.String(), Type.Unknown()) });
export type AdminAuditEvent = Static<typeof AdminAuditEventSchema>;
export const AdminAuditPageSchema = object({ timezone: Type.String(), items: Type.Array(AdminAuditEventSchema), nextCursor: Type.Union([Type.String(), Type.Null()]) });
export type AdminAuditPage = Static<typeof AdminAuditPageSchema>;

// Catalog CSV import
export const AdminCatalogCsvColumns = ['schemaVersion','campusName','canteenName','floorName','stallName','stallId','dishKey','dishName','pricingMode','price','currency','enabled','pricingNote'] as const;
export const AdminCatalogCsvFormat = `Current headers: ${AdminCatalogCsvColumns.join(',')}; schemaVersion must be 1. Omit the final pricingNote column to preserve existing variable-pricing notes. An empty cell clears the note. Only variable rows may include a note and their price cell must be empty.`;
export const AdminCatalogImportUploadSchema = Type.Any({ description: `Required multipart file part named file. ${AdminCatalogCsvFormat}` });
export const AdminCatalogImportSummarySchema = Type.Object({
  digest: Type.String({ pattern: '^[a-f0-9]{64}$' }), catalogRevision: Type.Integer(),
  counts: Type.Object({ create: Type.Integer(), update: Type.Integer(), unchanged: Type.Integer(), warning: Type.Integer(), error: Type.Integer() }),
  rows: Type.Array(Type.Object({ row: Type.Integer(), action: Type.String(), campusName: Type.String(), canteenName: Type.String(), floorName: Type.String(), stallName: Type.String(), stallId: Type.String(), dishKey: Type.String(), dishName: Type.String(), pricingMode: Type.String(), pricingNote: NullablePricingNote, offeringId: Type.Union([Type.String(), Type.Null()]), price: Type.String(), currency: Type.String(), errors: Type.Array(Type.Object({ field: Type.String(), reason: Type.String() })), warnings: Type.Array(Type.String()) })),
});
export type AdminCatalogImportSummary = Static<typeof AdminCatalogImportSummarySchema>;
export const AdminCatalogImportCommitHeadersSchema = Type.Object({ 'if-match': Type.String({ pattern: '^"[0-9]+"$' }), 'x-import-digest': Type.String({ pattern: '^[a-f0-9]{64}$' }) }, { additionalProperties: true });
export const AdminCatalogImportCommitResultSchema = Type.Object({ created: Type.Integer(), updated: Type.Integer(), unchanged: Type.Integer(), catalogRevision: Type.Integer() });
export type AdminCatalogImportCommitResult = Static<typeof AdminCatalogImportCommitResultSchema>;

// Submissions
export const AdminSubmissionKindSchema = Type.Union([Type.Literal('stall_wayfinding'), Type.Literal('offering_correction'), Type.Literal('product_feedback')]);
export const AdminSubmissionStatusSchema = Type.Union([Type.Literal('pending'), Type.Literal('accepted'), Type.Literal('rejected'), Type.Literal('withdrawn')]);
export const AdminSubmissionSchema = object({ id: Id, kind: AdminSubmissionKindSchema, status: AdminSubmissionStatusSchema, stallId: Type.Union([Id, Type.Null()]), offeringId: Type.Union([Id, Type.Null()]), message: Type.String(), mediaId: Type.Union([Id, Type.Null()]), resolutionReason: Type.Union([Type.String(), Type.Null()]), createdAt: Instant, updatedAt: Instant, resolvedAt: NullableInstant });
export type AdminSubmission = Static<typeof AdminSubmissionSchema>;
export const AdminSubmissionItemSchema = Type.Intersect([AdminSubmissionSchema, object({ submitterLabel: Type.String(), targetLabel: Type.Union([Type.String(), Type.Null()]) })]);
export type AdminSubmissionItem = Static<typeof AdminSubmissionItemSchema>;
export const AdminSubmissionsQuerySchema = object({ status: Type.Optional(Type.Union([Type.Literal('pending'), Type.Literal('accepted'), Type.Literal('rejected')])), kind: Type.Optional(AdminSubmissionKindSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })), cursor: Type.Optional(Type.String({ maxLength: 2000 })) });
export const AdminSubmissionsPageSchema = object({ items: Type.Array(AdminSubmissionItemSchema), nextCursor: Type.Union([Type.String(), Type.Null()]) });
export type AdminSubmissionsPage = Static<typeof AdminSubmissionsPageSchema>;
export const AdminSubmissionResolveSchema = object({ status: Type.Union([Type.Literal('accepted'), Type.Literal('rejected')]), reason: Type.Optional(Type.String({ maxLength: 500 })) });
export const AdminSubmissionMediaQuerySchema = object({ variant: Type.Optional(Type.Union([Type.Literal('full'), Type.Literal('thumb')])) });
export const AdminSubmissionParamsSchema = object({ id: Id });

// Announcements
export const announcementCtaPath = /^\/(?:explore|history|offerings\/[0-9a-f-]{36})$/i;
export const AdminAnnouncementParamsSchema = object({ id: Id });
export const AdminAnnouncementHeadersSchema = Type.Object({ 'if-match': Type.Optional(Type.String()) }, { additionalProperties: true });
export const AdminAnnouncementInputSchema = object({ campusId: Type.Union([Id, Type.Null()]), title: Type.String({ minLength: 1, maxLength: 100 }), message: Type.String({ minLength: 1, maxLength: 500 }), enabled: Type.Boolean(), dismissible: Type.Optional(Type.Boolean()), startsAt: Type.Union([Instant, Type.Null()]), endsAt: Type.Union([Instant, Type.Null()]), ctaLabel: Type.Union([Type.String({ minLength: 1, maxLength: 40 }), Type.Null()]), ctaPath: Type.Union([Type.String({ maxLength: 200, description: 'Public student route: /explore, /history or /offerings/{id}.' }), Type.Null()]) });
export type AdminAnnouncementInput = Static<typeof AdminAnnouncementInputSchema>;
export const AdminAnnouncementSchema = object({ id: Id, campusId: Type.Union([Id, Type.Null()]), title: Type.String(), message: Type.String(), enabled: Type.Boolean(), dismissible: Type.Boolean(), startsAt: NullableInstant, endsAt: NullableInstant, ctaLabel: Type.Union([Type.String(), Type.Null()]), ctaPath: Type.Union([Type.String(), Type.Null()]), revision: Type.Integer(), archivedAt: NullableInstant });
export type AdminAnnouncement = Static<typeof AdminAnnouncementSchema>;
export const AdminAnnouncementsQuerySchema = object({ limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })), cursor: Type.Optional(Type.String({ maxLength: 2000 })), archived: Type.Optional(Type.Union([Type.Literal('true'), Type.Literal('false')])) });
export const AdminAnnouncementsPageSchema = object({ items: Type.Array(AdminAnnouncementSchema), nextCursor: Type.Union([Type.String(), Type.Null()]) });
export type AdminAnnouncementsPage = Static<typeof AdminAnnouncementsPageSchema>;
