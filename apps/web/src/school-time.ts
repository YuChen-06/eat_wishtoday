type Parts = { year: number; month: number; day: number; hour: number; minute: number };
type WallTimeResolution = { status: 'invalid' } | { status: 'nonexistent' } | { status: 'resolved'; instants: string[] };

function partsAt(value: Date, timezone: string): Parts {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, calendar: 'iso8601', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(item => item.type === type)?.value);
  return { year: part('year'), month: part('month'), day: part('day'), hour: part('hour'), minute: part('minute') };
}

function text(parts: Parts): string {
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}T${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

export function formatSchoolDateTime(value: Date, timezone: string): string {
  return text(partsAt(value, timezone));
}

export function formatMealMoment(value: string | Date, timezone?: string): string {
  return new Date(value).toLocaleString('zh-CN', { timeZone: timezone, month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function resolveSchoolDateTime(value: string, timezone: string): WallTimeResolution {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return { status: 'invalid' };
  const wanted: Parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]), hour: Number(match[4]), minute: Number(match[5]) };
  const wall = Date.UTC(wanted.year, wanted.month - 1, wanted.day, wanted.hour, wanted.minute);
  if (text({ year: new Date(wall).getUTCFullYear(), month: new Date(wall).getUTCMonth() + 1, day: new Date(wall).getUTCDate(), hour: new Date(wall).getUTCHours(), minute: new Date(wall).getUTCMinutes() }) !== value) return { status: 'invalid' };

  const offsets = new Set<number>();
  for (let hours = -36; hours <= 36; hours += 3) {
    const sample = wall + hours * 60 * 60 * 1000;
    const displayed = partsAt(new Date(sample), timezone);
    offsets.add(Math.round((Date.UTC(displayed.year, displayed.month - 1, displayed.day, displayed.hour, displayed.minute) - sample) / 60_000));
  }
  const instants = [...offsets]
    .map(offset => new Date(wall - offset * 60_000))
    .filter(instant => text(partsAt(instant, timezone)) === value)
    .sort((first, second) => first.getTime() - second.getTime())
    .map(instant => instant.toISOString());
  return instants.length ? { status: 'resolved', instants } : { status: 'nonexistent' };
}

export function utcOffsetLabel(instant: string, timezone: string): string {
  const local = partsAt(new Date(instant), timezone);
  const offset = Math.round((Date.parse(instant) - Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute)) / 60_000);
  const absolute = Math.abs(offset);
  return `UTC${offset <= 0 ? '+' : '-'}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
}
