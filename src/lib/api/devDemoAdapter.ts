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
  StaffServicePricing,
  StylistProfile,
  TimeSlot,
} from '@shared/types/erp-contracts';

/**
 * Development-only ERP API Adapter (active ONLY when VITE_USE_DEV_ADAPTER=true).
 * Enforces authentic server-side rules:
 * - 60-minute configurable slots & multi-slot occupation for longer treatments
 * - Per-stylist conflict detection (if Stylist A is booked 09:00–10:00, Stylist A is blocked while Stylist B remains bookable)
 * - 5-minute temporary slot holds with expiration
 * - Idempotency replay protection
 * - Zero fabricated staff identities, testimonials, or final prices (clearly labeled as dev/ERP demo data)
 */

export const VERIFIED_BUSINESS_CONTENT: PublicBusinessContent = {
  brandName: 'FIVE SEASONS',
  legalBrandTitle: 'Salon FiveSeason by Sachindra Sathsara',
  founderName: 'Sachindra Sathsara',
  conceptName: 'THE FIFTH ELEMENT',
  tagline: {
    en: 'Beyond Beauty. Beyond Seasons.',
    si: 'සුන්දරත්වයෙන් ඔබ්බට. සෘතු වලින් ඔබ්බට.',
  },
  verifiedContact: {
    addressLine: 'Kuruduwatta, Akmeemana, Galle, Sri Lanka, 80000',
    servingArea: 'Serving Galle, Sri Lanka',
    phoneDisplay: '075 833 7924',
    whatsappE164: '+94758337924',
    email: 'sachindra12sathsara@gmail.com',
    messengerHandle: 'Five season salon',
    googleMapsQuery: 'Kuruduwatta, Akmeemana, Galle 80000, Sri Lanka',
  },
  openingHoursNote: 'Demo schedule 09:00 – 19:00 (Final hours managed in ERP)',
  openingHoursConfiguredInErp: false,
  defaultSlotIntervalMinutes: 60,
  holdDurationMinutes: 5,
  remindersConfigurableByOwner: {
    hours24Enabled: true,
    hour1Enabled: true,
  },
  verifiedReviewsCountOnFacebook: 3,
  verifiedReviews: [], // Populated exclusively from ERP verified reviews; never fabricated
  offers: [
    {
      id: 'offer_fifth_element_grooming',
      title: {
        en: 'The Fifth Element Grooming Ritual',
        si: 'පස්වන අංගය — ප්‍රභූ හැඩගැන්වීමේ සත්කාරය',
      },
      subtitle: {
        en: 'Textured Low Fade paired with sculpted beard architecture and calming scalp ritual.',
        si: 'නවීන Textured Low Fade කොණ්ඩා කැපීම, රැවුල හැඩගැන්වීම සහ හිස්කබල සත්කාරය.',
      },
      badge: 'Demo Package — ERP Editable',
      validNote: 'Final package pricing and seasonal validity are managed via the FIVE SEASONS ERP.',
      imageUrl: '/images/campaigns/fifth-element-seasonal-campaign.webp',
      imageIsConceptual: true,
      serviceIds: ['svc_textured_low_fade', 'svc_beard_architecture'],
      isDemoOffer: true,
    },
    {
      id: 'offer_botanical_renewal',
      title: {
        en: 'Botanical Luminance Suite',
        si: 'ශාකසාර දීප්තිමත් සත්කාර පැකේජය',
      },
      subtitle: {
        en: 'Editorial Silk Blowout combined with our Golden Botanical Facial Ritual.',
        si: 'සිල්ක් බ්ලෝඅවුට් විලාසිතාව සහ රන් ශාකසාර මුහුණු සත්කාරය.',
      },
      badge: 'Demo Package — ERP Editable',
      validNote: 'Configurable through the ERP Offers & Packages module.',
      imageUrl: '/images/services/skincare/golden-botanical-facial.webp',
      imageIsConceptual: true,
      serviceIds: ['svc_editorial_blowout', 'svc_botanical_facial'],
      isDemoOffer: true,
    },
  ],
  faqs: [
    {
      id: 'faq_1',
      question: {
        en: 'How does the 5-minute appointment slot hold work?',
        si: 'මිනිත්තු 5ක තාවකාලික වේලාව වෙන්කිරීම ක්‍රියාත්මක වන්නේ කෙසේද?',
      },
      answer: {
        en: 'Once you select a date and time slot, our backend reserves that exact stylist window for 5 minutes while you review details and confirm. If the timer expires, the slot is automatically released back to live availability.',
        si: 'ඔබ දිනයක් සහ වේලාවක් තෝරාගත් පසු, විස්තර තහවුරු කරන තුරු මිනිත්තු 5ක් සඳහා එම ශිල්පියාගේ වේලාව ඔබ වෙනුවෙන් වෙන්ව පවතී.',
      },
    },
    {
      id: 'faq_2',
      question: {
        en: 'Can I book multiple services in one appointment?',
        si: 'එකම හමුවීමක් තුළ සේවාවන් කිහිපයක් වෙන්කරවා ගත හැකිද?',
      },
      answer: {
        en: 'Yes. Select as many services as you need in Step 1. Our scheduling engine automatically calculates total duration and reserves consecutive 60-minute slots when your ritual requires extended time.',
        si: 'ඔව්. පළමු පියවරේදී ඔබට අවශ්‍ය සේවාවන් කිහිපයක් තෝරාගත හැක. ඒ සඳහා අවශ්‍ය මුළු කාලය ස්වයංක්‍රීයව ගණනය වේ.',
      },
    },
    {
      id: 'faq_3',
      question: {
        en: 'How do I reschedule or cancel an appointment?',
        si: 'වෙන්කරවා ගත් හමුවීමක් වෙනස් කිරීම හෝ අවලංගු කිරීම කරන්නේ කෙසේද?',
      },
      answer: {
        en: 'Use the secure Manage Appointment link on your confirmation screen or sign in to your Customer Portal using your verified mobile number.',
        si: 'ඔබේ තහවුරු කිරීමේ තිරයේ ඇති Manage Appointment සබැඳිය හෝ පාරිභෝගික පිවිසුම හරහා පහසුවෙන් වෙනස් කළ හැක.',
      },
    },
    {
      id: 'faq_4',
      question: {
        en: 'Where is Salon FiveSeason located?',
        si: 'Salon FiveSeason පිහිටා ඇත්තේ කොහේද?',
      },
      answer: {
        en: 'We are located at Kuruduwatta, Akmeemana, Galle, Sri Lanka (80000), serving Galle and surrounding areas. Reach us on WhatsApp or phone at +94 75 833 7924.',
        si: 'අපගේ සැලෝන් ආයතනය ගාල්ල, අක්මීමන, කුරුඳුවත්ත (80000) හි පිහිටා ඇත. දුරකථන / WhatsApp: +94 75 833 7924.',
      },
    },
  ],
  gallery: [
    {
      id: 'gal_1',
      title: 'Textured Low Fade — Precision Craft',
      category: 'haircut',
      imageUrl: '/images/services/haircut/textured-low-fade-craft.webp',
      isConceptual: true,
      caption: 'Conceptual editorial photography — sharp fade and natural texture.',
    },
    {
      id: 'gal_2',
      title: 'The Atelier Sanctuary',
      category: 'interior',
      imageUrl: '/images/interior/atelier-sanctuary-concept.webp',
      isConceptual: true,
      caption: 'Conceptual architectural vision in obsidian stone, travertine, and botanicals.',
    },
    {
      id: 'gal_3',
      title: 'Editorial Silk Blowout',
      category: 'styling',
      imageUrl: '/images/services/styling/editorial-silk-blowout.webp',
      isConceptual: true,
      caption: 'Conceptual editorial styling — luminous sculpted movement.',
    },
    {
      id: 'gal_4',
      title: 'Dimensional Espresso Balayage',
      category: 'coloring',
      imageUrl: '/images/services/coloring/dimensional-espresso-balayage.webp',
      isConceptual: true,
      caption: 'Conceptual color artistry — warm espresso and champagne ribbons.',
    },
    {
      id: 'gal_5',
      title: 'Golden Botanical Facial Ritual',
      category: 'skincare',
      imageUrl: '/images/services/skincare/golden-botanical-facial.webp',
      isConceptual: true,
      caption: 'Conceptual skincare ritual — calm botanical radiance.',
    },
    {
      id: 'gal_6',
      title: 'Travertine Botanical Manicure',
      category: 'nails',
      imageUrl: '/images/services/nails/botanical-travertine-manicure.webp',
      isConceptual: true,
      caption: 'Conceptual nail care — refined sheer gloss finish.',
    },
    {
      id: 'gal_7',
      title: 'The Fifth Element Seasonal Campaign',
      category: 'campaign',
      imageUrl: '/images/campaigns/fifth-element-seasonal-campaign.webp',
      isConceptual: true,
      caption: 'Conceptual campaign imagery — Beyond Beauty. Beyond Seasons.',
    },
  ],
  developedBy: 'Harsh Apex Digital Solutions, Sri Lanka',
};

