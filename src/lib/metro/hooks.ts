'use client';

import { useMemo, useSyncExternalStore } from 'react';
import useSWR, { mutate, useSWRConfig } from 'swr';
import { DEPARTED_AFTER_S, markReceived, useLive } from '@/lib/live';
import { secondsUntil } from './time';
import { LAST_GOOD_PREFIX, readLastGood, saveLastGood } from './lastGood';
import type { StationLive, RouteLive, ServiceStatus } from './client';
import type { IncidentsPayload } from './incidents';
import type { LineDiagramData, LineId } from './lines';

/** Instante del último refresco manual: durante unos segundos las peticiones en vivo saltan toda caché. */
let forceFreshAt = 0;
const FRESH_WINDOW_MS = 4_000;

const fetcher = async <T,>(url: string): Promise<T> => {
    const fresh = Date.now() - forceFreshAt < FRESH_WINDOW_MS && isLiveKey(url);
    const res = fresh
        ? await fetch(`${url}${url.includes('?') ? '&' : '?'}fresh=${Date.now()}`, { cache: 'no-store' })
        : await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as T;
    if (isLiveKey(url)) {
        markReceived(url);
        saveLastGood(url, json);
    }
    return json;
};

/**
 * Sin polling: se pide al montar, al volver a la pestaña (máx. 1 vez/30 s) y con el botón de actualizar.
 * Un único caché compartido por URL evita peticiones duplicadas entre home, favoritos y parada.
 */
const LIVE = {
    dedupingInterval: 10_000,
    focusThrottleInterval: 30_000,
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
    keepPreviousData: true,
    errorRetryInterval: 5_000,
} as const;

const isLiveKey = (key: unknown) =>
    typeof key === 'string' && (key.startsWith('/api/metro/station/') || key.startsWith('/api/metro/route'));

/** Quita los trenes que ya han salido y recalcula los minutos desde la hora prevista. */
function upcoming<T extends { time: string; minutes: number }>(trains: T[], now: number): T[] {
    return trains.flatMap((t) => {
        const secs = secondsUntil(t.time, now);
        if (Number.isNaN(secs)) return [t];
        if (secs < -DEPARTED_AFTER_S) return [];
        return [{ ...t, minutes: Math.max(0, Math.floor(secs / 60)) }];
    });
}

const PRUNE_STATION = {
    apply: (d: StationLive, now: number): StationLive => ({ ...d, groups: d.groups.map((g) => ({ ...g, trains: upcoming(g.trains, now) })) }),
    count: (d: StationLive) => d.groups.reduce((n, g) => n + g.trains.length, 0),
};
const PRUNE_ROUTE = {
    apply: (d: RouteLive, now: number): RouteLive => ({ ...d, trains: upcoming(d.trains, now) }),
    count: (d: RouteLive) => d.trains.length,
};

/** Revalida todos los datos en vivo visibles (botón de actualizar). */
export function refreshMetroLive() {
    forceFreshAt = Date.now();
    return mutate(isLiveKey);
}

/** Edad (ms) del dato en vivo más antiguo del caché para las estaciones dadas. */
export function useOldestFetchedAt(codes: string[]): number | undefined {
    const { cache } = useSWRConfig();
    let oldest: number | undefined;
    for (const c of codes) {
        const at = (cache.get(`/api/metro/station/${c}`)?.data as StationLive | undefined)?.fetchedAt;
        if (at && (oldest === undefined || at < oldest)) oldest = at;
    }
    return oldest;
}

/** `full`: varios trenes por sentido (vista de parada). Sin él, la ficha ligera de la home. */
export function useMetroStation(code: string | null, full = false) {
    const key = code ? `/api/metro/station/${code}${full ? '?full=1' : ''}` : null;
    return useLive(key, useSWR<StationLive>(key, fetcher, LIVE), PRUNE_STATION);
}

/** Último dato bueno guardado para esa URL. En el servidor y en la primera pintura es `null`. */
export function useLastGood<T>(key: string | null): { at: number; data: T } | null {
    // El texto crudo es el "snapshot" estable; se parsea solo cuando cambia.
    const raw = useSyncExternalStore(
        () => () => {},
        () => (key ? localStorage.getItem(LAST_GOOD_PREFIX + key) : null),
        () => null,
    );
    return useMemo(() => (key && raw ? readLastGood<T>(key) : null), [key, raw]);
}

const subscribeOnline = (cb: () => void) => {
    window.addEventListener('online', cb);
    window.addEventListener('offline', cb);
    return () => {
        window.removeEventListener('online', cb);
        window.removeEventListener('offline', cb);
    };
};

/** Estado de la conexión del dispositivo. */
export function useOnline() {
    return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

export function useMetroRoute(from: string | null, to: string | null) {
    const key = from && to ? `/api/metro/route?from=${from}&to=${to}` : null;
    return useLive(key, useSWR<RouteLive>(key, fetcher, LIVE), PRUNE_ROUTE);
}

export function useMetroStatus() {
    return useSWR<ServiceStatus>('/api/metro/status', fetcher, { revalidateOnFocus: true, focusThrottleInterval: 60_000, keepPreviousData: true });
}

/** Avisos oficiales (CMS). Cambian poco: se piden al abrir y al volver a la pestaña (máx. 1/5 min). */
export function useMetroIncidents() {
    return useSWR<IncidentsPayload>('/api/metro/incidents?lang=es', fetcher, {
        revalidateOnFocus: true,
        focusThrottleInterval: 300_000,
        keepPreviousData: true,
    });
}

/** Diagrama de línea (estaciones, zonas, incidencias). Cambia poco: se pide al abrir. */
export function useMetroLine(line: LineId) {
    return useSWR<LineDiagramData>(`/api/metro/line/${line}`, fetcher, { revalidateOnFocus: true, focusThrottleInterval: 60_000, keepPreviousData: true });
}
