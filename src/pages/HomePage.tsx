import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useMotionValue, useScroll, useSpring, useTransform, useInView, animate, type Variants } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ArrowRight, ArrowUpRight, CalendarCheck, Clock, Crown, Gift, MapPin, MessageCircle, Phone, Scissors, ShieldCheck, Sparkles, Star, Zap } from 'lucide-react';
import { erpApi } from '@/lib/api/client';
import { useI18n } from '@/lib/i18n';
import { MagneticButton } from '@/components/motion/MagneticButton';
import { getSessionKey } from '@/lib/utils';

gsap.registerPlugin(ScrollTrigger);

const PALETTE = ['#6C5CE7', '#E8578A', '#0EA5A4', '#F59E0B', '#B8861B', '#3B82F6'];
const CATEGORY_COLOR: Record<string, string> = { haircut: '#6C5CE7', grooming: '#0EA5A4', styling: '#E8578A', coloring: '#F59E0B', skincare: '#10B981', nails: '#3B82F6' };
const todayColombo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(Date.now());
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const wordVariants: Variants = {
  hidden: { y: '110%', rotate: 6, opacity: 0 },
  show: (i: number) => ({ y: '0%', rotate: 0, opacity: 1, transition: { delay: 0.35 + i * 0.09, duration: 0.9, ease: [0.22, 1, 0.36, 1] } }),
};

const SplitHeadline: React.FC<{ text: string; className?: string; gradientWords?: number[] }> = ({ text, className, gradientWords = [] }) => (
  <h1 className={className} aria-label={text}>
    {text.split(' ').map((w, i) => (
      <span key={i} className="inline-block overflow-hidden pb-[0.08em] align-bottom" aria-hidden="true">
        <motion.span custom={i} variants={wordVariants} initial="hidden" animate="show" className={`inline-block pr-[0.22em] ${gradientWords.includes(i) ? 'fs-rainbow-text' : ''}`}>
          {w}
        </motion.span>
      </span>
    ))}
  </h1>
);

/** Soft animated colour mesh behind the hero. */
const ColorMesh: React.FC = () => (
  <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
    {[
      { c: '#6C5CE7', x: '8%', y: '12%', s: 520, d: 18 },
      { c: '#E8578A', x: '62%', y: '4%', s: 460, d: 22 },
      { c: '#0EA5A4', x: '70%', y: '58%', s: 420, d: 20 },
      { c: '#F59E0B', x: '18%', y: '62%', s: 380, d: 24 },
      { c: '#D4A017', x: '42%', y: '30%', s: 300, d: 16 },
    ].map((b, i) => (
      <motion.div
        key={i}
        className="absolute rounded-full opacity-[0.22] blur-[90px]"
        style={{ left: b.x, top: b.y, width: b.s, height: b.s, background: b.c }}
        animate={reduced() ? undefined : { x: [0, 60, -40, 0], y: [0, -50, 30, 0], scale: [1, 1.15, 0.95, 1] }}
        transition={{ duration: b.d, repeat: Infinity, ease: 'easeInOut' }}
      />
    ))}
    <div className="absolute inset-0 bg-[radial-gradient(rgba(23,21,31,0.06)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
  </div>
);

const ScissorDraw: React.FC = () => (
  <motion.svg viewBox="0 0 120 120" className="h-full w-full" fill="none" aria-hidden="true">
    {[
      'M30 90 C 45 70, 60 55, 95 22',
      'M30 30 C 45 50, 60 65, 95 98',
    ].map((d, i) => (
      <motion.path key={i} d={d} stroke="url(#fsGoldLine)" strokeWidth="2.2" strokeLinecap="round" initial={{ pathLength: 0 } as never} animate={{ pathLength: 1 } as never} transition={{ delay: 0.8 + i * 0.3, duration: 1.4, ease: 'easeInOut' }} />
    ))}
    {[[24, 96], [24, 24]].map(([cx, cy], i) => (
      <motion.circle key={i} cx={cx} cy={cy} r="11" stroke="url(#fsGoldLine)" strokeWidth="2.2" initial={{ pathLength: 0, opacity: 0 } as never} animate={{ pathLength: 1, opacity: 1 } as never} transition={{ delay: 1.6 + i * 0.2, duration: 0.9 }} />
    ))}
    <defs>
      <linearGradient id="fsGoldLine" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#6C5CE7" />
        <stop offset="50%" stopColor="#D4A017" />
        <stop offset="100%" stopColor="#E8578A" />
      </linearGradient>
    </defs>
  </motion.svg>
);

