import type {
  AvailabilityResponse,
  BookingHoldRequest,
  BookingHoldResponse,
  BookingRecord,
  CancelBookingRequest,
  CreateBookingInput,
  CustomerInvoice,
  CustomerProfile,
  LoyaltySummary,
  PricingQuoteResponse,
  PublicBusinessContent,
  RescheduleRequest,
  ServiceItem,
  StylistProfile,
} from '@shared/types/erp-contracts';
import { generateIdempotencyKey } from '@/lib/utils';

/**
 * Public website API client. Talks to the same Worker + D1 database as the ERP dashboard,
 * so online bookings, walk-ins and phone bookings all share one booking engine.
 * The old in-browser demo adapter is only used when VITE_USE_DEV_ADAPTER=true is set explicitly.
 */
const API_BASE = import.meta.env.VITE_API_BASE_URL || '';
export const IS_DEV_ADAPTER = import.meta.env.VITE_USE_DEV_ADAPTER === 'true';

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public details?: unknown) {
    super(message);
    this.name = 'ApiError';
  }
}
/** @deprecated kept for older imports */
export const ApiUnavailableError = ApiError;

let customerCsrf = '';
export const setCustomerCsrf = (token: string) => {
  customerCsrf = token;
};

async function request<T>(path: string, options: RequestInit = {}, retries = 2): Promise<T> {
  const safe = !options.method || options.method === 'GET';
  let last: unknown;
  for (let attempt = 0; attempt <= (safe ? retries : 0); attempt++) {
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        credentials: 'include',
        ...options,
        headers: { 'Content-Type': 'application/json', ...(customerCsrf && !safe ? { 'X-CSRF-Token': customerCsrf } : {}), ...(options.headers || {}) },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string; details?: unknown };
        throw new ApiError(body.error || `Request failed (${res.status})`, res.status, body.code, body.details);
      }
      return (await res.json()) as T;
    } catch (err) {
      last = err;
      if (err instanceof ApiError && err.status < 500) throw err;
      if (!safe || attempt === retries) break;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  if (last instanceof ApiError) throw last;
  throw new ApiError('The booking server is unreachable right now. Nothing was booked — please try again.', 0, 'network');
}

// Manage tokens are kept for this browser session so the confirmation page can load the booking.
const TOKENS_KEY = 'fs_manage_tokens';
function rememberToken(ref: string, token: string) {
  try {
    const m = JSON.parse(sessionStorage.getItem(TOKENS_KEY) || '{}');
    m[ref] = token;
    sessionStorage.setItem(TOKENS_KEY, JSON.stringify(m));
  } catch {
    /* storage unavailable */
  }
}
function recallToken(ref: string): string | undefined {
  try {
    return JSON.parse(sessionStorage.getItem(TOKENS_KEY) || '{}')[ref];
  } catch {
    return undefined;
  }
}

async function demo() {
  return (await import('./devDemoAdapter')).devDemoEngine;
}

