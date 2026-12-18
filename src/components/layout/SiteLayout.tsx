import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Calendar, Globe, Menu, MessageCircle, User, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { IS_DEV_ADAPTER } from '@/lib/api/client';
import { VERIFIED_BUSINESS_CONTENT } from '@/lib/api/devDemoAdapter';
import { cn } from '@/lib/utils';
import { SiteFx } from '@/components/motion/SiteFx';

const NAV_ITEMS = [
  { to: '/services', label: { en: 'Services', si: 'සේවාවන්' } },
  { to: '/team', label: { en: 'Team', si: 'ශිල්පීන්' } },
  { to: '/gallery', label: { en: 'Gallery', si: 'ගැලරිය' } },
  { to: '/offers', label: { en: 'Offers', si: 'පැකේජ' } },
  { to: '/loyalty', label: { en: 'Loyalty', si: 'ප්‍රතිලාභ' } },
  { to: '/about', label: { en: 'About', si: 'අප ගැන' } },
  { to: '/contact', label: { en: 'Contact', si: 'සම්බන්ධ වන්න' } },
];

export const SiteLayout: React.FC = () => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { lang, toggleLang, t } = useI18n();
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  const isHome = location.pathname === '/';

  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const contact = VERIFIED_BUSINESS_CONTENT.verifiedContact;

  return (
    <div className="fs-site min-h-screen bg-obsidian text-ivory flex flex-col">
      <SiteFx />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:bg-champagne focus:px-4 focus:py-2 focus:text-obsidian"
      >
        Skip to main content
      </a>

      {IS_DEV_ADAPTER && (
        <div className="bg-botanical/90 border-b border-champagne/25 px-4 py-1.5 text-center text-[11px] tracking-wider text-ivory/90">
          Development Preview Mode — Contact details &amp; logo are verified; sample pricing, hours &amp; conceptual editorial photography are ERP-configurable.
        </div>
      )}

      <header
        className={cn(
          'fixed left-0 right-0 z-40 transition-all duration-500',
          IS_DEV_ADAPTER ? 'top-[28px]' : 'top-0',
          scrolled || !isHome
            ? 'bg-[#111]/90 backdrop-blur-xl border-b border-champagne/15 shadow-[0_10px_40px_-20px_rgba(0,0,0,0.8)] py-3'
            : 'bg-transparent py-5'
        )}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 lg:px-10">
          <Link to="/" className="flex items-center gap-3 group" aria-label="FIVE SEASONS Home">
            <img
              src="/images/brand/logo-five-season.webp"
              alt="Salon FiveSeason by Sachindra Sathsara"
              className="h-11 w-11 rounded-full object-cover shadow-md ring-2 ring-champagne/30 transition-transform duration-500 group-hover:scale-105 group-hover:rotate-6"
            />
            <div className="leading-none">
              <span className="block font-editorial text-xl tracking-[0.22em] text-ivory uppercase">
                Five Seasons
              </span>
              <span className="mt-0.5 block text-[10px] tracking-[0.24em] text-champagne uppercase">
                By Sachindra Sathsara
              </span>
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-7" aria-label="Primary Navigation">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'text-xs tracking-[0.18em] uppercase transition-colors',
                    isActive ? 'text-champagne' : 'text-ivory/80 hover:text-champagne'
                  )
                }
              >
                {t(item.label)}
              </NavLink>
            ))}
          </nav>

          <div className="hidden lg:flex items-center gap-4">
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 border border-champagne/30 px-2.5 py-1.5 text-[11px] tracking-widest uppercase text-ivory/85 hover:border-champagne hover:text-champagne transition-colors"
              aria-label="Toggle language between English and Sinhala"
            >
              <Globe className="h-3.5 w-3.5" />
              {lang === 'en' ? 'සිංහල' : 'EN'}
            </button>
            <Link
              to={isAuthenticated ? '/account' : '/account/login'}
              className="inline-flex items-center gap-1.5 text-xs tracking-widest uppercase text-ivory/80 hover:text-champagne transition-colors"
            >
              <User className="h-4 w-4" />
              <span>{isAuthenticated ? 'Portal' : 'Sign In'}</span>
            </Link>
            <Link
              to="/book"
              className="fs-rainbow-btn rounded-full px-6 py-2.5 text-xs font-bold tracking-[0.2em] uppercase text-white shadow-[0_10px_24px_-10px_rgba(108,92,231,0.8)]"
            >
              {lang === 'en' ? 'Reserve' : 'වෙන්කරන්න'}
            </Link>
          </div>

          <div className="flex lg:hidden items-center gap-3">
            <button
              type="button"
              onClick={toggleLang}
              className="border border-champagne/30 px-2 py-1 text-[10px] tracking-widest uppercase text-ivory"
            >
              {lang === 'en' ? 'සිං' : 'EN'}
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="p-2 text-ivory"
            >
              {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="lg:hidden border-t border-champagne/20 bg-obsidian px-6 py-6">
            <nav className="flex flex-col gap-4" aria-label="Mobile Navigation">
              {NAV_ITEMS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="text-sm tracking-[0.2em] uppercase text-ivory/90 hover:text-champagne"
                >
                  {t(item.label)}
                </Link>
              ))}
              <div className="mt-3 flex flex-col gap-3 border-t border-champagne/20 pt-4">
                <Link
                  to="/booking/manage"
                  className="text-xs tracking-widest uppercase text-taupe hover:text-champagne"
                >
                  Manage Appointment
                </Link>
                <Link
                  to={isAuthenticated ? '/account' : '/account/login'}
                  className="text-xs tracking-widest uppercase text-ivory hover:text-champagne"
                >
                  {isAuthenticated ? 'Customer Dashboard' : 'Customer Login'}
                </Link>
                <Link
                  to="/book"
                  className="bg-champagne py-3 text-center text-xs font-semibold tracking-[0.22em] uppercase text-obsidian"
                >
                  Reserve Appointment
                </Link>
              </div>
            </nav>
          </div>
        )}
      </header>

      <main id="main-content" className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-champagne/20 bg-obsidian-soft pt-16 pb-24 lg:pb-12">
        <div className="mx-auto max-w-7xl px-6 lg:px-10">
          <div className="grid gap-12 md:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <img
                  src="/images/brand/logo-five-season.webp"
                  alt="Salon FiveSeason"
                  className="h-12 w-12 object-contain"
                />
                <div>
                  <p className="font-editorial text-2xl tracking-[0.18em] uppercase text-ivory">
                    Five Seasons
                  </p>
                  <p className="text-[11px] tracking-[0.22em] text-champagne uppercase">
                    The Fifth Element
                  </p>
                </div>
              </div>
              <p className="text-sm leading-relaxed text-ivory/70">
                Beyond Beauty. Beyond Seasons. Luxury hair, grooming, and botanical beauty atelier by Sachindra Sathsara.
              </p>
            </div>

            <div>
              <h3 className="editorial-kicker mb-4">Atelier</h3>
              <ul className="space-y-2.5 text-sm text-ivory/75">
                <li><Link to="/services" className="hover:text-champagne">Services &amp; Rituals</Link></li>
                <li><Link to="/team" className="hover:text-champagne">Meet the Team</Link></li>
                <li><Link to="/gallery" className="hover:text-champagne">Editorial Gallery</Link></li>
                <li><Link to="/offers" className="hover:text-champagne">Offers &amp; Packages</Link></li>
                <li><Link to="/loyalty" className="hover:text-champagne">Loyalty Rewards</Link></li>
              </ul>
            </div>

            <div>
              <h3 className="editorial-kicker mb-4">Appointments</h3>
              <ul className="space-y-2.5 text-sm text-ivory/75">
                <li><Link to="/book" className="hover:text-champagne">Online Booking</Link></li>
                <li><Link to="/booking/manage" className="hover:text-champagne">Manage Appointment</Link></li>
                <li><Link to="/account/login" className="hover:text-champagne">Customer Portal</Link></li>
                <li><Link to="/faq" className="hover:text-champagne">FAQ</Link></li>
                <li><Link to="/booking-policy" className="hover:text-champagne">Booking &amp; Cancellation Policy</Link></li>
                <li><Link to="/privacy-policy" className="hover:text-champagne">Privacy Policy</Link></li>
              </ul>
            </div>

            <div>
              <h3 className="editorial-kicker mb-4">Verified Contact</h3>
              <ul className="space-y-2.5 text-sm text-ivory/75">
                <li>{contact.addressLine}</li>
                <li>{contact.servingArea}</li>
                <li>
                  <a href={`tel:${contact.whatsappE164}`} className="hover:text-champagne">
                    {contact.phoneDisplay}
                  </a>
                </li>
                <li>
                  <a href={`mailto:${contact.email}`} className="hover:text-champagne">
                    {contact.email}
                  </a>
                </li>
                <li className="text-xs text-taupe pt-1">
                  {VERIFIED_BUSINESS_CONTENT.openingHoursNote}
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-12 flex flex-col gap-3 border-t border-champagne/15 pt-6 text-xs text-taupe sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} Salon FiveSeason by Sachindra Sathsara. All rights reserved.</p>
            <p>Crafted &amp; Engineered by Harsh Apex Digital Solutions, Sri Lanka.</p>
          </div>
        </div>
      </footer>

      {/* WhatsApp Direct Inquiry Button */}
      <a
        href={`https://wa.me/94758337924?text=${encodeURIComponent('Hello Five Seasons Salon, I would like to inquire about an appointment.')}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="WhatsApp Five Seasons Salon"
        className="fixed right-5 bottom-20 lg:bottom-6 z-40 flex h-12 w-12 items-center justify-center border border-champagne/50 bg-botanical text-ivory shadow-lg hover:bg-champagne hover:text-obsidian transition-colors"
      >
        <MessageCircle className="h-5 w-5" />
      </a>

      {/* Floating Mobile Booking CTA */}
      {location.pathname !== '/book' && (
        <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-champagne/25 bg-obsidian/95 px-4 py-3 lg:hidden">
          <Link
            to="/book"
            className="flex w-full items-center justify-center gap-2 bg-champagne py-3 text-xs font-semibold tracking-[0.22em] uppercase text-obsidian"
          >
            <Calendar className="h-4 w-4" />
            <span>{lang === 'en' ? 'Book Appointment' : 'හමුවීමක් වෙන්කරන්න'}</span>
          </Link>
        </div>
      )}
    </div>
  );
};
