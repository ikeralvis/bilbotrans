import { groupByDirection, lineOfDestination, neighborsBySide, SIDE_LABEL, type DirectionGroup, type RawTrain, type Side, type Train } from './direction';
import { getStation } from './catalog';
import type { LineDiagramData, LineId } from './lines';
import { plainText } from './incidents';

const BASE = 'https://api.metrobilbao.eus';
const TIMEOUT_MS = 6000;

/** `revalidate` 0 = dato en vivo: nunca de la Data Cache de Next, que pasado el plazo devuelve la respuesta vieja. */
async function getJson<T>(path: string, revalidate: number, fresh = false): Promise<T> {
    const res = await fetch(`${BASE}${path}`, {
        ...(fresh || revalidate === 0 ? { cache: 'no-store' as const } : { next: { revalidate } }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Metro API ${res.status} ${path}`);
    return (await res.json()) as T;
}

const CODE_RE = /^[A-Z]{3}$/;
export const isStationCode = (c: string) => CODE_RE.test(c);

/* ───────── Estación en vivo ───────── */

interface StationRaw {
    code: string;
    name: string;
    line: string[];
    issues?: Array<{ title?: string; description?: string; station?: { code?: string | null } }>;
    platforms?: {
        Platforms?: RawTrain[][];
        Entrances?: Array<{ id: number; name: string; message_es?: string }>;
    };
}

export interface StationLive {
    code: string;
    name: string;
    lines: string[];
    groups: DirectionGroup[];
    notices: string[];
    fetchedAt: number;
}

export async function fetchStationLive(code: string, lang = 'es', fresh = false): Promise<StationLive> {
    const raw = await getJson<StationRaw>(`/api/stations/${code}?lang=${lang}`, 0, fresh);
    // `platforms.Entrances[].message_*` es un rótulo de toda la red (repite el aviso de otras estaciones): se ignora.
    // Solo valen los avisos propios de esta estación.
    const notices = (raw.issues ?? [])
        .filter((i) => !i.station?.code || i.station.code.toUpperCase() === code.toUpperCase())
        .map((i) => plainText(i.description || i.title))
        .filter(Boolean);
    return {
        code: raw.code,
        name: raw.name,
        lines: raw.line ?? [],
        groups: groupByDirection(raw.platforms?.Platforms, code),
        notices,
        fetchedAt: Date.now(),
    };
}

/**
 * Estación con hasta `PER_SIDE_FULL` trenes por sentido. `/api/stations/{code}` solo da 2 por andén, pero
 * `/metro/real-time/{code}/{vecina}` da unos 8: se pide una vez por sentido (dos en una bifurcación).
 * Sin petición extra a la ficha: si fallan todas, entonces sí se vuelve a ella.
 */
const PER_SIDE_FULL = 6;

export async function fetchStationFull(code: string, lang = 'es', fresh = false): Promise<StationLive> {
    const neighbors = neighborsBySide(code);
    const jobs = (['inland', 'coast'] as Side[]).flatMap((side) =>
        neighbors[side].map(async (n) => {
            const raw = await getJson<RouteRaw>(`/metro/real-time/${code}/${n.code}`, 0, fresh);
            return raw.trains.map(
                (t): Train => ({
                    line: lineOfDestination(t.direction, n.lines),
                    destination: t.direction,
                    minutes: Math.max(0, t.estimated),
                    wagons: t.wagons,
                    time: t.time,
                    side,
                }),
            );
        }),
    );
    const results = await Promise.allSettled(jobs);
    if (results.every((r) => r.status === 'rejected')) return fetchStationLive(code, lang, fresh);

    const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    const known = getStation(code);
    return {
        code,
        name: known?.name ?? code,
        lines: known?.lines ?? [],
        notices: [],
        groups: (['inland', 'coast'] as Side[]).map((side) => ({
            side,
            label: SIDE_LABEL[side],
            trains: all.filter((t) => t.side === side).sort((a, b) => a.minutes - b.minutes).slice(0, PER_SIDE_FULL),
        })),
        fetchedAt: Date.now(),
    };
}

/* ───────── Trayecto en vivo ───────── */

interface RouteRaw {
    trains: Array<{ wagons: number; estimated: number; direction: string; time: string; timeRounded: string }>;
    messages?: unknown[];
    trip: { fromStation: { code: string; name: string }; toStation: { code: string; name: string }; duration: number; line: string; transfer: boolean };
    exits?: {
        origin?: Array<{ id: number; name: string; elevator: boolean; nocturnal: boolean }>;
        destiny?: Array<{ id: number; name: string; elevator: boolean; nocturnal: boolean }>;
    };
    co2Metro?: { diff?: string };
}

export interface RouteLive {
    from: { code: string; name: string };
    to: { code: string; name: string };
    line: string;
    duration: number;
    transfer: boolean;
    trains: Array<{ destination: string; minutes: number; wagons: number; time: string; clock: string }>;
    messages: string[];
    originExits: Array<{ id: number; name: string; elevator: boolean; nocturnal: boolean }>;
    destinationExits: Array<{ id: number; name: string; elevator: boolean; nocturnal: boolean }>;
    fetchedAt: number;
}

export async function fetchRouteLive(from: string, to: string, fresh = false): Promise<RouteLive> {
    const raw = await getJson<RouteRaw>(`/metro/real-time/${from}/${to}`, 0, fresh);
    return {
        from: raw.trip.fromStation,
        to: raw.trip.toStation,
        line: raw.trip.line,
        duration: raw.trip.duration,
        transfer: raw.trip.transfer,
        trains: raw.trains
            .map((t) => ({ destination: t.direction, minutes: Math.max(0, t.estimated), wagons: t.wagons, time: t.time, clock: t.timeRounded }))
            .sort((a, b) => a.minutes - b.minutes),
        messages: (raw.messages ?? []).map((m) => (typeof m === 'string' ? m : JSON.stringify(m))),
        originExits: raw.exits?.origin ?? [],
        destinationExits: raw.exits?.destiny ?? [],
        fetchedAt: Date.now(),
    };
}

/* ───────── Horario programado ───────── */

interface TimetableRaw {
    trips?: Record<
        string,
        Array<{
            originArrivalTime: string;
            originArrivalTimeRounder: string;
            destinyArrivalTime: string;
            destinyArrivalTimeRounder: string;
            transbordTrainGettingTime?: { date: string } | null;
            finalDestinyTime?: { date: string } | null;
        }>
    >;
    transfer?: boolean;
    time?: string;
}

export interface Timetable {
    transfer: boolean;
    duration: number | null;
    legs: Array<{ key: string; departures: Array<{ dep: string; arr: string; exact: string; arrExact: string; transferAt: string | null; transferExact: string | null; finalExact: string | null }> }>;
}

/** "2026-10-29 12:57:12.000000" → "12:57". */
const clock = (date?: string) => (date ? date.slice(11, 16) : null);

export async function fetchTimetable(from: string, to: string, fromTime: string, toTime: string, date: string, lang = 'es'): Promise<Timetable> {
    const raw = await getJson<TimetableRaw>(`/metro/obtain-schedule-of-trip/${from}/${to}/${fromTime}/${toTime}/${date}/${lang}`, 300);
    return {
        transfer: Boolean(raw.transfer),
        duration: raw.time ? Number(raw.time) : null,
        legs: Object.entries(raw.trips ?? {}).map(([key, list]) => ({
            key,
            departures: list.map((t) => ({
                dep: t.originArrivalTimeRounder,
                // Con transbordo, `destinyArrivalTimeRounder` trae la hora del cambio, no la llegada: la final está en `finalDestinyTime`.
                arr: clock(t.finalDestinyTime?.date) ?? t.destinyArrivalTimeRounder,
                exact: t.originArrivalTime,
                arrExact: t.destinyArrivalTime,
                transferAt: clock(t.transbordTrainGettingTime?.date),
                transferExact: t.transbordTrainGettingTime?.date?.slice(11, 19) ?? null,
                finalExact: t.finalDestinyTime?.date?.slice(11, 19) ?? null,
            })),
        })),
    };
}

/* ───────── Estado del servicio ───────── */

export interface ServiceStatus {
    blocked: boolean;
    lines: Record<string, { issues: Array<{ code: string; name: string }> }>;
    fetchedAt: number;
}

interface LineIssuesRaw {
    [zone: string]: { stations: Array<{ code: string; name: string; issues: unknown }> };
}

export async function fetchServiceStatus(): Promise<ServiceStatus> {
    const [maint, l1, l2] = await Promise.allSettled([
        getJson<{ isBlocked: boolean }>('/metro-is-in-maintenance', 60),
        getJson<LineIssuesRaw>('/metro/line-with-issues/L1/1', 60),
        getJson<LineIssuesRaw>('/metro/line-with-issues/L2/1', 60),
    ]);
    const issuesOf = (r: PromiseSettledResult<LineIssuesRaw>) =>
        r.status === 'fulfilled'
            ? Object.values(r.value)
                  .flatMap((z) => z.stations ?? [])
                  .filter((s) => s.issues)
                  .map((s) => ({ code: s.code, name: s.name }))
            : [];
    return {
        blocked: maint.status === 'fulfilled' ? Boolean(maint.value.isBlocked) : false,
        lines: { L1: { issues: issuesOf(l1) }, L2: { issues: issuesOf(l2) } },
        fetchedAt: Date.now(),
    };
}

/* ───────── Diagrama de línea ───────── */

interface LineIssuesFull {
    [section: string]: {
        zone: string;
        stations: Array<{ code: string; name: string; zone: string; weight: number; line: string; issues: unknown; timeToNextStation: number | null; connection: boolean }>;
    };
}

export async function fetchLineDiagram(line: LineId): Promise<LineDiagramData> {
    const raw = await getJson<LineIssuesFull>(`/metro/line-with-issues/${line.toLowerCase()}/1`, 60);
    const stations = Object.values(raw)
        .flatMap((sec) => sec.stations ?? [])
        .sort((a, b) => a.weight - b.weight)
        .map((s) => ({
            code: s.code,
            name: s.name.replace(/\s*\/\s*/g, '/'),
            zone: s.zone,
            trunk: s.line === 'T',
            issues: Boolean(s.issues),
            minToNext: s.timeToNextStation,
            connection: Boolean(s.connection),
        }));
    return { line, stations, fetchedAt: Date.now() };
}

/* ───────── Datos mínimos para widgets ───────── */

export interface WidgetStation {
    code: string;
    name: string;
    error: boolean;
    next: Array<{ side: Side; sideLabel: string; line: string; destination: string; minutes: number }>;
}

export const MAX_WIDGET_STATIONS = 6;

/** Códigos válidos y únicos, en el orden pedido. */
export function parseStationCodes(raw: string): string[] {
    return [...new Set(raw.split(/[,\-]/).map((c) => c.trim().toUpperCase()).filter(isStationCode))].slice(0, MAX_WIDGET_STATIONS);
}

/** Primer tren de cada sentido para varias estaciones; una estación caída no rompe el resto. */
export async function fetchWidgetStations(codes: string[]): Promise<WidgetStation[]> {
    const results = await Promise.allSettled(codes.map((c) => fetchStationLive(c)));
    return results.map((r, i) => {
        if (r.status !== 'fulfilled') return { code: codes[i], name: codes[i], next: [], error: true };
        const s = r.value;
        return {
            code: s.code,
            name: s.name,
            error: false,
            next: s.groups
                .filter((g) => g.trains.length > 0)
                .map((g) => ({ side: g.side, sideLabel: SIDE_LABEL[g.side], line: g.trains[0].line, destination: g.trains[0].destination, minutes: g.trains[0].minutes })),
        };
    });
}
