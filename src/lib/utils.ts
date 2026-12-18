import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatLkr(amount: number): string {
  return `LKR ${amount.toLocaleString('en-LK')}`;
}

export function generateIdempotencyKey(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export function getSessionKey(): string {
  if (typeof window === 'undefined') return 'ssr_session';
  const existing = window.sessionStorage.getItem('fs_booking_session_key');
  if (existing) return existing;
  const fresh = generateIdempotencyKey('sess');
  window.sessionStorage.setItem('fs_booking_session_key', fresh);
  return fresh;
}