export const DEMO_SERVICES: ServiceItem[] = [
  {
    id: 'svc_textured_low_fade',
    slug: 'textured-low-fade',
    category: 'haircut',
    name: { en: 'Textured Low Fade', si: 'Textured Low Fade කොණ්ඩා කැපීම' },
    shortDescription: {
      en: 'Clean low fade. Natural texture. Sharp finish.',
      si: 'පිරිසිදු low fade. ස්වභාවික හැඩය. තියුණු නිමාව.',
    },
    description: {
      en: 'Signature Salon FiveSeason precision haircut combining seamless low-fade tapering with scissor-sculpted natural top texture and razor-sharp detailing.',
      si: 'Salon FiveSeason හි සුවිශේෂී කොණ්ඩා කැපීම — සියුම් fade තාක්ෂණය සහ ස්වභාවික හැඩය එක්කළ නවීන නිමාව.',
    },
    ritualSteps: [
      'Personal head-shape & texture consultation',
      'Precision low-fade gradient & scissor texturizing',
      'Warm towel refresh & matte editorial finish',
    ],
    baseDurationMinutes: 60,
    bufferMinutes: 0,
    basePriceLkr: 3500,
    priceLabel: 'Demo Rate · LKR 3,500',
    isDemoPricing: true,
    featured: true,
    imageUrl: '/images/services/haircut/textured-low-fade-craft.webp',
    imageIsConceptual: true,
    depositRequired: false,
    depositAmountLkr: 0,
    active: true,
  },
  {
    id: 'svc_beard_architecture',
    slug: 'beard-architecture-ritual',
    category: 'grooming',
    name: { en: 'Beard Architecture & Hot Towel', si: 'රැවුල හැඩගැන්වීම සහ උණුසුම් තුවා සත්කාරය' },
    shortDescription: {
      en: 'Sculpted beard contouring, steam towel preparation, and botanical oil finish.',
      si: 'නිරවද්‍ය රැවුල හැඩගැන්වීම සහ ශාකසාර තෙල් සත්කාරය.',
    },
    description: {
      en: 'Tailored facial-hair geometry designed to frame your jawline, paired with an aromatic hot-towel ritual and soothing botanical conditioning serum.',
      si: 'මුහුණේ හැඩයට ගැලපෙන පරිදි රැවුල හැඩගැන්වීම සහ සම සිසිල් කරන සත්කාරය.',
    },
    ritualSteps: [
      'Beard symmetry mapping & precision trim',
      'Botanical steam towel soften & straight-razor edge',
      'Cooling balm & champagne-gold beard oil finish',
    ],
    baseDurationMinutes: 60,
    bufferMinutes: 0,
    basePriceLkr: 2500,
    priceLabel: 'Demo Rate · LKR 2,500',
    isDemoPricing: true,
    featured: true,
    imageUrl: '/images/portraits/editorial-grooming-portrait.webp',
    imageIsConceptual: true,
    depositRequired: false,
    depositAmountLkr: 0,
    active: true,
  },
  {
    id: 'svc_editorial_blowout',
    slug: 'editorial-silk-blowout',
    category: 'styling',
    name: { en: 'Editorial Silk Blowout & Styling', si: 'සිල්ක් බ්ලෝඅවුට් සහ විලාසිතා' },
    shortDescription: {
      en: 'Weightless volume, mirror-like luster, and long-wear editorial waves.',
      si: 'දීප්තිමත් බව සහ දිගුකාලීන රැලි විලාසිතාව.',
    },
    description: {
      en: 'Bespoke cleansing ritual followed by tension-balanced brushwork and heat-protected sculpting for effortless movement that lasts across tropical humidity.',
      si: 'හිසකෙස් ආරක්ෂා කරමින් දීප්තිමත් සහ ස්වභාවික රැලි ලබාදෙන ප්‍රභූ විලාසිතා සත්කාරය.',
    },
    ritualSteps: [
      'Clarifying botanical cleanse & scalp massage',
      'Humidity-shield serum infusion',
      'Signature round-brush blowout & sculpted waves',
    ],
    baseDurationMinutes: 60,
    bufferMinutes: 0,
    basePriceLkr: 5500,
    priceLabel: 'Demo Rate · LKR 5,500',
    isDemoPricing: true,
    featured: true,
    imageUrl: '/images/services/styling/editorial-silk-blowout.webp',
    imageIsConceptual: true,
    depositRequired: false,
    depositAmountLkr: 0,
    active: true,
  },
  {
    id: 'svc_dimensional_balayage',
    slug: 'dimensional-espresso-balayage',
    category: 'coloring',
    name: { en: 'Dimensional Balayage & Gloss', si: 'Dimensional Balayage සහ වර්ණ ගැන්වීම' },
    shortDescription: {
      en: 'Hand-painted sunlit dimension tailored for South Asian hair tones (2-slot ritual).',
      si: 'ස්වභාවික ආලෝකය සහිත නවීන වර්ණ ගැන්වීමේ සත්කාරය.',
    },
    description: {
      en: 'An unhurried 120-minute bespoke color artistry session occupying two consecutive hourly slots. Includes bond-building protection and custom espresso-champagne toning.',
      si: 'පැය දෙකක සවිස්තරාත්මක වර්ණ ගැන්වීමේ සත්කාරය — හිසකෙස් ආරක්ෂාව සමඟ.',
    },
    ritualSteps: [
      'Skin-undertone & pigment consultation',
      'Hand-painted dimensional balayage with bond builder',
      'Custom gloss toning & silk finish',
    ],
    baseDurationMinutes: 120,
    bufferMinutes: 0,
    basePriceLkr: 18500,
    priceLabel: 'Demo Rate · LKR 18,500',
    isDemoPricing: true,
    featured: true,
    imageUrl: '/images/services/coloring/dimensional-espresso-balayage.webp',
    imageIsConceptual: true,
    depositRequired: true,
    depositAmountLkr: 3500,
    active: true,
  },
  {
    id: 'svc_botanical_facial',
    slug: 'golden-botanical-facial',
    category: 'skincare',
    name: { en: 'Golden Botanical Facial Ritual', si: 'රන් ශාකසාර මුහුණු සත්කාරය' },
    shortDescription: {
      en: 'Restorative lymphatic massage, botanical serum infusion, and radiant hydration.',
      si: 'සම පෝෂණය කරන ශාකසාර මුහුණු සත්කාරය.',
    },
    description: {
      en: 'A serene 60-minute skin-renewal ritual inspired by coastal botanicals—combining deep enzymatic cleansing, sculpting facial massage, and barrier-repair hydration.',
      si: 'සම ගැඹුරින් පිරිසිදු කර දීප්තිමත් බව ලබාදෙන මිනිත්තු 60ක සත්කාරය.',
    },
    ritualSteps: [
      'Double botanical oil & cream cleanse',
      'Sculpting lymphatic facial massage',
      'Golden serum infusion & cooling mineral mask',
    ],
    baseDurationMinutes: 60,
    bufferMinutes: 0,
    basePriceLkr: 7500,
    priceLabel: 'Demo Rate · LKR 7,500',
    isDemoPricing: true,
    featured: false,
    imageUrl: '/images/services/skincare/golden-botanical-facial.webp',
    imageIsConceptual: true,
    depositRequired: false,
    depositAmountLkr: 0,
    active: true,
  },
  {
    id: 'svc_spa_mani_pedi',
    slug: 'botanical-manicure-pedicure',
    category: 'nails',
    name: { en: 'Botanical Manicure & Pedicure', si: 'ශාකසාර මැනිකියුර් සහ පෙඩිකියුර්' },
    shortDescription: {
      en: 'Immaculate cuticle precision, warm mineral soak, and high-gloss sheer finish.',
      si: 'නියපොතු හැඩගැන්වීම සහ සම සුමුදු කරන සත්කාරය.',
    },
    description: {
      en: 'Detailed hand and foot care featuring botanical exfoliation, meticulous cuticle refinement, nourishing massage, and your choice of clean buff or luxury polish.',
      si: 'අත් සහ පාද සඳහා සුවදායී ශාකසාර සත්කාරය සහ නිය නිමාව.',
    },
    ritualSteps: [
      'Warm botanical mineral soak & exfoliation',
      'Precision cuticle & nail shaping',
      'Nourishing hand/foot massage & sheer gloss finish',
    ],
    baseDurationMinutes: 60,
    bufferMinutes: 0,
    basePriceLkr: 6000,
    priceLabel: 'Demo Rate · LKR 6,000',
    isDemoPricing: true,
    featured: false,
    imageUrl: '/images/services/nails/botanical-travertine-manicure.webp',
    imageIsConceptual: true,
    depositRequired: false,
    depositAmountLkr: 0,
    active: true,
  },
];

