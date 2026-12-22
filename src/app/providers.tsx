'use client';

import { ReactNode } from 'react';
import { LanguageProvider } from '@/context/LanguageContext';
import { FavoritesProvider } from '@/context/FavoritesContext';
import { GeolocationProvider } from '@/context/GeolocationContext';
import { PWAClient } from '@/components/shared/PWAClient';
import { ResumeRefresh } from '@/components/shared/ResumeRefresh';
import { PullToRefresh } from '@/components/shared/PullToRefresh';

export function Providers({ children }: { children: ReactNode }) {
  return (
    <LanguageProvider>
      <FavoritesProvider>
        <GeolocationProvider>
          <PWAClient />
          <ResumeRefresh />
          <PullToRefresh />
          {children}
        </GeolocationProvider>
      </FavoritesProvider>
    </LanguageProvider>
  );
}
