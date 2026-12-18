import { z } from 'zod';

/**
 * Shared ERP & Customer Booking Platform Contracts
 * Single Source of Truth shared with ERP Master Prompt 02 (Cloudflare D1 + Workers).
 * Never create a separate booking database.
 */

export type LanguageCode = 'en' | 'si';

export type ServiceCategory =
  | 'haircut'
  | 'styling'
  | 'coloring'
  | 'grooming'
  | 'nails'
  | 'skincare';

export type SlotStatus = 'available' | 'selected' | 'unavailable' | 'held';

export type BookingStatus =
  | 'pending_deposit'
  | 'confirmed'
  | 'rescheduled'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export interface LocalizedText {
  en: string;
  si: string;
}

export interface ServiceItem {
  id: string;
  slug: string;
  category: ServiceCategory;
  name: LocalizedText;
  shortDescription: LocalizedText;
  description: LocalizedText;
  ritualSteps: string[];
  baseDurationMinutes: number;
  bufferMinutes: number;
  basePriceLkr: number | null;
  priceLabel: string;
  isDemoPricing: boolean;
  featured: boolean;
  imageUrl: string;
  imageIsConceptual: boolean;
  depositRequired: boolean;
  depositAmountLkr: number;
  active: boolean;
}

export interface StylistProfile {
  id: string;
  slug: string;
  name: string;
  role: LocalizedText;
  bio: LocalizedText;
  specialties: string[];
  serviceIds: string[];
  avatarUrl: string;
  imageIsConceptual: boolean;
  isVerifiedFounder: boolean;
  isDemoProfile: boolean;
  active: boolean;
}

export interface StaffServicePricing {
  stylistId: string;
  serviceId: string;
  priceLkr: number;
  durationMinutes: number;
  isDemoPricing: boolean;
}

export interface TimeSlot {
  slotId: string;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  startIso: string;
  endIso: string;
  status: SlotStatus;
  availableStylistIds: string[];
  holdExpiresAt?: string;
}

export interface AvailabilityResponse {
  date: string; // YYYY-MM-DD
  slotIntervalMinutes: number;
  openingHoursLabel: string;
  openingHoursConfiguredInErp: boolean;
  totalDurationMinutes: number;
  consecutiveSlotsRequired: number;
  slots: TimeSlot[];
  refreshedAt: string;
}

export interface PricingQuoteResponse {
  currency: 'LKR';
  items: Array<{
    serviceId: string;
    serviceName: string;
    stylistId: string;
    stylistName: string;
    durationMinutes: number;
    priceLkr: number;
    isDemoPricing: boolean;
  }>;
  totalDurationMinutes: number;
  subtotalLkr: number;
  depositRequired: boolean;
  depositAmountLkr: number;
  loyaltyPointsEarnedEstimate: number;
  isDemoPricing: boolean;
}

export interface BookingHoldRequest {
  serviceIds: string[];
  stylistId: string | 'any';
  date: string;
  startTime: string;
  sessionKey: string;
}

export interface BookingHoldResponse {
  holdId: string;
  resolvedStylistId: string;
  resolvedStylistName: string;
  date: string;
  startTime: string;
  endTime: string;
  expiresAt: string; // Server-controlled +5 minutes
  ttlSeconds: number;
}

export const CreateBookingSchema = z.object({
  holdId: z.string().min(4, 'An active slot reservation hold is required'),
  serviceIds: z.array(z.string().min(1)).min(1, 'Select at least one service'),
  stylistId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Invalid time format'),
  customerName: z.string().trim().min(2, 'Please enter your full name').max(120),
  customerPhone: z
    .string()
    .trim()
    .regex(/^(\+94|0)?7\d{8}$/, 'Enter a valid Sri Lankan mobile number (e.g., 075 833 7924)'),
  customerEmail: z
    .string()
    .trim()
    .email('Enter a valid email address')
    .optional()
    .or(z.literal('')),
  notes: z.string().max(400).optional(),
  acceptedPolicy: z.literal(true, {
    errorMap: () => ({ message: 'Please accept the booking and cancellation policy' }),
  }),
  depositOption: z.enum(['pay_at_salon', 'deposit_now']).default('pay_at_salon'),
});