export const DEMO_STYLISTS: StylistProfile[] = [
  {
    id: 'sty_sachindra',
    slug: 'sachindra-sathsara',
    name: 'Sachindra Sathsara',
    role: { en: 'Founder & Principal Director', si: 'නිර්මාතෘ සහ ප්‍රධාන ශිල්පී' },
    bio: {
      en: 'Founder of Salon FiveSeason in Kuruduwatta, Akmeemana, Galle. Renowned for crisp textured low fades, bespoke beard architecture, and disciplined editorial craftsmanship.',
      si: 'ගාල්ල අක්මීමන කුරුඳුවත්ත Salon FiveSeason නිර්මාතෘ. නවීන කොණ්ඩා කැපීම සහ රැවුල හැඩගැන්වීමේ ප්‍රවීණයෙකි.',
    },
    specialties: ['Textured Low Fade', 'Beard Architecture', 'Precision Scissor Cuts', 'Editorial Grooming'],
    serviceIds: ['svc_textured_low_fade', 'svc_beard_architecture', 'svc_editorial_blowout'],
    avatarUrl: '/images/portraits/editorial-grooming-portrait.webp',
    imageIsConceptual: true,
    isVerifiedFounder: true,
    isDemoProfile: false,
    active: true,
  },
  {
    id: 'sty_demo_senior',
    slug: 'senior-stylist-atelier',
    name: 'Senior Stylist (ERP Demo Slot)',
    role: { en: 'Senior Hair & Color Specialist — Demo Profile', si: 'ජ්‍යෙෂ්ඨ විලාසිතා ශිල්පී (ආදර්ශ පැතිකඩ)' },
    bio: {
      en: 'Configurable team member slot synced with the FIVE SEASONS ERP Staff Directory. Replace with real stylist profile and photography in ERP.',
      si: 'ERP පද්ධතිය හරහා සැබෑ ශිල්පී විස්තර ඇතුළත් කළ හැකි ආදර්ශ පැතිකඩකි.',
    },
    specialties: ['Editorial Blowouts', 'Dimensional Balayage', 'Textured Low Fade', 'Occasion Styling'],
    serviceIds: ['svc_textured_low_fade', 'svc_editorial_blowout', 'svc_dimensional_balayage'],
    avatarUrl: '/images/services/styling/editorial-silk-blowout.webp',
    imageIsConceptual: true,
    isVerifiedFounder: false,
    isDemoProfile: true,
    active: true,
  },
  {
    id: 'sty_demo_ritual',
    slug: 'botanical-ritual-specialist',
    name: 'Ritual Specialist (ERP Demo Slot)',
    role: { en: 'Skincare, Color & Nail Care — Demo Profile', si: 'සම සහ නිය සත්කාර විශේෂඥ (ආදර්ශ පැතිකඩ)' },
    bio: {
      en: 'Configurable specialist slot managed through the FIVE SEASONS ERP. Supports skincare rituals, dimensional glossing, and botanical nail care.',
      si: 'සම, වර්ණ ගැන්වීම සහ නිය සත්කාර සඳහා ERP පද්ධතිය හරහා කළමනාකරණය වන පැතිකඩකි.',
    },
    specialties: ['Golden Botanical Facial', 'Botanical Manicure & Pedicure', 'Dimensional Balayage'],
    serviceIds: ['svc_dimensional_balayage', 'svc_botanical_facial', 'svc_spa_mani_pedi'],
    avatarUrl: '/images/services/skincare/golden-botanical-facial.webp',
    imageIsConceptual: true,
    isVerifiedFounder: false,
    isDemoProfile: true,
    active: true,
  },
];

