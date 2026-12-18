import type { Env } from '../env';
import { newId, nowMs } from '../lib/db';
import { utcMsToColombo } from '../../../shared/domain/time';

/**
 * Google Calendar integration (OAuth 2.0, offline access). The salon database stays the source of truth:
 * calendar sync runs from the outbox, so Google being slow, disconnected or failing never blocks a booking.
 */
const SCOPES = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.freebusy', 'openid', 'email'];

export const calendarConfigured = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.TOKEN_ENC_KEY);

async function aesKey(env: Env) {
  const raw = Uint8Array.from(atob(env.TOKEN_ENC_KEY!), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptToken(env: Env, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), new TextEncoder().encode(plain));
  return `${btoa(String.fromCharCode(...iv))}.${btoa(String.fromCharCode(...new Uint8Array(ct)))}`;
}
async function decryptToken(env: Env, enc: string): Promise<string> {
  const [ivB, ctB] = enc.split('.');
  const iv = Uint8Array.from(atob(ivB), (c) => c.charCodeAt(0));
  const ct = Uint8Array.from(atob(ctB), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(env), ct));
}

export function authUrl(env: Env, state: string, redirectUri: string) {
  const p = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    scope: SCOPES.join(' '),
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export async function exchangeCode(env: Env, code: string, redirectUri: string) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  const tok = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number; id_token?: string };
  let email: string | null = null;
  if (tok.id_token) {
    try {
      email = JSON.parse(atob(tok.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email ?? null;
    } catch {
      email = null;
    }
  }
  return { ...tok, email };
}

interface Conn {
  id: string;
  tenant_id: string;
  staff_id: string | null;
  google_calendar_id: string;
  access_token_enc: string | null;
  refresh_token_enc: string | null;
  token_expires_at: number | null;
}

async function accessToken(env: Env, conn: Conn): Promise<string> {
  if (conn.access_token_enc && (conn.token_expires_at ?? 0) > nowMs() + 60_000) return decryptToken(env, conn.access_token_enc);
  if (!conn.refresh_token_enc) throw new Error('Calendar needs to be reconnected');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      refresh_token: await decryptToken(env, conn.refresh_token_enc),
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    await env.DB.prepare("UPDATE calendar_connections SET status = 'error', last_error = ? WHERE id = ?").bind(`Token refresh failed (${res.status})`, conn.id).run();
    throw new Error('Google token refresh failed');
  }
  const tok = (await res.json()) as { access_token: string; expires_in: number };
  await env.DB.prepare('UPDATE calendar_connections SET access_token_enc = ?, token_expires_at = ?, status = ? WHERE id = ?')
    .bind(await encryptToken(env, tok.access_token), nowMs() + tok.expires_in * 1000, 'connected', conn.id)
    .run();
  return tok.access_token;
}

async function gfetch(env: Env, conn: Conn, path: string, init: RequestInit = {}) {
  const token = await accessToken(env, conn);
  return fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
}

/** Outbox handler for calendar_upsert / calendar_delete. */
export async function syncCalendarJob(env: Env, tenantId: string, event: string, payload: Record<string, unknown>): Promise<'sent' | 'skipped'> {
  if (!calendarConfigured(env)) return 'skipped';
  const appointmentId = String(payload.appointmentId);
  const appt = await env.DB.prepare(
    `SELECT a.id, a.reference, a.status, a.start_at, a.end_at, a.primary_staff_id, s.display_name AS staff_name,
            (SELECT group_concat(service_name_snapshot, ', ') FROM appointment_items WHERE appointment_id = a.id) AS services
       FROM appointments a JOIN staff s ON s.id = a.primary_staff_id WHERE a.id = ? AND a.tenant_id = ?`
  )
    .bind(appointmentId, tenantId)
    .first<{ id: string; reference: string; status: string; start_at: number; end_at: number; primary_staff_id: string; staff_name: string; services: string }>();
  const conns = (
    await env.DB.prepare("SELECT * FROM calendar_connections WHERE tenant_id = ? AND status != 'disconnected' AND (staff_id IS NULL OR staff_id = ?)")
      .bind(tenantId, appt?.primary_staff_id ?? '')
      .all<Conn>()
  ).results;
  if (!conns.length) return 'skipped';

  for (const conn of conns) {
    const map = await env.DB.prepare('SELECT google_event_id FROM calendar_event_mappings WHERE appointment_id = ? AND connection_id = ?')
      .bind(appointmentId, conn.id)
      .first<{ google_event_id: string }>();
    const cal = encodeURIComponent(conn.google_calendar_id);
    const shouldDelete = event === 'calendar_delete' || !appt || ['cancelled', 'no_show'].includes(appt.status);
    if (shouldDelete) {
      if (map) {
        const res = await gfetch(env, conn, `/calendars/${cal}/events/${encodeURIComponent(map.google_event_id)}`, { method: 'DELETE' });
        if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`Google delete failed (${res.status})`);
        await env.DB.prepare('DELETE FROM calendar_event_mappings WHERE appointment_id = ? AND connection_id = ?').bind(appointmentId, conn.id).run();
      }
      continue;
    }
    // Minimal details only: no customer phone or personal notes leave the salon database.
    const body = JSON.stringify({
      summary: `${appt!.services} · ${appt!.staff_name}`,
      description: `Five Seasons booking ${appt!.reference}`,
      start: { dateTime: new Date(appt!.start_at).toISOString(), timeZone: 'Asia/Colombo' },
      end: { dateTime: new Date(appt!.end_at).toISOString(), timeZone: 'Asia/Colombo' },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
      extendedProperties: { private: { fiveSeasonsAppointmentId: appointmentId } },
    });
    const res = map
      ? await gfetch(env, conn, `/calendars/${cal}/events/${encodeURIComponent(map.google_event_id)}`, { method: 'PATCH', body })
      : await gfetch(env, conn, `/calendars/${cal}/events`, { method: 'POST', body });
    if (!res.ok) {
      await env.DB.prepare('UPDATE calendar_connections SET last_error = ? WHERE id = ?').bind(`Event sync failed (${res.status})`, conn.id).run();
      throw new Error(`Google event sync failed (${res.status})`);
    }
    const ev = (await res.json()) as { id: string };
    await env.DB.prepare(
      'INSERT INTO calendar_event_mappings (tenant_id, appointment_id, connection_id, google_event_id, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(appointment_id, connection_id) DO UPDATE SET google_event_id = excluded.google_event_id, updated_at = excluded.updated_at'
    )
      .bind(tenantId, appointmentId, conn.id, ev.id, nowMs())
      .run();
    await env.DB.prepare('UPDATE calendar_connections SET last_sync_at = ?, last_error = NULL WHERE id = ?').bind(nowMs(), conn.id).run();
  }
  return 'sent';
}

