import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { appName } from '@/lib/instance';

export const metadata: Metadata = { title: `Make · ${appName}` };

export default function MakeLayout({ children }: { children: ReactNode }) {
    return children;
}