const STAFF_PRICING: StaffServicePricing[] = [
  // Principal Director premium demo tier
  { stylistId: 'sty_sachindra', serviceId: 'svc_textured_low_fade', priceLkr: 4000, durationMinutes: 60, isDemoPricing: true },
  { stylistId: 'sty_sachindra', serviceId: 'svc_beard_architecture', priceLkr: 2800, durationMinutes: 60, isDemoPricing: true },
  { stylistId: 'sty_sachindra', serviceId: 'svc_editorial_blowout', priceLkr: 6000, durationMinutes: 60, isDemoPricing: true },
  // Senior & Ritual demo tiers
  { stylistId: 'sty_demo_senior', serviceId: 'svc_textured_low_fade', priceLkr: 3500, durationMinutes: 60, isDemoPricing: true },
  { stylistId: 'sty_demo_senior', serviceId: 'svc_editorial_blowout', priceLkr: 5500, durationMinutes: 60, isDemoPricing: true },
  { stylistId: 'sty_demo_senior', serviceId: 'svc_dimensional_balayage', priceLkr: 18500, durationMinutes: 120, isDemoPricing: true },
  { stylistId: 'sty_demo_ritual', serviceId: 'svc_dimensional_balayage', priceLkr: 17500, durationMinutes: 120, isDemoPricing: true },
  { stylistId: 'sty_demo_ritual', serviceId: 'svc_botanical_facial', priceLkr: 7500, durationMinutes: 60, isDemoPricing: true },
  { stylistId: 'sty_demo_ritual', serviceId: 'svc_spa_mani_pedi', priceLkr: 6000, durationMinutes: 60, isDemoPricing: true },
];