export const erpApi = {
  async getPublicContent(): Promise<PublicBusinessContent & { heroHeadline?: { en: string; si: string }; turnstileSiteKey?: string | null }> {
    if (IS_DEV_ADAPTER) return (await demo()).getContent();
    return request('/api/v1/public/content');
  },
  async getServices(): Promise<ServiceItem[]> {
    if (IS_DEV_ADAPTER) return (await demo()).getServices();
    return (await request<{ services: ServiceItem[] }>('/api/v1/public/services')).services;
  },
  async getStylists(): Promise<StylistProfile[]> {
    if (IS_DEV_ADAPTER) return (await demo()).getStylists();
    return (await request<{ stylists: StylistProfile[] }>('/api/v1/public/stylists')).stylists;
  },
  async getPricing(serviceIds: string[], stylistId: string | 'any'): Promise<PricingQuoteResponse> {
    if (IS_DEV_ADAPTER) return (await demo()).getPricing(serviceIds, stylistId);
    return request(`/api/v1/public/pricing?${new URLSearchParams({ serviceIds: serviceIds.join(','), stylistId })}`);
  },
  async getAvailability(date: string, serviceIds: string[], stylistId: string | 'any', sessionKey?: string): Promise<AvailabilityResponse> {
    if (IS_DEV_ADAPTER) return (await demo()).getAvailability(date, serviceIds, stylistId, sessionKey);
    return request(`/api/v1/public/availability?${new URLSearchParams({ date, serviceIds: serviceIds.join(','), stylistId })}`, {}, 1);
  },
  async createBookingHold(req: BookingHoldRequest, idempotencyKey?: string): Promise<BookingHoldResponse> {
    const key = idempotencyKey || generateIdempotencyKey('hold');
    if (IS_DEV_ADAPTER) return (await demo()).createHold(req, key);
    return request('/api/v1/booking/holds', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(req) });
  },
  async releaseHold(holdId: string, sessionKey: string): Promise<void> {
    if (IS_DEV_ADAPTER) return;
    await request(`/api/v1/booking/holds/${encodeURIComponent(holdId)}?sessionKey=${encodeURIComponent(sessionKey)}`, { method: 'DELETE' }).catch(() => undefined);
  },
  async createBooking(input: CreateBookingInput & { turnstileToken?: string; marketingConsent?: boolean }, idempotencyKey?: string): Promise<BookingRecord> {
    const key = idempotencyKey || generateIdempotencyKey('bkg');
    if (IS_DEV_ADAPTER) return (await demo()).createBooking(input, key);
    const rec = await request<BookingRecord>('/api/v1/bookings', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(input) });
    if (rec.manageToken) rememberToken(rec.reference, rec.manageToken);
    return rec;
  },
  async getBookingByReference(reference: string, token?: string): Promise<BookingRecord | undefined> {
    if (IS_DEV_ADAPTER) return (await demo()).getBookingByReference(reference);
    const t = token || recallToken(reference) || '';
    return request(`/api/v1/bookings/${encodeURIComponent(reference)}${t ? `?token=${encodeURIComponent(t)}` : ''}`);
  },
  icsUrl(reference: string, token?: string) {
    const t = token || recallToken(reference) || '';
    return `${API_BASE}/api/v1/bookings/${encodeURIComponent(reference)}/ics${t ? `?token=${encodeURIComponent(t)}` : ''}`;
  },
  async rescheduleBooking(ref: string, req: RescheduleRequest & { sessionKey?: string }): Promise<BookingRecord> {
    if (IS_DEV_ADAPTER) return (await demo()).rescheduleBooking(ref, req);
    return request(`/api/v1/bookings/${encodeURIComponent(ref)}/reschedule`, { method: 'POST', headers: { 'Idempotency-Key': generateIdempotencyKey('resched') }, body: JSON.stringify(req) });
  },
  async cancelBooking(ref: string, req: CancelBookingRequest): Promise<BookingRecord> {
    if (IS_DEV_ADAPTER) return (await demo()).cancelBooking(ref, req);
    return request(`/api/v1/bookings/${encodeURIComponent(ref)}/cancel`, { method: 'POST', headers: { 'Idempotency-Key': generateIdempotencyKey('cancel') }, body: JSON.stringify(req) });
  },
  async joinWaitlist(input: { name: string; phone: string; serviceId?: string; stylistId?: string; preferredDate: string; notes?: string }) {
    return request<{ ok: boolean }>('/api/v1/public/waitlist', { method: 'POST', body: JSON.stringify(input) });
  },

  // Customer portal (session cookie + CSRF)
  async requestOtp(phone: string) {
    return request<{ challengeId: string; sentTo: string; devCode?: string }>('/api/v1/customer/auth/request-otp', { method: 'POST', body: JSON.stringify({ phone }) });
  },
  async verifyOtp(challengeId: string, code: string) {
    return request<{ ok: boolean; csrf: string }>('/api/v1/customer/auth/verify-otp', { method: 'POST', body: JSON.stringify({ challengeId, code }) });
  },
  async customerMe() {
    return request<{ profile: CustomerProfile; csrf: string }>('/api/v1/customer/me', {}, 0);
  },
  async customerLogout() {
    await request('/api/v1/customer/auth/logout', { method: 'POST' }).catch(() => undefined);
  },
  async getCustomerBookings(): Promise<BookingRecord[]> {
    if (IS_DEV_ADAPTER) return (await demo()).getCustomerBookings();
    return (await request<{ bookings: BookingRecord[] }>('/api/v1/customer/bookings')).bookings;
  },
  async getCustomerLoyalty(): Promise<LoyaltySummary> {
    if (IS_DEV_ADAPTER) return (await demo()).getCustomerLoyalty();
    return request('/api/v1/customer/loyalty');
  },
  async getCustomerInvoices(): Promise<CustomerInvoice[]> {
    if (IS_DEV_ADAPTER) return (await demo()).getCustomerInvoices();
    return (await request<{ invoices: CustomerInvoice[] }>('/api/v1/customer/invoices')).invoices;
  },
  async getCustomerProfile(): Promise<CustomerProfile> {
    if (IS_DEV_ADAPTER) return (await demo()).getCustomerProfile();
    return request('/api/v1/customer/profile');
  },
  async updateCustomerProfile(patch: Partial<CustomerProfile>): Promise<CustomerProfile> {
    if (IS_DEV_ADAPTER) return (await demo()).updateCustomerProfile(patch);
    return request('/api/v1/customer/profile', { method: 'PATCH', body: JSON.stringify(patch) });
  },
};
