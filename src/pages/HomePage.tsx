import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useScroll, useSpring, useTransform } from 'framer-motion';
import '@/styles/cinematic.css';

const WA = 'https://wa.me/94758337924';
const A = '/salon';

const NAV = [
  ['home', 'Home'],
  ['about', 'About'],
  ['services', 'Services'],
  ['gallery', 'Gallery'],
  ['video-gallery', 'Videos'],
  ['pricing', 'Pricing'],
] as const;

const SERVICES = [
  { icon: '✂', name: 'Classic Haircut & Styling', text: 'Tailored consultation followed by a professional wash, custom cut, and styled with premium wax.', price: 'LKR 1,500+' },
  { icon: '🧔', name: 'Premium Beard Sculpting', text: 'Detailed beard trimming, hot towel therapy, and line shaping finished with nourishing beard oils.', price: 'LKR 1,000+' },
  { icon: '🎨', name: 'Modern Hair Coloring', text: 'From natural grey coverage to vibrant high-end highlights, tailored to match your personal vibe.', price: 'LKR 4,500+' },
  { icon: '✨', name: 'Luxury Facial & Spa', text: 'Revitalizing skin facial utilizing organic scrubs, deep cleansing clay masks, and face massage.', price: 'LKR 3,500+' },
  { icon: '💧', name: 'Keratin Smooth Treatment', text: 'Advanced hair treatment that eliminates frizz, adds deep gloss, and makes hair perfectly smooth.', price: 'LKR 7,500+' },
  { icon: '👑', name: 'The Royal Groom Special', text: 'Complete premium bundle: Haircut, style, full beard sculpt, standard facial, and deep scalp massage.', price: 'LKR 8,000+' },
];

const GALLERY = ['Style Cut', 'Beard Sculpt', 'Color Treatment', 'Groom Style', 'Luxury Treatment', 'Hair Masterpiece', 'Sharp Fade', 'Spa Facial', 'Master Class', 'Signature Look'].map((t, i) => ({ t, src: `${A}/gallery/${i + 1}.jpg` }));

const VIDEOS = [
  ['Session 01: Haircut Masterclass', 'Detailed scissor cuts and styling precision by Sachindra'],
  ['Session 02: Beard Sculpting', 'Hot towel beard sculpting with premium lines and oils'],
  ['Session 03: Style & Color', 'High-end hair coloring, toning, and dynamic treatment'],
  ['Session 04: Premium Spa', 'Luxury facial cleansing, mint scrub, and scalp massage'],
].map(([t, d], i) => ({ t, d, src: `${A}/video/session-${i + 1}.mp4`, poster: `${A}/video/session-${i + 1}.jpg` }));

const PACKAGES = [
  { tag: 'Essential', name: 'Silver Package', price: '2,500', items: ['Standard Haircut', 'Classic Beard Trim', 'Hair Wash & Blow Dry', 'Premium Styling Wax', 'Hot Towel Therapy', 'Charcoal Face Mask'] },
  { tag: 'Most Popular', name: 'Gold Premium', price: '5,000', featured: true, items: ['Premium Haircut & Style', 'Beard Shaping & Razoring', 'Hot Towel Shave Therapy', 'Relaxing Scalp Massage', 'Refreshing Mint Facial', 'Keratin Nourish Treatment'] },
  { tag: 'Elite', name: 'Platinum Luxury', price: '9,500', items: ['Signature Haircut & Design', 'Hot Towel Sculpting & Shave', 'Luxury Charcoal Facial', 'Full Head Keratin Mask', 'Aromatherapy Scalp Massage', 'Anti-Frizz Gloss Therapy'] },
];

const reveal = {
  initial: { opacity: 0, y: 50, filter: 'blur(8px)' },
  whileInView: { opacity: 1, y: 0, filter: 'blur(0px)' },
  viewport: { once: true, margin: '-60px' },
  transition: { duration: 0.9, ease: [0.25, 1, 0.5, 1] },
} as const;