interface InternalHold {
  holdId: string;
  stylistId: string;
  stylistName: string;
  date: string;
  startTime: string;
  endTime: string;
  sessionKey: string;
  serviceIds: string[];
  expiresAtMs: number;
  consumed: boolean;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function fromMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function maskPhone(phone: string): string {
  const clean = phone.replace(/\s+/g, '');
  return clean.length >= 6 ? `${clean.slice(0, 3)}****${clean.slice(-3)}` : '****';
}

export class DevDemoBookingEngine {
  private bookings: BookingRecord[] = [];
  private holds: InternalHold[] = [];
  private idempotencyStore = new Map<string, unknown>();
  private customerProfile: CustomerProfile = {
    id: 'cust_demo_01',
    fullName: 'Guest Client (Demo Account)',
    phone: '0758337924',
    email: 'guest@example.com',
    preferredLanguage: 'en',
    notifications: {
      sms24hReminder: true,
      sms1hReminder: true,
      whatsappUpdates: true,
      promotionalOffers: false,
    },
  };

  constructor() {
    this.seedInitialDemoRecords();
  }

  public reset() {
    this.bookings = [];
    this.holds = [];
    this.idempotencyStore.clear();
    this.seedInitialDemoRecords();
  }

  private seedInitialDemoRecords() {
    const today = new Date();
    const tomorrow = new Date(today.getTime() + 86_400_000).toISOString().slice(0, 10);
    const past = new Date(today.getTime() - 14 * 86_400_000).toISOString().slice(0, 10);

    // Pre-seed one 09:00–10:00 booking on Sachindra tomorrow to demonstrate live slot locking
    this.bookings.push(
      {
        id: 'bkg_demo_seed_01',
        reference: 'FS-DEMO-0900',
        status: 'confirmed',
        date: tomorrow,
        startTime: '09:00',
        endTime: '10:00',
        stylistId: 'sty_sachindra',
        stylistName: 'Sachindra Sathsara',
        services: [{ serviceId: 'svc_textured_low_fade', name: 'Textured Low Fade', durationMinutes: 60, priceLkr: 4000 }],
        totalDurationMinutes: 60,
        totalPriceLkr: 4000,
        depositStatus: 'not_required',
        depositAmountLkr: 0,
        customerName: 'Reserved Client',
        customerPhoneMasked: '077****102',
        manageToken: 'demo_token_seed_01',
        smsConfirmationQueued: true,
        reminders: { before24h: true, before1h: true },
        createdAt: today.toISOString(),
        isDemoRecord: true,
      },
      {
        id: 'bkg_demo_past_01',
        reference: 'FS-DEMO-PAST',
        status: 'completed',
        date: past,
        startTime: '11:00',
        endTime: '12:00',
        stylistId: 'sty_sachindra',
        stylistName: 'Sachindra Sathsara',
        services: [{ serviceId: 'svc_textured_low_fade', name: 'Textured Low Fade', durationMinutes: 60, priceLkr: 4000 }],
        totalDurationMinutes: 60,
        totalPriceLkr: 4000,
        depositStatus: 'not_required',
        depositAmountLkr: 0,
        customerName: this.customerProfile.fullName,
        customerPhoneMasked: maskPhone(this.customerProfile.phone),
        manageToken: 'demo_token_past_01',
        smsConfirmationQueued: true,
        reminders: { before24h: true, before1h: true },
        createdAt: past,
        isDemoRecord: true,
      }
    );
  }

