import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { appName } from '@/lib/instance';

export const metadata: Metadata = { title: `Me · ${appName}` };

export default function MeLayout({ children }: { children: ReactNode }) {
    return children;
}
