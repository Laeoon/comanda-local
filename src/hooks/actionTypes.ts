import type { getEffectivePermissions } from '../types.ts';

export type ToastTone = 'success' | 'warn' | 'danger' | 'neutral';

export type ShowToastFn = (message: string, tone?: ToastTone, undoAction?: () => void) => void;

export type AppPermissions = ReturnType<typeof getEffectivePermissions>;