  private purgeExpiredHolds(nowMs = Date.now()) {
    this.holds = this.holds.filter((h) => !h.consumed && h.expiresAtMs > nowMs);
  }

  public getServices(): ServiceItem[] {
    return DEMO_SERVICES;
  }

  public getStylists(): StylistProfile[] {
    return DEMO_STYLISTS;
  }

  public getContent(): PublicBusinessContent {
    return VERIFIED_BUSINESS_CONTENT;
  }

  public getPricing(serviceIds: string[], stylistId: string | 'any'): PricingQuoteResponse {
    const selectedServices = DEMO_SERVICES.filter((s) => serviceIds.includes(s.id));
    const resolvedStylist =
      stylistId === 'any'
        ? DEMO_STYLISTS[0]
        : DEMO_STYLISTS.find((st) => st.id === stylistId) ?? DEMO_STYLISTS[0];

    const items = selectedServices.map((svc) => {
      const staffPrice = STAFF_PRICING.find(
        (p) => p.stylistId === resolvedStylist.id && p.serviceId === svc.id
      );
      return {
        serviceId: svc.id,
        serviceName: svc.name.en,
        stylistId: stylistId === 'any' ? 'any' : resolvedStylist.id,
        stylistName: stylistId === 'any' ? 'Any Available Stylist' : resolvedStylist.name,
        durationMinutes: staffPrice?.durationMinutes ?? svc.baseDurationMinutes,
        priceLkr: staffPrice?.priceLkr ?? (svc.basePriceLkr ?? 0),
        isDemoPricing: true,
      };
    });

    const totalDurationMinutes = items.reduce((acc, i) => acc + i.durationMinutes, 0);
    const subtotalLkr = items.reduce((acc, i) => acc + i.priceLkr, 0);
    const depositRequired = selectedServices.some((s) => s.depositRequired);
    const depositAmountLkr = selectedServices.reduce((acc, s) => acc + s.depositAmountLkr, 0);

    return {
      currency: 'LKR',
      items,
      totalDurationMinutes,
      subtotalLkr,
      depositRequired,
      depositAmountLkr,
      loyaltyPointsEarnedEstimate: Math.floor(subtotalLkr / 1000) * 10,
      isDemoPricing: true,
    };
  }