/** Imports free/busy windows (no titles or attendees) for staff calendars that opted in. */
export async function importBusyBlocks(env: Env) {
  if (!calendarConfigured(env)) return 0;
  const conns = (await env.DB.prepare("SELECT * FROM calendar_connections WHERE import_busy = 1 AND staff_id IS NOT NULL AND status = 'connected'").all<Conn>()).results;
  let count = 0;
  for (const conn of conns) {
    try {
      const timeMin = new Date(nowMs()).toISOString();
      const timeMax = new Date(nowMs() + 21 * 86_400_000).toISOString();
      const res = await gfetch(env, conn, '/freeBusy', { method: 'POST', body: JSON.stringify({ timeMin, timeMax, items: [{ id: conn.google_calendar_id }] }) });
      if (!res.ok) throw new Error(`freeBusy ${res.status}`);
      const fb = (await res.json()) as { calendars: Record<string, { busy: Array<{ start: string; end: string }> }> };
      const busy = fb.calendars[conn.google_calendar_id]?.busy ?? [];
      // Skip windows that are our own synced events.
      const ownEvents = (await env.DB.prepare('SELECT a.start_at, a.end_at FROM appointments a WHERE a.primary_staff_id = ? AND a.start_at >= ?').bind(conn.staff_id, nowMs()).all<{ start_at: number; end_at: number }>()).results;
      const stmts = [env.DB.prepare('DELETE FROM external_busy_blocks WHERE connection_id = ?').bind(conn.id)];
      for (const b of busy) {
        const s = Date.parse(b.start);
        const e = Date.parse(b.end);
        if (ownEvents.some((o) => o.start_at === s && o.end_at === e)) continue;
        stmts.push(
          env.DB.prepare('INSERT INTO external_busy_blocks (id, tenant_id, staff_id, connection_id, start_at, end_at, fetched_at) VALUES (?,?,?,?,?,?,?)').bind(newId('busy'), conn.tenant_id, conn.staff_id, conn.id, s, e, nowMs())
        );
        count++;
      }
      await env.DB.batch(stmts);
    } catch (err) {
      await env.DB.prepare('UPDATE calendar_connections SET last_error = ? WHERE id = ?').bind(err instanceof Error ? err.message : 'busy import failed', conn.id).run();
    }
  }
  return count;
}

/** RFC 5545 ICS file for customers ("Add to calendar"). */
export function buildIcs(a: { reference: string; startAt: number; endAt: number; summary: string; location: string }) {
  const fmt = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const local = utcMsToColombo(a.startAt);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Five Seasons//Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${a.reference}@fiveseasons`,
    `DTSTAMP:${fmt(Date.now())}`,
    `DTSTART:${fmt(a.startAt)}`,
    `DTEND:${fmt(a.endAt)}`,
    `SUMMARY:${a.summary.replace(/[,;]/g, ' ')}`,
    `LOCATION:${a.location.replace(/[,;]/g, ' ')}`,
    `DESCRIPTION:Booking ${a.reference} on ${local.date} ${local.time} (Asia/Colombo)`,
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    'DESCRIPTION:Five Seasons appointment',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}