const CountTo: React.FC<{ to: number; suffix?: string }> = ({ to, suffix = '' }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-60px' });
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!inView) return;
    if (reduced()) return setV(to);
    const c = animate(0, to, { duration: 1.6, ease: [0.22, 1, 0.36, 1], onUpdate: (x) => setV(Math.round(x)) });
    return () => c.stop();
  }, [inView, to]);
  return <span ref={ref}>{v.toLocaleString()}{suffix}</span>;
};

/** 3D tilt card that follows the pointer. */
const TiltCard: React.FC<{ children: React.ReactNode; className?: string; color: string }> = ({ children, className, color }) => {
  const x = useMotionValue(0.5);
  const y = useMotionValue(0.5);
  const rx = useSpring(useTransform(y, [0, 1], [8, -8]), { stiffness: 200, damping: 18 });
  const ry = useSpring(useTransform(x, [0, 1], [-10, 10]), { stiffness: 200, damping: 18 });
  const glowX = useTransform(x, (v) => `${v * 100}%`);
  const glowY = useTransform(y, (v) => `${v * 100}%`);
  return (
    <motion.div
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - r.left) / r.width);
        y.set((e.clientY - r.top) / r.height);
      }}
      onPointerLeave={() => {
        x.set(0.5);
        y.set(0.5);
      }}
      style={{ rotateX: rx, rotateY: ry, transformPerspective: 900 }}
      className={`group relative ${className ?? ''}`}
    >
      <motion.div className="pointer-events-none absolute inset-0 z-10 rounded-[28px] opacity-0 transition-opacity duration-300 group-hover:opacity-100" style={{ background: useTransform([glowX, glowY], ([gx, gy]) => `radial-gradient(400px circle at ${gx} ${gy}, ${color}33, transparent 60%)`) }} />
      {children}
    </motion.div>
  );
};

const Reveal: React.FC<{ children: React.ReactNode; delay?: number; className?: string; y?: number }> = ({ children, delay = 0, className, y = 40 }) => (
  <motion.div initial={{ opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.85, delay, ease: [0.22, 1, 0.36, 1] }} className={className}>
    {children}
  </motion.div>
);