  public getAvailability(
    date: string,
    serviceIds: string[],
    stylistId: string | 'any',
    sessionKey?: string,
    nowMs = Date.now()
  ): AvailabilityResponse {
    this.purgeExpiredHolds(nowMs);
    const quote = this.getPricing(serviceIds, stylistId);
    const durationMinutes = Math.max(60, quote.totalDurationMinutes || 60);
    const interval = 60;
    const openMin = toMinutes('09:00');
    const closeMin = toMinutes('19:00');

    const candidateStylists =
      stylistId === 'any'
        ? DEMO_STYLISTS.filter(
            (st) => st.active && serviceIds.every((sid) => st.serviceIds.includes(sid) || serviceIds.length === 0)
          )
        : DEMO_STYLISTS.filter((st) => st.id === stylistId && st.active);

    const effectiveStylists = candidateStylists.length > 0 ? candidateStylists : DEMO_STYLISTS;
    const slots: TimeSlot[] = [];

    for (let cursor = openMin; cursor + durationMinutes <= closeMin; cursor += interval) {
      const endCursor = cursor + durationMinutes;
      const startTime = fromMinutes(cursor);
      const endTime = fromMinutes(endCursor);

      const availableStylistIds: string[] = [];
      let hasHoldByOther = false;
      let holdExpiresAt: string | undefined;

      for (const st of effectiveStylists) {
        const booked = this.bookings.some(
          (b) =>
            b.stylistId === st.id &&
            b.date === date &&
            b.status !== 'cancelled' &&
            overlaps(cursor, endCursor, toMinutes(b.startTime), toMinutes(b.endTime))
        );
        const held = this.holds.find(
          (h) =>
            h.stylistId === st.id &&
            h.date === date &&
            h.sessionKey !== sessionKey &&
            overlaps(cursor, endCursor, toMinutes(h.startTime), toMinutes(h.endTime))
        );
        if (!booked && !held) {
          availableStylistIds.push(st.id);
        } else if (!booked && held) {
          hasHoldByOther = true;
          holdExpiresAt = new Date(held.expiresAtMs).toISOString();
        }
      }

      slots.push({
        slotId: `${date}_${startTime}`,
        startTime,
        endTime,
        startIso: `${date}T${startTime}:00+05:30`,
        endIso: `${date}T${endTime}:00+05:30`,
        status: availableStylistIds.length > 0 ? 'available' : hasHoldByOther ? 'held' : 'unavailable',
        availableStylistIds,
        holdExpiresAt,
      });
    }

    return {
      date,
      slotIntervalMinutes: interval,
      openingHoursLabel: '09:00 – 19:00 (Demo · Configurable via ERP)',
      openingHoursConfiguredInErp: false,
      totalDurationMinutes: durationMinutes,
      consecutiveSlotsRequired: Math.ceil(durationMinutes / interval),
      slots,
      refreshedAt: new Date(nowMs).toISOString(),
    };
  }

  public createHold(req: BookingHoldRequest, idempotencyKey?: string, nowMs = Date.now()): BookingHoldResponse {
    if (idempotencyKey && this.idempotencyStore.has(idempotencyKey)) {
      return this.idempotencyStore.get(idempotencyKey) as BookingHoldResponse;
    }

    this.purgeExpiredHolds(nowMs);
    // Release any previous unconsumed hold by the same session
    this.holds = this.holds.filter((h) => h.sessionKey !== req.sessionKey);

    const availability = this.getAvailability(req.date, req.serviceIds, req.stylistId, req.sessionKey, nowMs);
    const targetSlot = availability.slots.find((s) => s.startTime === req.startTime);

    if (!targetSlot || targetSlot.status !== 'available' || targetSlot.availableStylistIds.length === 0) {
      throw new Error('Selected slot is no longer available. Please choose another time.');
    }

    const chosenStylistId =
      req.stylistId === 'any' ? targetSlot.availableStylistIds[0] : req.stylistId;
    const stylist = DEMO_STYLISTS.find((s) => s.id === chosenStylistId) ?? DEMO_STYLISTS[0];

    const ttlSeconds = 300; // 5-minute server-controlled reservation
    const expiresAtMs = nowMs + ttlSeconds * 1000;
    const holdId = `hold_${Math.random().toString(36).slice(2, 10)}`;

    this.holds.push({
      holdId,
      stylistId: stylist.id,
      stylistName: stylist.name,
      date: req.date,
      startTime: targetSlot.startTime,
      endTime: targetSlot.endTime,
      sessionKey: req.sessionKey,
      serviceIds: req.serviceIds,
      expiresAtMs,
      consumed: false,
    });

    const response: BookingHoldResponse = {
      holdId,
      resolvedStylistId: stylist.id,
      resolvedStylistName: stylist.name,
      date: req.date,
      startTime: targetSlot.startTime,
      endTime: targetSlot.endTime,
      expiresAt: new Date(expiresAtMs).toISOString(),
      ttlSeconds,
    };

    if (idempotencyKey) this.idempotencyStore.set(idempotencyKey, response);
    return response;
  }

