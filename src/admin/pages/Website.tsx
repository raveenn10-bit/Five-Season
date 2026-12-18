import { useEffect, useState } from 'react';
import { ExternalLink, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { api, useApi, useAction } from '../lib';
import { Button, Card, ErrorNote, Field, Input, PageHeader, SuccessNote, Tabs, Textarea } from '../ui';

/** Website CMS: edits are validated server-side and go live through the shared public API. */
export default function Website() {
  const q = useApi<any>(['cms'], '/admin/cms');
  const media = useApi<any>(['media'], '/admin/media');
  const [tab, setTab] = useState('brand');
  const [c, setC] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [uploadErr, setUploadErr] = useState<unknown>(null);
  useEffect(() => {
    if (q.data) setC(q.data.content.public ?? {});
  }, [q.data]);
  const save = useAction((patch: any) => api('/admin/cms/public', { method: 'PUT', body: patch }), [['cms']]);
  if (!c) return <PageHeader title="Website CMS" />;
  const vc = c.verifiedContact ?? {};
  const doSave = async (patch: any) => {
    setMsg(null);
    try {
      await save.mutateAsync(patch);
      setMsg('Published — the website updates within a minute');
    } catch {
      /* shown */
    }
  };
  const upload = async (file: File) => {
    setUploadErr(null);
    const fd = new FormData();
    fd.append('file', file);
    fd.append('visibility', 'public');
    const res = await fetch('/api/v1/admin/media', { method: 'POST', body: fd, credentials: 'include', headers: { 'X-CSRF-Token': (await api<any>('/auth/me')).csrf } });
    if (!res.ok) setUploadErr(new Error((await res.json().catch(() => ({}))).error ?? 'Upload failed'));
    media.refetch();
  };
  return (
    <div>
      <PageHeader title="Website CMS" subtitle="Change the public website without touching code." actions={<Button variant="outline" size="sm" onClick={() => window.open('/', '_blank')}><ExternalLink className="h-3.5 w-3.5" /> View site</Button>} />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'brand', label: 'Brand & hero' }, { value: 'contact', label: 'Contact & hours' }, { value: 'faq', label: 'FAQ' }, { value: 'policy', label: 'Policies & SEO' }, { value: 'media', label: 'Media library' }]} />
      <div className="mt-5 max-w-3xl space-y-4">
        {msg && <SuccessNote>{msg}</SuccessNote>}
        <ErrorNote error={save.error} />
        {tab === 'brand' && (
          <Card title="Headline & tagline">
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Hero headline (EN)"><Input value={c.heroHeadline?.en ?? ''} onChange={(e) => setC({ ...c, heroHeadline: { ...c.heroHeadline, en: e.target.value } })} /></Field>
                <Field label="Hero headline (සිංහල)"><Input value={c.heroHeadline?.si ?? ''} onChange={(e) => setC({ ...c, heroHeadline: { ...c.heroHeadline, si: e.target.value } })} /></Field>
                <Field label="Tagline (EN)"><Input value={c.tagline?.en ?? ''} onChange={(e) => setC({ ...c, tagline: { ...c.tagline, en: e.target.value } })} /></Field>
                <Field label="Tagline (සිංහල)"><Input value={c.tagline?.si ?? ''} onChange={(e) => setC({ ...c, tagline: { ...c.tagline, si: e.target.value } })} /></Field>
              </div>
              <Field label="Hero images (one URL per line, https:// or /media/…)"><Textarea rows={3} value={(c.heroImages ?? []).join('\n')} onChange={(e) => setC({ ...c, heroImages: e.target.value.split('\n').map((s: string) => s.trim()).filter(Boolean) })} /></Field>
              <Field label="Logo URL"><Input value={c.logoUrl ?? ''} onChange={(e) => setC({ ...c, logoUrl: e.target.value })} placeholder="/images/brand/logo-five-season.webp" /></Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Facebook"><Input value={c.social?.facebook ?? ''} onChange={(e) => setC({ ...c, social: { ...c.social, facebook: e.target.value } })} placeholder="https://facebook.com/…" /></Field>
                <Field label="Instagram"><Input value={c.social?.instagram ?? ''} onChange={(e) => setC({ ...c, social: { ...c.social, instagram: e.target.value } })} /></Field>
                <Field label="TikTok"><Input value={c.social?.tiktok ?? ''} onChange={(e) => setC({ ...c, social: { ...c.social, tiktok: e.target.value } })} /></Field>
              </div>
              <Button loading={save.isPending} onClick={() => doSave({ heroHeadline: c.heroHeadline, tagline: c.tagline, heroImages: c.heroImages ?? [], logoUrl: c.logoUrl ?? '', social: c.social ?? {} })}>Publish</Button>
            </div>
          </Card>
        )}
        {tab === 'contact' && (
          <Card title="Contact details">
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                {[['addressLine', 'Address'], ['servingArea', 'Serving area'], ['phoneDisplay', 'Phone (display)'], ['whatsappE164', 'WhatsApp (+94…)'], ['email', 'Email'], ['messengerHandle', 'Messenger'], ['googleMapsQuery', 'Google Maps search']].map(([k, label]) => (
                  <Field key={k} label={label}><Input value={vc[k] ?? ''} onChange={(e) => setC({ ...c, verifiedContact: { ...vc, [k]: e.target.value } })} /></Field>
                ))}
              </div>
              <Field label="Opening hours note"><Input value={c.openingHoursNote ?? ''} onChange={(e) => setC({ ...c, openingHoursNote: e.target.value })} /></Field>
              <p className="text-[11px] fs-muted">Bookable hours come from each stylist’s shifts (Team & Shifts).</p>
              <Button loading={save.isPending} onClick={() => doSave({ verifiedContact: c.verifiedContact, openingHoursNote: c.openingHoursNote })}>Publish</Button>
            </div>
          </Card>
        )}
        {tab === 'faq' && (
          <Card title="Frequently asked questions">
            <div className="space-y-4">
              {(c.faqs ?? []).map((f: any, i: number) => (
                <div key={f.id} className="space-y-2 rounded-xl border fs-line p-3">
                  <div className="flex justify-between"><span className="text-xs fs-muted">#{i + 1}</span><button onClick={() => setC({ ...c, faqs: c.faqs.filter((_: any, j: number) => j !== i) })} aria-label="Remove question"><Trash2 className="h-4 w-4 fs-muted hover:text-red-500" /></button></div>
                  <Input value={f.question.en} onChange={(e) => setC({ ...c, faqs: c.faqs.map((x: any, j: number) => (j === i ? { ...x, question: { ...x.question, en: e.target.value } } : x)) })} placeholder="Question (EN)" />
                  <Input value={f.question.si} onChange={(e) => setC({ ...c, faqs: c.faqs.map((x: any, j: number) => (j === i ? { ...x, question: { ...x.question, si: e.target.value } } : x)) })} placeholder="ප්‍රශ්නය (SI)" />
                  <Textarea rows={2} value={f.answer.en} onChange={(e) => setC({ ...c, faqs: c.faqs.map((x: any, j: number) => (j === i ? { ...x, answer: { ...x.answer, en: e.target.value } } : x)) })} placeholder="Answer (EN)" />
                  <Textarea rows={2} value={f.answer.si} onChange={(e) => setC({ ...c, faqs: c.faqs.map((x: any, j: number) => (j === i ? { ...x, answer: { ...x.answer, si: e.target.value } } : x)) })} placeholder="පිළිතුර (SI)" />
                </div>
              ))}
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setC({ ...c, faqs: [...(c.faqs ?? []), { id: `faq_${Date.now()}`, question: { en: '', si: '' }, answer: { en: '', si: '' } }] })}><Plus className="h-3.5 w-3.5" /> Add question</Button>
                <Button size="sm" loading={save.isPending} onClick={() => doSave({ faqs: c.faqs ?? [] })}>Publish FAQ</Button>
              </div>
            </div>
          </Card>
        )}
        {tab === 'policy' && (
          <Card title="Booking policy & SEO">
            <div className="space-y-3">
              <Field label="Booking & cancellation policy"><Textarea rows={6} value={c.bookingPolicy ?? ''} onChange={(e) => setC({ ...c, bookingPolicy: e.target.value })} /></Field>
              <Field label="SEO title (≤70)"><Input maxLength={70} value={c.seo?.title ?? ''} onChange={(e) => setC({ ...c, seo: { ...c.seo, title: e.target.value } })} /></Field>
              <Field label="SEO description (≤160)"><Textarea rows={2} maxLength={160} value={c.seo?.description ?? ''} onChange={(e) => setC({ ...c, seo: { ...c.seo, description: e.target.value } })} /></Field>
              <Button loading={save.isPending} onClick={() => doSave({ bookingPolicy: c.bookingPolicy ?? '', seo: c.seo ?? {} })}>Publish</Button>
            </div>
          </Card>
        )}
        {tab === 'media' && (
          <Card title="Media library (Cloudflare R2)">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed fs-line p-8 text-sm fs-muted hover:border-[var(--gold)]">
              <ImagePlus className="h-5 w-5" /> Upload JPG / PNG / WebP (max 5 MB)
              <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
            <div className="mt-3"><ErrorNote error={uploadErr ?? media.error} /></div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(media.data?.media ?? []).map((m: any) => (
                <button key={m.id} onClick={() => navigator.clipboard?.writeText(m.url)} className="overflow-hidden rounded-xl border fs-line text-left" title="Copy URL">
                  <img src={m.url} alt={m.label ?? ''} className="aspect-square w-full object-cover" loading="lazy" />
                  <p className="truncate p-2 text-[10px] fs-muted">{m.url}</p>
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
