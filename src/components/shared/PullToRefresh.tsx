'use client';

import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { refreshAllLive } from './ResumeRefresh';

/** Recorrido del dedo (px) a partir del cual, al soltar, se actualiza. */
const TRIGGER_PX = 90;
/** Tiempo mínimo girando: que se note que ha hecho algo. */
const MIN_SPIN_MS = 500;

/** El gesto no cuenta dentro de un mapa, un panel o una lista que aún puede subir. */
function blocked(target: EventTarget | null) {
    for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
        if (el.matches('[role="dialog"], .leaflet-container') || el.scrollTop > 0) return true;
    }
    return false;
}

/**
 * Deslizar hacia abajo desde arriba del todo para pedir datos nuevos. Solo en la app instalada:
 * en iOS no hay gesto nativo ahí, y en el navegador ya existe el suyo.
 */
export function PullToRefresh() {
    const [pull, setPull] = useState(0);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
        if (!standalone) return;

        let start: { x: number; y: number } | null = null;
        let distance = 0;
        let running = false;

        const onStart = (e: TouchEvent) => {
            const ok = !running && e.touches.length === 1 && window.scrollY <= 0 && !blocked(e.target);
            start = ok ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
            distance = 0;
        };
        const onMove = (e: TouchEvent) => {
            if (!start) return;
            const dy = e.touches[0].clientY - start.y;
            // Un gesto más horizontal que vertical es de un carrusel, no un tirón.
            if (distance === 0 && Math.abs(e.touches[0].clientX - start.x) > Math.abs(dy)) {
                start = null;
                return;
            }
            distance = Math.max(0, dy);
            setPull(distance);
        };
        const onEnd = async () => {
            const fire = start !== null && distance >= TRIGGER_PX;
            start = null;
            setPull(0);
            if (!fire) return;
            running = true;
            setBusy(true);
            await Promise.all([refreshAllLive(), new Promise((r) => setTimeout(r, MIN_SPIN_MS))]);
            running = false;
            setBusy(false);
        };
        const onCancel = () => {
            start = null;
            setPull(0);
        };

        window.addEventListener('touchstart', onStart, { passive: true });
        window.addEventListener('touchmove', onMove, { passive: true });
        window.addEventListener('touchend', onEnd);
        window.addEventListener('touchcancel', onCancel);
        return () => {
            window.removeEventListener('touchstart', onStart);
            window.removeEventListener('touchmove', onMove);
            window.removeEventListener('touchend', onEnd);
            window.removeEventListener('touchcancel', onCancel);
        };
    }, []);

    if (!busy && pull <= 0) return null;
    const progress = busy ? 1 : Math.min(1, pull / TRIGGER_PX);

    return (
        <div className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[1100] flex justify-center" role="status">
            <span
                className="mt-2 grid h-10 w-10 place-items-center rounded-full"
                style={{ background: 'var(--surface)', boxShadow: 'var(--shadow-card)', opacity: progress, transform: `translateY(${(progress - 1) * 24}px)` }}
            >
                <RefreshCw
                    className={`h-5 w-5 ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`}
                    style={{ color: progress >= 1 ? 'var(--accent-text)' : 'var(--ink-2)', transform: busy ? undefined : `rotate(${progress * 270}deg)` }}
                    aria-hidden
                />
                <span className="sr-only">{busy ? 'Actualizando' : 'Desliza para actualizar'}</span>
            </span>
        </div>
    );
}