  public createBooking(input: CreateBookingInput, idempotencyKey?: string, nowMs = Date.now()): BookingRecord {
    if (idempotencyKey && this.idempotencyStore.has(idempotencyKey)) {
      return this.idempotencyStore.get(idempotencyKey) as BookingRecord;
    }

    this.purgeExpiredHolds(nowMs);
    const hold = this.holds.find((h) => h.holdId === input.holdId && !h.consumed);
    if (!hold || hold.expiresAtMs <= nowMs) {
      throw new Error('Your 5-minute reservation hold has expired. Please select a time slot again.');
    }

    // Revalidate availability before confirmation (strict anti-double-booking)
    const startMin = toMinutes(hold.startTime);
    const endMin = toMinutes(hold.endTime);
    const conflict = this.bookings.some(
      (b) =>
        b.stylistId === hold.stylistId &&
        b.date === hold.date &&
        b.status !== 'cancelled' &&
        overlaps(startMin, endMin, toMinutes(b.startTime), toMinutes(b.endTime))
    );
    if (conflict) {
      throw new Error('Double-booking prevented: this stylist was just booked for that time.');
    }

    const quote = this.getPricing(input.serviceIds, hold.stylistId);
    const bookingId = `bkg_${Math.random().toString(36).slice(2, 10)}`;
    const reference = `FS-${hold.date.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
    const manageToken = `tok_${Math.random().toString(36).slice(2, 14)}`;

    const record: BookingRecord = {
      id: bookingId,
      reference,
      status: quote.depositRequired && input.depositOption === 'deposit_now' ? 'confirmed' : 'confirmed',
      date: hold.date,
      startTime: hold.startTime,
      endTime: hold.endTime,
      stylistId: hold.stylistId,
      stylistName: hold.stylistName,
      services: quote.items.map((i) => ({
        serviceId: i.serviceId,
        name: i.serviceName,
        durationMinutes: i.durationMinutes,
        priceLkr: i.priceLkr,
      })),
      totalDurationMinutes: quote.totalDurationMinutes,
      totalPriceLkr: quote.subtotalLkr,
      depositStatus: !quote.depositRequired
        ? 'not_required'
        : input.depositOption === 'deposit_now'
        ? 'paid'
        : 'pending',
      depositAmountLkr: quote.depositAmountLkr,
      customerName: input.customerName,
      customerPhoneMasked: maskPhone(input.customerPhone),
      customerEmail: input.customerEmail || undefined,
      manageToken,
      smsConfirmationQueued: true,
      reminders: { before24h: true, before1h: true },
      createdAt: new Date(nowMs).toISOString(),
      isDemoRecord: true,
    };

    hold.consumed = true;
    this.bookings.unshift(record);
    if (idempotencyKey) this.idempotencyStore.set(idempotencyKey, record);
    return record;
  }

  public getBookingByReference(reference: string): BookingRecord | undefined {
    return this.bookings.find((b) => b.reference.toLowerCase() === reference.toLowerCase());
  }

  public rescheduleBooking(bookingId: string, req: RescheduleRequest, nowMs = Date.now()): BookingRecord {
    const existing = this.bookings.find((b) => b.id === bookingId || b.reference === bookingId);
    if (!existing) throw new Error('Appointment not found.');

    this.purgeExpiredHolds(nowMs);
    const hold = this.holds.find((h) => h.holdId === req.holdId && !h.consumed);
    if (!hold) throw new Error('Hold expired. Please choose a new slot.');

    existing.date = hold.date;
    existing.startTime = hold.startTime;
    existing.endTime = hold.endTime;
    existing.stylistId = hold.stylistId;
    existing.stylistName = hold.stylistName;
    existing.status = 'rescheduled';
    hold.consumed = true;
    return { ...existing };
  }

  public cancelBooking(bookingId: string, _req: CancelBookingRequest): BookingRecord {
    const existing = this.bookings.find((b) => b.id === bookingId || b.reference === bookingId);
    if (!existing) throw new Error('Appointment not found.');
    existing.status = 'cancelled';
    return { ...existing };
  }

  public getCustomerBookings(): BookingRecord[] {
    return this.bookings.filter((b) => b.reference !== 'FS-DEMO-0900');
  }

  public getCustomerLoyalty(): LoyaltySummary {
    return {
      pointsBalance: 240,
      rewardValueLkr: 2400,
      tier: 'Botanical',
      pointsPerThousandLkr: 10,
      nextTierPointsRequired: 500,
      isDemoData: true,
      transactions: [
        {
          id: 'loy_1',
          date: new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10),
          type: 'earn',
          description: 'Textured Low Fade · Ref FS-DEMO-PAST (Demo)',
          points: 40,
          balanceAfter: 240,
        },
        {
          id: 'loy_2',
          date: new Date(Date.now() - 42 * 86_400_000).toISOString().slice(0, 10),
          type: 'earn',
          description: 'Welcome Tier Credit (Demo)',
          points: 200,
          balanceAfter: 200,
        },
      ],
    };
  }

  public getCustomerInvoices(): CustomerInvoice[] {
    return [
      {
        id: 'inv_demo_01',
        invoiceNumber: 'FS-INV-2026-0041',
        bookingReference: 'FS-DEMO-PAST',
        issuedAt: new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10),
        itemsSummary: 'Textured Low Fade — Sachindra Sathsara',
        totalLkr: 4000,
        paymentMethod: 'Card / Salon POS (Demo)',
        paymentStatus: 'paid',
        isDemoData: true,
      },
    ];
  }

  public getCustomerProfile(): CustomerProfile {
    return { ...this.customerProfile };
  }

  public updateCustomerProfile(patch: Partial<CustomerProfile>): CustomerProfile {
    this.customerProfile = {
      ...this.customerProfile,
      ...patch,
      notifications: {
        ...this.customerProfile.notifications,
        ...(patch.notifications ?? {}),
      },
    };
    return { ...this.customerProfile };
  }
}

export const devDemoEngine = new DevDemoBookingEngine();
