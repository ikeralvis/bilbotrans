'use client';

import useSWR, { mutate } from 'swr';
import { DEPARTED_AFTER_S, markReceived, useLive } from '@/lib/live';
import { saveLastGood } from '@/lib/metro/lastGood';
import type { EtStationLive } from './types';

/** Tras un refresco manual, durante unos segundos las peticiones saltan toda caché. */
let forceFreshAt = 0;
const FRESH_WINDOW_MS = 4_000;

const isLiveKey = (key: unknown) => typeof key === 'string' && key.startsWith('/api/euskotren/station/');

const fetcher = async <T,>(url: string): Promise<T> => {
    const fresh = Date.now() - forceFreshAt < FRESH_WINDOW_MS;
    const res = fresh ? await fetch(`${url}?fresh=${Date.now()}`, { cache: 'no-store' }) : await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as T;
    markReceived(url);
    saveLastGood(url, json);
    return json;
};

/** El GTFS-RT se refresca cada ~15 s: al montar, al volver a la pestaña y con el botón. Sin polling (como en Bilbobus). */
const LIVE = {
    dedupingInterval: 10_000,
    focusThrottleInterval: 20_000,
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
    keepPreviousData: true,
    errorRetryInterval: 8_000,
} as const;

/** Quita las salidas que ya han pasado y recalcula los minutos. */
const PRUNE = {
    apply: (d: EtStationLive, now: number): EtStationLive => ({
        ...d,
        arrivals: d.arrivals
            .filter((a) => a.time * 1000 >= now - DEPARTED_AFTER_S * 1000)
            .map((a) => ({ ...a, minutes: Math.max(0, Math.floor((a.time * 1000 - now) / 60_000)) })),
    }),
    count: (d: EtStationLive) => d.arrivals.length,
};

export function refreshEuskotrenLive() {
    forceFreshAt = Date.now();
    return mutate(isLiveKey);
}

export function useEtStation(id: string | null) {
    const key = id ? `/api/euskotren/station/${id}` : null;
    return useLive(key, useSWR<EtStationLive>(key, fetcher, LIVE), PRUNE);
}