export type CreateBookingInput = z.infer<typeof CreateBookingSchema>;

export interface BookingRecord {
  id: string;
  reference: string;
  status: BookingStatus;
  date: string;
  startTime: string;
  endTime: string;
  stylistId: string;
  stylistName: string;
  services: Array<{
    serviceId: string;
    name: string;
    durationMinutes: number;
    priceLkr: number;
  }>;
  totalDurationMinutes: number;
  totalPriceLkr: number;
  depositStatus: 'not_required' | 'pending' | 'paid';
  depositAmountLkr: number;
  customerName: string;
  customerPhoneMasked: string;
  customerEmail?: string;
  manageToken: string;
  smsConfirmationQueued: boolean;
  reminders: {
    before24h: boolean;
    before1h: boolean;
  };
  createdAt: string;
  isDemoRecord?: boolean;
}

export interface RescheduleRequest {
  manageToken?: string;
  holdId: string;
  newDate: string;
  newStartTime: string;
  newStylistId?: string;
}

export interface CancelBookingRequest {
  manageToken?: string;
  reason?: string;
}

export interface CustomerProfile {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  preferredLanguage: LanguageCode;
  notifications: {
    sms24hReminder: boolean;
    sms1hReminder: boolean;
    whatsappUpdates: boolean;
    promotionalOffers: boolean;
  };
}

export interface LoyaltyTransaction {
  id: string;
  date: string;
  type: 'earn' | 'redeem' | 'adjustment';
  description: string;
  points: number;
  balanceAfter: number;
}

export interface LoyaltySummary {
  pointsBalance: number;
  rewardValueLkr: number;
  tier: 'Obsidian' | 'Botanical' | 'Champagne' | 'Fifth Element';
  pointsPerThousandLkr: number;
  nextTierPointsRequired: number;
  transactions: LoyaltyTransaction[];
  isDemoData: boolean;
}

export interface CustomerInvoice {
  id: string;
  invoiceNumber: string;
  bookingReference: string;
  issuedAt: string;
  itemsSummary: string;
  totalLkr: number;
  paymentMethod: string;
  paymentStatus: 'paid' | 'partially_paid' | 'pending';
  isDemoData: boolean;
}

export interface PublicBusinessContent {
  brandName: string;
  legalBrandTitle: string;
  founderName: string;
  conceptName: string;
  tagline: LocalizedText;
  verifiedContact: {
    addressLine: string;
    servingArea: string;
    phoneDisplay: string;
    whatsappE164: string;
    email: string;
    messengerHandle: string;
    googleMapsQuery: string;
  };
  openingHoursNote: string;
  openingHoursConfiguredInErp: boolean;
  defaultSlotIntervalMinutes: number;
  holdDurationMinutes: number;
  remindersConfigurableByOwner: {
    hours24Enabled: boolean;
    hour1Enabled: boolean;
  };
  verifiedReviewsCountOnFacebook: number;
  verifiedReviews: Array<{
    id: string;
    author: string;
    rating: number;
    comment: string;
    verifiedSource: string;
    publishedAt: string;
  }>;
  offers: Array<{
    id: string;
    title: LocalizedText;
    subtitle: LocalizedText;
    badge: string;
    validNote: string;
    imageUrl: string;
    imageIsConceptual: boolean;
    serviceIds: string[];
    isDemoOffer: boolean;
  }>;
  faqs: Array<{
    id: string;
    question: LocalizedText;
    answer: LocalizedText;
  }>;
  gallery: Array<{
    id: string;
    title: string;
    category: 'haircut' | 'styling' | 'coloring' | 'skincare' | 'nails' | 'interior' | 'campaign';
    imageUrl: string;
    isConceptual: boolean;
    caption: string;
  }>;
  developedBy: string;
}