export const HomePage: React.FC = () => {
  const { t, lang } = useI18n();
  const { data: services = [] } = useQuery({ queryKey: ['services'], queryFn: erpApi.getServices });
  const { data: stylists = [] } = useQuery({ queryKey: ['stylists'], queryFn: erpApi.getStylists });
  const { data: content } = useQuery({ queryKey: ['content'], queryFn: erpApi.getPublicContent });
  const firstService = services.find((s) => s.slug === 'classic-haircut') ?? services[0];
  const { data: avail } = useQuery({
    queryKey: ['home-next-slot', firstService?.id],
    queryFn: () => erpApi.getAvailability(todayColombo(), [firstService!.id], 'any', getSessionKey()),
    enabled: Boolean(firstService),
    refetchInterval: 60_000,
  });
  const nextSlot = avail?.slots.find((s) => s.status === 'available');

  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] });
  const heroY = useTransform(scrollYProgress, [0, 1], [0, 160]);
  const heroScale = useTransform(scrollYProgress, [0, 1], [1, 0.92]);
  const heroOpacity = useTransform(scrollYProgress, [0, 0.8], [1, 0]);
  const crownRotate = useTransform(scrollYProgress, [0, 1], [0, 40]);

  const galleryRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reduced() || !galleryRef.current || !trackRef.current || window.innerWidth < 768) return;
    const ctx = gsap.context(() => {
      const track = trackRef.current!;
      gsap.to(track, {
        x: () => -(track.scrollWidth - window.innerWidth + 80),
        ease: 'none',
        scrollTrigger: { trigger: galleryRef.current, start: 'top top', end: () => `+=${track.scrollWidth}`, scrub: 0.8, pin: true, invalidateOnRefresh: true },
      });
    });
    return () => ctx.revert();
  }, [content]);

  const stepsRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: stepsProgress } = useScroll({ target: stepsRef, offset: ['start 80%', 'end 60%'] });
  const lineScale = useSpring(stepsProgress, { stiffness: 80, damping: 20 });

  const contact = content?.verifiedContact;
  const headline = content?.heroHeadline ? t(content.heroHeadline) : lang === 'si' ? 'කොණ්ඩා සහ රැවුල් ස්ටුඩියෝව' : 'Hair & Beard Studio';
  const featured = useMemo(() => [...services].sort((a, b) => Number(b.featured) - Number(a.featured)).slice(0, 6), [services]);
  const gallery = content?.gallery ?? [];
  const founder = stylists.find((s) => s.isVerifiedFounder) ?? stylists[0];

  return (
    <div className="overflow-x-clip bg-white text-ink">
      {/* ── HERO ─────────────────────────────────────────── */}
      <section ref={heroRef} className="relative flex min-h-[100svh] items-center overflow-hidden pt-28 pb-16">
        <ColorMesh />
        <motion.div style={{ y: heroY, scale: heroScale, opacity: heroOpacity }} className="relative z-10 mx-auto grid w-full max-w-7xl items-center gap-12 px-6 lg:grid-cols-[1.15fr_0.85fr] lg:px-10">
          <div>
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="mb-6 inline-flex items-center gap-2 rounded-full border border-black/5 bg-white/70 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.22em] text-ivory-muted shadow-sm backdrop-blur">
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span>
              Kuruduwatta · Akmeemana · Galle
            </motion.div>
            <SplitHeadline text={headline} gradientWords={[0, 2]} className="font-editorial text-[3.4rem] leading-[0.92] tracking-tight sm:text-7xl lg:text-[6.4rem]" />
            <SplitHeadline text={lang === 'si' ? 'සෘතු වලින් ඔබ්බට.' : 'Beyond Seasons.'} className="font-editorial text-4xl italic leading-tight text-ivory-muted sm:text-5xl lg:text-6xl" />
            <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.1, duration: 0.8 }} className="mt-6 max-w-xl text-base leading-relaxed text-ivory-muted sm:text-lg">
              {lang === 'si'
                ? 'Sachindra Sathsara විසින් — නිරවද්‍ය fade, රැවුල් හැඩගැන්වීම සහ නවීන විලාසිතා. සජීවී ලබාගත හැකි වේලාවන් සමඟ තත්පර 60කින් වෙන්කරන්න.'
                : 'Precision fades, sculpted beards and modern styling by Sachindra Sathsara. See live availability and lock your chair in under 60 seconds.'}
            </motion.p>
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.3, duration: 0.8 }} className="mt-9 flex flex-wrap items-center gap-4">
              <Link to="/book">
                <MagneticButton className="fs-rainbow-btn rounded-full px-8 py-4 text-xs font-bold uppercase tracking-[0.22em] text-white shadow-[0_18px_40px_-14px_rgba(108,92,231,0.7)]">
                  <span>{lang === 'si' ? 'දැන් වෙන්කරන්න' : 'Book your chair'}</span>
                  <ArrowRight className="h-4 w-4" />
                </MagneticButton>
              </Link>
              {contact && (
                <a href={`https://wa.me/${contact.whatsappE164.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white px-6 py-4 text-xs font-bold uppercase tracking-[0.2em] text-ink shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-400 hover:text-emerald-600">
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              )}
            </motion.div>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.6 }} className="mt-10 flex flex-wrap gap-6 text-sm text-ivory-muted">
              <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-lagoon" /> Instant confirmation</span>
              <span className="flex items-center gap-2"><Zap className="h-4 w-4 text-sunset" /> SMS reminders</span>
              <span className="flex items-center gap-2"><Gift className="h-4 w-4 text-rose-fs" /> Loyalty points</span>
            </motion.div>
          </div>

          <div className="relative mx-auto aspect-square w-full max-w-[440px]">
            <motion.div style={{ rotate: crownRotate }} className="absolute inset-0 rounded-full border border-dashed border-black/10" />
            <motion.div className="absolute inset-6 rounded-full" style={{ background: 'conic-gradient(from 0deg, #6C5CE7, #E8578A, #F59E0B, #0EA5A4, #6C5CE7)' }} animate={reduced() ? undefined : { rotate: 360 }} transition={{ duration: 18, repeat: Infinity, ease: 'linear' }} />
            <div className="absolute inset-[30px] rounded-full bg-white" />
            <motion.img
              src="/images/brand/logo-five-season.webp"
              alt="Salon FiveSeason by Sachindra Sathsara"
              className="absolute inset-[54px] h-[calc(100%-108px)] w-[calc(100%-108px)] rounded-full object-cover shadow-2xl"
              initial={{ scale: 0.6, opacity: 0, rotate: -20 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ delay: 0.4, duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
            />
            <div className="absolute -left-6 top-6 h-24 w-24 sm:-left-10"><ScissorDraw /></div>
            <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.4 }} className="absolute -right-2 top-10 rounded-2xl border border-black/5 bg-white/90 p-3.5 shadow-xl backdrop-blur sm:-right-8">
              <motion.div animate={reduced() ? undefined : { y: [0, -6, 0] }} transition={{ duration: 4, repeat: Infinity }}>
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-lagoon"><Clock className="h-3 w-3" /> Next free today</p>
                <p className="mt-1 font-editorial text-2xl">{nextSlot ? nextSlot.startTime : avail ? 'Fully booked' : '—'}</p>
              </motion.div>
            </motion.div>
            <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.6 }} className="absolute -left-2 bottom-8 rounded-2xl border border-black/5 bg-white/90 p-3.5 shadow-xl backdrop-blur sm:-left-10">
              <motion.div animate={reduced() ? undefined : { y: [0, 6, 0] }} transition={{ duration: 5, repeat: Infinity }} className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-iris to-rose-fs text-white"><Scissors className="h-5 w-5" /></span>
                <span><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-iris">Signature</p><p className="text-sm font-semibold">Textured Low Fade</p></span>
              </motion.div>
            </motion.div>
          </div>
        </motion.div>
        <motion.div className="absolute bottom-6 left-1/2 z-10 -translate-x-1/2 text-[10px] uppercase tracking-[0.3em] text-taupe" animate={{ y: [0, 8, 0] }} transition={{ duration: 2, repeat: Infinity }}>Scroll</motion.div>
      </section>

      {/* ── MARQUEE ───────────────────────────────────────── */}
      <section className="relative border-y border-black/5 bg-gradient-to-r from-[#f5f3ff] via-[#fff1f6] to-[#ecfeff] py-5" aria-label="Services">
        <div className="fs-marquee flex w-max gap-10 whitespace-nowrap">
          {[...Array(2)].flatMap((_, k) =>
            ['Textured Low Fade', 'Skin Fade', 'Beard Architecture', 'Hot Towel Shave', 'Hair Colour', 'Kids Cuts', 'Facial Ritual', 'Pedicure', 'Styling'].map((n, i) => (
              <span key={`${k}-${i}`} className="flex items-center gap-10 font-editorial text-2xl italic sm:text-3xl">
                {n}
                <span className="h-2.5 w-2.5 rotate-45 rounded-[2px]" style={{ background: PALETTE[i % PALETTE.length] }} />
              </span>
            ))
          )}
        </div>
      </section>

      {/* ── SIGNATURE ─────────────────────────────────────── */}
      <section className="mx-auto grid max-w-7xl items-center gap-14 px-6 py-24 lg:grid-cols-2 lg:px-10 lg:py-32">
        <Reveal className="relative">
          <motion.div initial={{ clipPath: 'inset(100% 0% 0% 0% round 32px)' }} whileInView={{ clipPath: 'inset(0% 0% 0% 0% round 32px)' }} viewport={{ once: true }} transition={{ duration: 1.3, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden rounded-[32px] shadow-2xl">
            <motion.img initial={{ scale: 1.25 }} whileInView={{ scale: 1 }} viewport={{ once: true }} transition={{ duration: 1.8, ease: [0.22, 1, 0.36, 1] }} src="/images/services/haircut/textured-low-fade-craft.webp" alt="Textured low fade haircut" className="aspect-[4/5] w-full object-cover" loading="lazy" />
          </motion.div>
          <div className="absolute -bottom-6 -right-4 rounded-2xl bg-white p-5 shadow-2xl sm:-right-8">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-sunset">From</p>
            <p className="font-editorial text-3xl">{services.find((s) => s.slug === 'textured-low-fade')?.priceLabel ?? 'Rs. —'}</p>
          </div>
        </Reveal>
        <div>
          <Reveal><p className="text-xs font-bold uppercase tracking-[0.3em] text-iris">The signature</p></Reveal>
          <Reveal delay={0.1}><h2 className="mt-4 font-editorial text-5xl leading-[1] sm:text-6xl">Clean low fade.<br /><span className="fs-rainbow-text">Natural texture.</span><br />Sharp finish.</h2></Reveal>
          <Reveal delay={0.2}><p className="mt-6 max-w-lg text-lg leading-relaxed text-ivory-muted">Our most-requested cut: a seamless low taper, scissor-worked texture on top and razor-clean detailing — finished with a hot towel.</p></Reveal>
          <Reveal delay={0.3}>
            <ul className="mt-8 grid gap-3 sm:grid-cols-2">
              {['Head-shape consultation', 'Precision clipper fade', 'Scissor texturising', 'Hot towel & styling'].map((x, i) => (
                <li key={x} className="flex items-center gap-3 rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
                  <span className="grid h-9 w-9 place-items-center rounded-xl text-sm font-bold text-white" style={{ background: PALETTE[i] }}>{i + 1}</span>
                  <span className="text-sm font-semibold">{x}</span>
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={0.4}><Link to="/book" className="group mt-10 inline-flex items-center gap-2 text-sm font-bold uppercase tracking-[0.2em] text-iris">Reserve this cut <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-1 group-hover:translate-x-1" /></Link></Reveal>
        </div>
      </section>

      {/* ── SERVICES ──────────────────────────────────────── */}
      <section className="relative bg-obsidian-soft py-24 lg:py-32">
        <div className="mx-auto max-w-7xl px-6 lg:px-10">
          <div className="mb-14 flex flex-wrap items-end justify-between gap-6">
            <div>
              <Reveal><p className="text-xs font-bold uppercase tracking-[0.3em] text-rose-fs">Services & prices</p></Reveal>
              <Reveal delay={0.1}><h2 className="mt-3 font-editorial text-5xl sm:text-6xl">Choose your ritual</h2></Reveal>
            </div>
            <Reveal delay={0.2}><Link to="/services" className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white px-6 py-3 text-xs font-bold uppercase tracking-[0.2em] shadow-sm hover:border-iris hover:text-iris">All services <ArrowRight className="h-4 w-4" /></Link></Reveal>
          </div>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((s, i) => {
              const color = CATEGORY_COLOR[s.category] ?? PALETTE[i % PALETTE.length];
              return (
                <Reveal key={s.id} delay={(i % 3) * 0.1}>
                  <TiltCard color={color}>
                    <Link to={`/services/${s.slug}`} className="block overflow-hidden rounded-[28px] border border-black/5 bg-white shadow-[0_20px_50px_-30px_rgba(23,21,31,0.35)]">
                      <div className="relative aspect-[4/3] overflow-hidden">
                        <img src={s.imageUrl} alt={t(s.name)} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
                        <span className="absolute left-4 top-4 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white shadow" style={{ background: color }}>{s.category}</span>
                      </div>
                      <div className="p-6" style={{ transform: 'translateZ(30px)' }}>
                        <h3 className="font-editorial text-2xl">{t(s.name)}</h3>
                        <p className="mt-2 line-clamp-2 text-sm text-ivory-muted">{t(s.shortDescription)}</p>
                        <div className="mt-5 flex items-center justify-between">
                          <span className="text-lg font-bold" style={{ color }}>{s.priceLabel}</span>
                          <span className="flex items-center gap-1 text-xs text-taupe"><Clock className="h-3.5 w-3.5" />{s.baseDurationMinutes} min</span>
                        </div>
                      </div>
                    </Link>
                  </TiltCard>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── HOW IT WORKS ──────────────────────────────────── */}
      <section ref={stepsRef} className="mx-auto max-w-7xl px-6 py-24 lg:px-10 lg:py-32">
        <Reveal><p className="text-center text-xs font-bold uppercase tracking-[0.3em] text-lagoon">Booking in 60 seconds</p></Reveal>
        <Reveal delay={0.1}><h2 className="mt-3 text-center font-editorial text-5xl sm:text-6xl">Your chair, guaranteed</h2></Reveal>
        <div className="relative mt-16 grid gap-10 md:grid-cols-4">
          <div className="absolute left-0 right-0 top-8 hidden h-1 rounded-full bg-black/5 md:block" />
          <motion.div style={{ scaleX: lineScale }} className="absolute left-0 right-0 top-8 hidden h-1 origin-left rounded-full bg-gradient-to-r from-iris via-rose-fs to-sunset md:block" />
          {[
            { icon: Sparkles, title: 'Pick a service', text: 'Every price and duration is live from the salon system.' },
            { icon: Crown, title: 'Choose your stylist', text: 'Or let us assign the first free expert.' },
            { icon: CalendarCheck, title: 'Hold a time', text: 'Your slot is locked for 5 minutes — no double booking, ever.' },
            { icon: MessageCircle, title: 'Get the SMS', text: 'Instant confirmation plus reminders 24h and 1h before.' },
          ].map((s, i) => (
            <Reveal key={s.title} delay={i * 0.15} className="relative text-center">
              <motion.div whileHover={{ rotate: 8, scale: 1.08 }} className="relative z-10 mx-auto grid h-16 w-16 place-items-center rounded-2xl text-white shadow-lg" style={{ background: PALETTE[i] }}>
                <s.icon className="h-7 w-7" />
              </motion.div>
              <h3 className="mt-6 font-editorial text-2xl">{s.title}</h3>
              <p className="mx-auto mt-2 max-w-[220px] text-sm text-ivory-muted">{s.text}</p>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── STATS ─────────────────────────────────────────── */}
      <section className="mx-auto max-w-7xl px-6 lg:px-10">
        <div className="grid overflow-hidden rounded-[32px] bg-ink text-white sm:grid-cols-2 lg:grid-cols-4">
          {[
            { v: services.length, s: '+', l: 'Services on the menu', c: '#A29BFE' },
            { v: 11, s: 'h', l: 'Open every day', c: '#FF8FB4' },
            { v: 60, s: 's', l: 'To book online', c: '#5EEAD4' },
            { v: 10, s: ' pts', l: '= Rs. 1 loyalty value', c: '#FCD34D' },
          ].map((x, i) => (
            <div key={x.l} className="relative border-white/10 p-8 sm:border-r last:border-r-0">
              <div className="absolute inset-x-8 top-0 h-1 rounded-b-full" style={{ background: x.c }} />
              <p className="font-editorial text-6xl" style={{ color: x.c }}><CountTo to={x.v} suffix={x.s} /></p>
              <p className="mt-2 text-sm text-white/70">{x.l}</p>
              {i === 0 && <span className="sr-only">services</span>}
            </div>
          ))}
        </div>
      </section>

      {/* ── FOUNDER ───────────────────────────────────────── */}
      {founder && (
        <section className="mx-auto grid max-w-7xl items-center gap-14 px-6 py-24 lg:grid-cols-[0.9fr_1.1fr] lg:px-10 lg:py-32">
          <Reveal className="relative order-2 lg:order-1">
            <p className="text-xs font-bold uppercase tracking-[0.3em] text-sunset">Meet the founder</p>
            <h2 className="mt-4 font-editorial text-5xl sm:text-6xl">{founder.name}</h2>
            <p className="mt-2 text-sm font-semibold uppercase tracking-[0.2em] text-iris">{t(founder.role)}</p>
            <p className="mt-6 text-lg leading-relaxed text-ivory-muted">{t(founder.bio)}</p>
            <div className="mt-8 flex flex-wrap gap-2">
              {founder.specialties.map((s, i) => <span key={s} className="rounded-full px-4 py-2 text-xs font-semibold text-white" style={{ background: PALETTE[i % PALETTE.length] }}>{s}</span>)}
            </div>
            <Link to={`/team/${founder.slug}`} className="mt-10 inline-flex items-center gap-2 text-sm font-bold uppercase tracking-[0.2em] text-ink hover:text-iris">Book with {founder.name.split(' ')[0]} <ArrowRight className="h-4 w-4" /></Link>
          </Reveal>
          <Reveal className="relative order-1 lg:order-2">
            <div className="absolute -inset-4 rounded-[40px] bg-gradient-to-br from-iris via-rose-fs to-sunset opacity-80 blur-2xl" />
            <img src={founder.avatarUrl} alt={founder.name} loading="lazy" className="relative aspect-[4/5] w-full rounded-[32px] object-cover shadow-2xl" />
          </Reveal>
        </section>
      )}

      {/* ── GALLERY (pinned horizontal scroll) ────────────── */}
      {gallery.length > 0 && (
        <section ref={galleryRef} className="relative overflow-hidden bg-gradient-to-b from-[#faf7ff] to-white py-20">
          <div className="mx-auto mb-10 max-w-7xl px-6 lg:px-10">
            <p className="text-xs font-bold uppercase tracking-[0.3em] text-iris">Gallery</p>
            <h2 className="mt-3 font-editorial text-5xl sm:text-6xl">The craft, up close</h2>
          </div>
          <div ref={trackRef} className="flex gap-6 overflow-x-auto px-6 pb-4 md:overflow-visible lg:px-10 no-scrollbar">
            {gallery.map((g, i) => (
              <figure key={g.id} className="group relative h-[58vh] min-h-[340px] w-[78vw] shrink-0 overflow-hidden rounded-[28px] shadow-xl sm:w-[46vw] lg:w-[32vw]">
                <img src={g.imageUrl} alt={g.title} loading="lazy" className="h-full w-full object-cover transition-transform duration-[1.2s] group-hover:scale-110" />
                <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-6 text-white">
                  <span className="mb-2 inline-block h-1 w-10 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                  <p className="font-editorial text-2xl">{g.title}</p>
                </figcaption>
              </figure>
            ))}
            <Link to="/gallery" className="grid h-[58vh] min-h-[340px] w-[60vw] shrink-0 place-items-center rounded-[28px] border-2 border-dashed border-iris/30 text-center sm:w-[30vw] lg:w-[22vw]">
              <span className="font-editorial text-3xl text-iris">See the full gallery <ArrowRight className="mx-auto mt-3 h-6 w-6" /></span>
            </Link>
          </div>
        </section>
      )}

      {/* ── LOYALTY ───────────────────────────────────────── */}
      <section className="mx-auto max-w-7xl px-6 py-24 lg:px-10">
        <Reveal>
          <div className="relative overflow-hidden rounded-[36px] bg-gradient-to-br from-iris via-[#a855f7] to-rose-fs p-10 text-white shadow-2xl sm:p-14">
            <motion.div className="absolute -right-20 -top-20 h-80 w-80 rounded-full bg-sunset/40 blur-3xl" animate={reduced() ? undefined : { scale: [1, 1.2, 1] }} transition={{ duration: 8, repeat: Infinity }} />
            <div className="relative grid items-center gap-10 lg:grid-cols-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.3em] text-white/80">Five Seasons Rewards</p>
                <h2 className="mt-3 font-editorial text-5xl leading-tight sm:text-6xl">Every visit earns.</h2>
                <p className="mt-4 max-w-md text-white/85">Earn 1 point for every Rs. 10 you spend and redeem at the counter — 10 points = Rs. 1. Check your balance anytime with your mobile number.</p>
                <Link to="/loyalty" className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] text-iris shadow-lg transition hover:-translate-y-0.5">Check my points <ArrowRight className="h-4 w-4" /></Link>
              </div>
              <motion.div whileHover={{ rotateY: 12, rotateX: -6 }} style={{ transformPerspective: 900 }} className="mx-auto w-full max-w-sm rounded-3xl border border-white/30 bg-white/15 p-7 backdrop-blur-xl">
                <div className="flex items-center justify-between"><span className="text-xs font-bold uppercase tracking-[0.25em]">Champagne tier</span><Crown className="h-6 w-6 text-sunset" /></div>
                <p className="mt-10 font-editorial text-5xl">4,500 <span className="text-lg">pts</span></p>
                <p className="text-sm text-white/80">Example · worth Rs. 450</p>
                <div className="mt-6 h-2 overflow-hidden rounded-full bg-white/20"><motion.div className="h-full rounded-full bg-gradient-to-r from-sunset to-white" initial={{ width: 0 }} whileInView={{ width: '62%' }} viewport={{ once: true }} transition={{ duration: 1.6, ease: [0.22, 1, 0.36, 1] }} /></div>
              </motion.div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* ── VISIT ─────────────────────────────────────────── */}
      <section className="mx-auto grid max-w-7xl gap-8 px-6 pb-28 lg:grid-cols-[0.9fr_1.1fr] lg:px-10">
        <Reveal className="rounded-[32px] border border-black/5 bg-obsidian-soft p-8 sm:p-10">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-lagoon">Visit us</p>
          <h2 className="mt-3 font-editorial text-5xl">Find the studio</h2>
          <ul className="mt-8 space-y-5 text-sm">
            <li className="flex gap-4"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-lagoon/10 text-lagoon"><MapPin className="h-5 w-5" /></span><span><b className="block">Address</b>{contact?.addressLine ?? 'Kuruduwatta, Akmeemana, Galle 80000'}</span></li>
            <li className="flex gap-4"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-iris/10 text-iris"><Phone className="h-5 w-5" /></span><span><b className="block">Call</b><a href="tel:0758337924" className="hover:text-iris">{contact?.phoneDisplay ?? '075 833 7924'}</a></span></li>
            <li className="flex gap-4"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-sunset/10 text-sunset"><Clock className="h-5 w-5" /></span><span><b className="block">Hours</b>{content?.openingHoursNote ?? 'Open daily'}</span></li>
            <li className="flex gap-4"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-rose-fs/10 text-rose-fs"><Star className="h-5 w-5" /></span><span><b className="block">Reviews</b>Rated by our clients on Facebook</span></li>
          </ul>
          <Link to="/book" className="fs-rainbow-btn mt-10 inline-flex items-center gap-2 rounded-full px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] text-white">Book now <ArrowRight className="h-4 w-4" /></Link>
        </Reveal>
        <Reveal delay={0.15} className="min-h-[380px] overflow-hidden rounded-[32px] border border-black/5 shadow-xl">
          <iframe title="Five Seasons on Google Maps" src={`https://www.google.com/maps?q=${encodeURIComponent(contact?.googleMapsQuery ?? 'Kuruduwatta, Akmeemana, Galle 80000, Sri Lanka')}&output=embed`} className="h-full min-h-[380px] w-full" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
        </Reveal>
      </section>
    </div>
  );
};

export default HomePage;
