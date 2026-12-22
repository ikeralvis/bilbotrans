'use client';

import { useEffect, useRef, useState } from 'react';
import type { SWRResponse } from 'swr';

/**
 * Lo que comparten los datos en vivo de todas las redes: no enseñar como actual algo que ya estaba en memoria.
 * SWR pinta al instante lo que tiene cacheado y revalida después; con trenes eso se ve como «Ya» y, dos segundos
 * más tarde, «4 min».
 */

/** Antigüedad máxima de lo que se enseña al abrir una pantalla o al volver a la app. */
const MAX_CARRIED_MS = 30_000;
const TICK_MS = 5_000;

/** Cuándo llegó al móvil la última respuesta de cada URL. */
const receivedAt = new Map<string, number>();
export const markReceived = (url: string) => void receivedAt.set(url, Date.now());

/** Reloj de la pantalla: `since` es cuándo se abrió (o se volvió a ella) y `now` avanza solo. */
function useScreenClock() {
    const [clock, setClock] = useState(() => {
        const t = Date.now();
        return { since: t, now: t };
    });
    useEffect(() => {
        const tick = () => setClock((c) => ({ since: c.since, now: Date.now() }));
        const onVisible = () => {
            if (document.visibilityState !== 'visible') return;
            const t = Date.now();
            setClock({ since: t, now: t });
        };
        const id = setInterval(tick, TICK_MS);
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearInterval(id);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, []);
    return clock;
}

/**
 * Envuelve una respuesta de SWR:
 * - lo recibido más de 30 s antes de abrir la pantalla cuenta como «cargando» hasta que llega el dato nuevo
 *   (si la petición falla se enseña igualmente, con su aviso de error);
 * - `prune` quita los trenes que ya han salido; si no queda ninguno, se pide dato nuevo.
 */
export function useLive<T>(key: string | null, swr: SWRResponse<T>, prune?: { apply: (data: T, now: number) => T; count: (data: T) => number }) {
    const { since, now } = useScreenClock();
    const { data, error, isValidating, isLoading, mutate } = swr;

    const expired = Boolean(key && data && !error && (receivedAt.get(key) ?? 0) < since - MAX_CARRIED_MS);
    const current = data && prune ? prune.apply(data, now) : data;
    const emptied = Boolean(data && current && prune && prune.count(data) > 0 && prune.count(current) === 0);

    // Si nadie más lo está pidiendo, se pide aquí (como mucho una vez cada 10 s).
    const askedAt = useRef(0);
    useEffect(() => {
        if (!(expired || emptied) || isValidating) return;
        const id = setTimeout(() => {
            if (Date.now() - askedAt.current < 10_000) return;
            askedAt.current = Date.now();
            void mutate();
        }, 500);
        return () => clearTimeout(id);
    }, [expired, emptied, isValidating, mutate]);

    return { data: expired ? undefined : current, error, isValidating, isLoading: isLoading || expired, mutate };
}

/** Margen tras la hora prevista antes de dar un tren por salido. */
export const DEPARTED_AFTER_S = 30;
