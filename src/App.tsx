import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SiteLayout } from '@/components/layout/SiteLayout';
import { BrandPreloader } from '@/components/motion/Preloader';

const HomePage = lazy(() => import('@/pages/HomePage').then((m) => ({ default: m.HomePage })));
const AboutPage = lazy(() => import('@/pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ServicesPage = lazy(() => import('@/pages/ServicesPage').then((m) => ({ default: m.ServicesPage })));
const ServiceDetailPage = lazy(() => import('@/pages/ServiceDetailPage').then((m) => ({ default: m.ServiceDetailPage })));
const TeamPage = lazy(() => import('@/pages/TeamPage').then((m) => ({ default: m.TeamPage })));
const StylistDetailPage = lazy(() => import('@/pages/StylistDetailPage').then((m) => ({ default: m.StylistDetailPage })));
const BookingPage = lazy(() => import('@/pages/BookingPage').then((m) => ({ default: m.BookingPage })));
const BookingConfirmationPage = lazy(() => import('@/pages/BookingConfirmationPage').then((m) => ({ default: m.BookingConfirmationPage })));
const ManageAppointmentPage = lazy(() => import('@/pages/ManageAppointmentPage').then((m) => ({ default: m.ManageAppointmentPage })));
const CustomerLoginPage = lazy(() => import('@/pages/CustomerLoginPage').then((m) => ({ default: m.CustomerLoginPage })));
const CustomerDashboardPage = lazy(() => import('@/pages/CustomerDashboardPage').then((m) => ({ default: m.CustomerDashboardPage })));
const LoyaltyPage = lazy(() => import('@/pages/LoyaltyPage').then((m) => ({ default: m.LoyaltyPage })));
const GalleryPage = lazy(() => import('@/pages/GalleryPage').then((m) => ({ default: m.GalleryPage })));
const OffersPage = lazy(() => import('@/pages/OffersPage').then((m) => ({ default: m.OffersPage })));
const ContactPage = lazy(() => import('@/pages/ContactPage').then((m) => ({ default: m.ContactPage })));
const FaqPage = lazy(() => import('@/pages/FaqPage').then((m) => ({ default: m.FaqPage })));
const PrivacyPolicyPage = lazy(() => import('@/pages/LegalPolicyPages').then((m) => ({ default: m.PrivacyPolicyPage })));
const BookingPolicyPage = lazy(() => import('@/pages/LegalPolicyPages').then((m) => ({ default: m.BookingPolicyPage })));

const AdminApp = lazy(() => import('@/admin/AdminApp'));
const StaffApp = lazy(() => import('@/staff/StaffApp'));

const SitePreloader = () => {
  const { pathname } = useLocation();
  return pathname.startsWith('/admin') || pathname.startsWith('/staff') ? null : <BrandPreloader />;
};

const PageLoader = () => (
  <div className="flex min-h-[60vh] items-center justify-center bg-obsidian text-xs tracking-[0.28em] uppercase text-champagne">
    Loading Atelier...
  </div>
);

export const App: React.FC = () => (
  <BrowserRouter>
    <SitePreloader />
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/admin/*" element={<AdminApp />} />
        <Route path="/staff/*" element={<StaffApp />} />
        <Route element={<SiteLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/services" element={<ServicesPage />} />
          <Route path="/services/:slug" element={<ServiceDetailPage />} />
          <Route path="/team" element={<TeamPage />} />
          <Route path="/team/:slug" element={<StylistDetailPage />} />
          <Route path="/book" element={<BookingPage />} />
          <Route path="/booking/confirmation/:reference" element={<BookingConfirmationPage />} />
          <Route path="/booking/manage" element={<ManageAppointmentPage />} />
          <Route path="/account/login" element={<CustomerLoginPage />} />
          <Route path="/account" element={<CustomerDashboardPage />} />
          <Route path="/loyalty" element={<LoyaltyPage />} />
          <Route path="/gallery" element={<GalleryPage />} />
          <Route path="/offers" element={<OffersPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/faq" element={<FaqPage />} />
          <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
          <Route path="/booking-policy" element={<BookingPolicyPage />} />
        </Route>
      </Routes>
    </Suspense>
  </BrowserRouter>
);

export default App;