/* ---------------- Intro overlay with sound ---------------- */
function Intro({ audio, onDone }: { audio: HTMLAudioElement; onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    setLeaving(true);
    const fade = window.setInterval(() => {
      if (audio.volume > 0.05) audio.volume = Math.max(0, audio.volume - 0.04);
      else { audio.pause(); window.clearInterval(fade); }
    }, 50);
    window.setTimeout(onDone, 1400);
  };
  useEffect(() => {
    audio.volume = 0.5;
    audio.currentTime = 0;
    audio.play().catch(() => undefined);
    const t = window.setTimeout(finish, 7000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const title = 'FIVE SEASON SALON';
  return (
    <div className={`cin-intro ${leaving ? 'is-leaving' : ''}`} onClick={() => { audio.play().catch(() => undefined); finish(); }}>
      <div className="cin-intro-bars" />
      <div className="cin-intro-rays" />
      <div className="cin-intro-content">
        <h1 className="cin-intro-title">
          {title.split('').map((c, i) => (
            <span key={i} style={{ animationDelay: `${0.35 + i * 0.07}s` }}>{c === ' ' ? '\u00a0' : c}</span>
          ))}
        </h1>
        <div className="cin-intro-line" />
        <p className="cin-intro-sub">BY SACHINDRA</p>
        <p className="cin-intro-skip">Tap anywhere to enter</p>
      </div>
    </div>
  );
}

/* ---------------- Count-up ---------------- */
function Count({ to, suffix }: { to: number; suffix: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / 1800);
        setV(to * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [to]);
  return <span ref={ref}>{to % 1 ? v.toFixed(1) : Math.round(v)}{suffix}</span>;
}

/* ---------------- Tilt card ---------------- */
function Tilt({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType !== 'mouse') return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(900px) rotateX(${-y * 8}deg) rotateY(${x * 10}deg) translateY(-8px)`;
    el.style.setProperty('--mx', `${(x + 0.5) * 100}%`);
    el.style.setProperty('--my', `${(y + 0.5) * 100}%`);
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ''; };
  return <div ref={ref} className={className} onPointerMove={move} onPointerLeave={leave}>{children}</div>;
}

/* ---------------- Video card (hover to play) ---------------- */
function VideoCard({ v }: { v: (typeof VIDEOS)[number] }) {
  const ref = useRef<HTMLVideoElement>(null);
  const play = () => ref.current?.play().catch(() => undefined);
  const stop = () => { const el = ref.current; if (el) { el.pause(); } };
  return (
    <div className="cin-video-card" onMouseEnter={play} onMouseLeave={stop} onTouchStart={play}>
      <video ref={ref} src={v.src} poster={v.poster} muted loop playsInline preload="none" />
      <div className="cin-video-shade" />
      <span className="cin-play">▶</span>
      <div className="cin-video-info">
        <h4>{v.t}</h4>
        <p>{v.d}</p>
      </div>
    </div>
  );
}

export function HomePage() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (!audioRef.current && typeof Audio !== 'undefined') {
    audioRef.current = new Audio(`${A}/intro.mp3`);
    audioRef.current.preload = 'auto';
  }
  const [intro, setIntro] = useState(() => {
    try { return sessionStorage.getItem('fs_intro_seen') !== '1'; } catch { return true; }
  });
  const entered = !intro;
  const [soundOn, setSoundOn] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState('home');
  const [menu, setMenu] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);

  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });
  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress: heroP } = useScroll({ target: heroRef, offset: ['start start', 'end start'] });
  const vidScale = useTransform(heroP, [0, 1], [1.05, 1.35]);
  const heroY = useTransform(heroP, [0, 1], [0, 220]);
  const heroFade = useTransform(heroP, [0, 0.8], [1, 0]);
  const bars = useTransform(heroP, [0, 1], ['0vh', '9vh']);

  useEffect(() => {
    document.body.style.overflow = intro ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [intro]);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 50);
      let cur = 'home';
      for (const [id] of NAV) {
        const el = document.getElementById(id);
        if (el && window.scrollY >= el.offsetTop - 140) cur = id;
      }
      setActive(cur);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (lightbox === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
      if (e.key === 'ArrowRight') setLightbox((i) => (i! + 1) % GALLERY.length);
      if (e.key === 'ArrowLeft') setLightbox((i) => (i! - 1 + GALLERY.length) % GALLERY.length);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [lightbox]);

  const toggleSound = () => {
    const a = audioRef.current;
    if (!a) return;
    if (soundOn) { a.pause(); setSoundOn(false); }
    else { a.volume = 0.45; a.loop = true; a.currentTime = 0; a.play().then(() => setSoundOn(true)).catch(() => undefined); }
  };

  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setMenu(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="cin-root">
      {intro && audioRef.current && (
        <Intro audio={audioRef.current} onDone={() => { try { sessionStorage.setItem('fs_intro_seen', '1'); } catch { /* ignore */ } setIntro(false); }} />
      )}
      <motion.div className="cin-progress" style={{ scaleX: progress }} />
      <div className="cin-grain" aria-hidden />

      {/* Navbar */}
      <header className={`cin-nav ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="cin-nav-inner">
          <a href="#home" onClick={go('home')} className="cin-logo">
            <img src={`${A}/logo.png`} alt="" />
            <span>
              <b>FiveSeason SALON</b>
              <small>By Sachindra</small>
            </span>
          </a>
          <nav className={`cin-menu ${menu ? 'is-open' : ''}`}>
            {NAV.map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={go(id)} className={active === id ? 'is-active' : ''}>{label}</a>
            ))}
            <Link to="/account" className="cin-menu-link" onClick={() => setMenu(false)}>My Account</Link>
            <Link to="/book" className="cin-btn cin-btn-gold cin-btn-sm" onClick={() => setMenu(false)}>Book Online</Link>
          </nav>
          <button className={`cin-burger ${menu ? 'is-open' : ''}`} aria-label="Toggle menu" onClick={() => setMenu((m) => !m)}>
            <span /><span /><span />
          </button>
        </div>
      </header>

      {/* Hero */}
      <section id="home" ref={heroRef} className="cin-hero">
        <motion.video className="cin-hero-video" style={{ scale: vidScale }} src={`${A}/video/hero.mp4`} poster={`${A}/hero-poster.jpg`} autoPlay muted loop playsInline />
        <div className="cin-hero-overlay" />
        <div className="cin-hero-glow" />
        <motion.div className="cin-letterbox top" style={{ height: bars }} />
        <motion.div className="cin-letterbox bottom" style={{ height: bars }} />
        <motion.div className="cin-hero-content" style={{ y: heroY, opacity: heroFade }}>
          <motion.p className="cin-eyebrow" initial={{ opacity: 0, letterSpacing: '1em' }} animate={entered ? { opacity: 1, letterSpacing: '0.45em' } : {}} transition={{ delay: 0.2, duration: 1.6 }}>
            Kuruduwatta · Akmeemana · Galle
          </motion.p>
          <h1 className="cin-hero-title">
            {['FRESH CUTS', 'FRESH VIBES'].map((line, li) => (
              <span key={line} className="cin-line">
                <motion.span
                  className={li ? 'cin-gold-text' : ''}
                  initial={{ y: '110%', rotate: 4 }}
                  animate={entered ? { y: '0%', rotate: 0 } : {}}
                  transition={{ delay: 0.35 + li * 0.18, duration: 1.2, ease: [0.25, 1, 0.5, 1] }}
                >
                  {line}
                </motion.span>
              </span>
            ))}
          </h1>
          <motion.p className="cin-hero-sub" initial={{ opacity: 0, y: 20 }} animate={entered ? { opacity: 1, y: 0 } : {}} transition={{ delay: 0.9, duration: 1 }}>
            Experience Galle's ultimate grooming destination for a bold and premium look.
          </motion.p>
          <motion.div className="cin-hero-actions" initial={{ opacity: 0, y: 20 }} animate={entered ? { opacity: 1, y: 0 } : {}} transition={{ delay: 1.1, duration: 1 }}>
            <Link to="/book" className="cin-btn cin-btn-gold">Book Now</Link>
            <a href={WA} target="_blank" rel="noopener noreferrer" className="cin-btn cin-btn-ghost">WhatsApp</a>
            <a href="#services" onClick={go('services')} className="cin-btn cin-btn-ghost">Our Services</a>
          </motion.div>
        </motion.div>
        <a href="#about" onClick={go('about')} className="cin-scroll-cue" aria-label="Scroll down"><span /></a>
      </section>

      {/* Overlapping info bar */}
      <div className="cin-infobar-wrap">
        <motion.div className="cin-infobar" {...reveal}>
          <div className="cin-stats">
            <div><b><Count to={1.5} suffix="K+" /></b><small>Followers</small></div>
            <i />
            <div><b><Count to={10} suffix="+" /></b><small>Expert Stylists</small></div>
            <i />
            <div><b><Count to={100} suffix="%" /></b><small>Satisfaction</small></div>
          </div>
          <div className="cin-info-cards">
            <div className="cin-info-card"><span>🕘</span><div><h4>Open Hours</h4><p>Mon – Sun: 9:00 AM – 8:00 PM</p></div></div>
            <a className="cin-info-card" href="https://maps.google.com/?q=Kuruduwatta,+Akmeemana,+Galle" target="_blank" rel="noopener noreferrer"><span>📍</span><div><h4>Location</h4><p>Kuruduwatta, Akmeemana, Galle</p></div></a>
          </div>
        </motion.div>
      </div>

      {/* About 1 */}
      <section id="about" className="cin-section cin-light">
        <div className="cin-container cin-about">
          <motion.div className="cin-about-media" initial={{ clipPath: 'inset(0 100% 0 0)' }} whileInView={{ clipPath: 'inset(0 0% 0 0)' }} viewport={{ once: true, margin: '-80px' }} transition={{ duration: 1.4, ease: [0.77, 0, 0.18, 1] }}>
            <img src={`${A}/cover.jpg`} alt="FiveSeason Salon studio" loading="lazy" />
            <div className="cin-about-badge"><b>2+</b><span>Years of<br />Mastery</span></div>
          </motion.div>
          <motion.div {...reveal}>
            <p className="cin-kicker">Premium Hair &amp; Beard Studio</p>
            <h2 className="cin-h2">Redefining Your <span className="cin-gold-text">Personal Style</span></h2>
            <p className="cin-p">At FiveSeason SALON By Sachindra, we believe that grooming is an art form. Located in the beautiful area of Kuruduwatta, Akmeemana, Galle, our salon stands as a premier destination for individuals looking to elevate their aesthetics.</p>
            <p className="cin-p">Our team of experienced and highly trained stylists combines modern techniques with top-tier premium products to ensure you walk out feeling confident, refreshed, and looking your absolute best.</p>
            <div className="cin-row">
              <Link to="/about" className="cin-btn cin-btn-dark">Read More</Link>
              <Link to="/book" className="cin-btn cin-btn-gold">Book a Chair</Link>
            </div>
          </motion.div>
        </div>
      </section>

      {/* About 2 */}
      <section className="cin-section cin-grey">
        <div className="cin-container">
          <motion.div className="cin-head" {...reveal}>
            <p className="cin-kicker">The FiveSeason Standard</p>
            <h2 className="cin-h2">Why Choose Our Studio</h2>
            <p className="cin-p cin-center">We offer unparalleled service tailored to your exact requests. From detailed beard sculpting to the perfect fade, we have you covered with modern comforts.</p>
          </motion.div>
          <div className="cin-why">
            {[
              ['🏅', 'Highly Certified Stylists', 'Every stylist on our team goes through rigorous training and certifications.'],
              ['🛋', 'Luxury & Comfort', 'Relax in an upscale, air-conditioned studio with comfortable seating and complimentary coffee.'],
              ['💎', 'Premium Quality Products', 'We use exclusively high-end salon products to protect and style your hair and skin.'],
            ].map(([ic, h, p], i) => (
              <motion.div key={h} className="cin-why-card" {...reveal} transition={{ ...reveal.transition, delay: i * 0.12 }}>
                <span className="cin-why-icon">{ic}</span>
                <h3>{h}</h3>
                <p>{p}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Services */}
      <section id="services" className="cin-section cin-light">
        <div className="cin-container">
          <motion.div className="cin-head" {...reveal}>
            <p className="cin-kicker">Our Expertise</p>
            <h2 className="cin-h2">Premium Salon Services</h2>
          </motion.div>
          <div className="cin-services">
            {SERVICES.map((s, i) => (
              <motion.div key={s.name} {...reveal} transition={{ ...reveal.transition, delay: (i % 3) * 0.12 }}>
                <Tilt className="cin-service">
                  <span className="cin-service-num">0{i + 1}</span>
                  <span className="cin-service-icon">{s.icon}</span>
                  <h3>{s.name}</h3>
                  <p>{s.text}</p>
                  <div className="cin-service-foot">
                    <b>{s.price}</b>
                    <Link to="/book">Book →</Link>
                  </div>
                </Tilt>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Gallery */}
      <section id="gallery" className="cin-section cin-dark cin-pad-x0">
        <motion.div className="cin-head cin-container" {...reveal}>
          <p className="cin-kicker">Style Showcase</p>
          <h2 className="cin-h2 cin-white">Studio Gallery</h2>
        </motion.div>
        <div className="cin-track-mask">
          <div className="cin-track">
            {[...GALLERY, ...GALLERY].map((g, i) => (
              <button key={i} className="cin-gallery-card" onClick={() => setLightbox(i % GALLERY.length)} aria-label={`Open ${g.t}`}>
                <img src={g.src} alt={g.t} loading="lazy" />
                <span>{g.t}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="cin-hint">Hover or touch to pause · Tap to view</p>
      </section>

      {/* Videos */}
      <section id="video-gallery" className="cin-section cin-grey cin-pad-x0">
        <motion.div className="cin-head cin-container" {...reveal}>
          <p className="cin-kicker">Cinematic Experience</p>
          <h2 className="cin-h2">Studio Sessions</h2>
        </motion.div>
        <div className="cin-track-mask">
          <div className="cin-track cin-track-video">
            {[...VIDEOS, ...VIDEOS].map((v, i) => <VideoCard key={i} v={v} />)}
          </div>
        </div>
        <p className="cin-hint cin-hint-dark">Hover or touch to pause &amp; play previews</p>
      </section>

      {/* Pricing */}
      <section id="pricing" className="cin-section cin-light">
        <div className="cin-container">
          <motion.div className="cin-head" {...reveal}>
            <p className="cin-kicker">Exclusive Bundles</p>
            <h2 className="cin-h2">Pricing Packages</h2>
          </motion.div>
          <div className="cin-pricing">
            {PACKAGES.map((p, i) => (
              <motion.div key={p.name} className={`cin-price ${p.featured ? 'is-featured' : ''}`} {...reveal} transition={{ ...reveal.transition, delay: i * 0.12 }}>
                <span className="cin-price-tag">{p.tag}</span>
                <h3>{p.name}</h3>
                <div className="cin-price-amt"><small>LKR</small>{p.price}</div>
                <ul>{p.items.map((it) => <li key={it}>{it}</li>)}</ul>
                <Link to="/book" className={`cin-btn ${p.featured ? 'cin-btn-gold' : 'cin-btn-dark'} cin-btn-block`}>Choose {p.name.split(' ')[0]}</Link>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="cin-cta">
        <img src={`${A}/gallery/7.jpg`} alt="" aria-hidden loading="lazy" />
        <div className="cin-cta-inner">
          <motion.h2 className="cin-h2 cin-white" {...reveal}>Your Next Look <span className="cin-gold-text">Starts Here</span></motion.h2>
          <motion.p className="cin-p cin-white-soft" {...reveal}>Pick your service, stylist and time in seconds. Instant confirmation by SMS.</motion.p>
          <motion.div className="cin-row cin-row-center" {...reveal}>
            <Link to="/book" className="cin-btn cin-btn-gold">Book Online</Link>
            <a href={WA} target="_blank" rel="noopener noreferrer" className="cin-btn cin-btn-ghost">Book via WhatsApp</a>
          </motion.div>
        </div>
      </section>

      {/* Footer */}
      <footer className="cin-footer">
        <div className="cin-container cin-footer-grid">
          <div>
            <div className="cin-logo cin-logo-footer"><img src={`${A}/logo.png`} alt="" /><span><b>FiveSeason SALON</b><small>By Sachindra</small></span></div>
            <p>A premium unisex hair &amp; beard studio combining mastery, clean aesthetics, and high-end styling to redefine your personality.</p>
          </div>
          <div>
            <h4>Quick Links</h4>
            {NAV.slice(0, 4).map(([id, l]) => <a key={id} href={`#${id}`} onClick={go(id)}>{l}</a>)}
            <a href="#pricing" onClick={go('pricing')}>Pricing</a>
          </div>
          <div>
            <h4>Find Us</h4>
            <p>Kuruduwatta, Akmeemana, Galle, Sri Lanka, 80000</p>
            <a href="tel:+94758337924">+94 75 833 7924</a>
            <a href="mailto:sachindra12sathsara@gmail.com">sachindra12sathsara@gmail.com</a>
          </div>
          <div>
            <h4>Your Account</h4>
            <Link to="/book">Book an appointment</Link>
            <Link to="/booking/manage">Manage booking</Link>
            <Link to="/loyalty">Loyalty rewards</Link>
            <Link to="/account">My account</Link>
          </div>
        </div>
        <div className="cin-footer-bottom">© {new Date().getFullYear()} FiveSeason SALON By Sachindra. All Rights Reserved. · Designed with Passion.</div>
      </footer>

      {/* Floating controls */}
      <button className={`cin-sound ${soundOn ? 'is-on' : ''}`} onClick={toggleSound} aria-label={soundOn ? 'Mute sound' : 'Play sound'}>
        <span /><span /><span /><span />
      </button>
      <a className="cin-wa" href={WA} target="_blank" rel="noopener noreferrer" aria-label="Chat with us on WhatsApp">
        <svg viewBox="0 0 32 32" width="30" height="30" fill="currentColor"><path d="M16 3C8.8 3 3 8.7 3 15.8c0 2.5.7 4.9 2 7L3 29l6.4-2c2 1.1 4.3 1.7 6.6 1.7 7.2 0 13-5.7 13-12.8S23.2 3 16 3zm0 23.3c-2.1 0-4.1-.6-5.8-1.7l-.4-.3-3.8 1.2 1.2-3.7-.3-.4a10.4 10.4 0 0 1-1.7-5.6C5.2 9.9 10 5.2 16 5.2s10.8 4.7 10.8 10.6S22 26.3 16 26.3zm5.9-7.9c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.8 8.8 0 0 1-4.4-3.8c-.3-.6.3-.5 1-1.8.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4s-1.2 1.1-1.2 2.7 1.2 3.2 1.4 3.4 2.4 3.6 5.8 5c2.2.9 3 1 4.1.8.7-.1 1.9-.8 2.2-1.5s.3-1.3.2-1.5-.3-.2-.6-.4z" /></svg>
      </a>

      {lightbox !== null && (
        <div className="cin-lightbox" onClick={() => setLightbox(null)}>
          <button className="cin-lb-nav left" onClick={(e) => { e.stopPropagation(); setLightbox((lightbox - 1 + GALLERY.length) % GALLERY.length); }} aria-label="Previous">‹</button>
          <motion.img key={lightbox} src={GALLERY[lightbox].src} alt={GALLERY[lightbox].t} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4 }} onClick={(e) => e.stopPropagation()} />
          <button className="cin-lb-nav right" onClick={(e) => { e.stopPropagation(); setLightbox((lightbox + 1) % GALLERY.length); }} aria-label="Next">›</button>
          <p>{GALLERY[lightbox].t}</p>
        </div>
      )}
    </div>
  );
}

export default HomePage;
