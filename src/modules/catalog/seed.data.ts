import { inrToPaise } from '../../utils/money.js'
import type { CatalogKind, DelhiNcrArea, DoctorMode } from './catalog.types.js'

const weekdayWindows = [
  { day: 'Mon', from: '09:00', to: '13:00' },
  { day: 'Tue', from: '09:00', to: '13:00' },
  { day: 'Wed', from: '16:00', to: '20:00' },
  { day: 'Thu', from: '09:00', to: '13:00' },
  { day: 'Fri', from: '16:00', to: '20:00' },
  { day: 'Sat', from: '10:00', to: '14:00' },
]

type DoctorSeed = {
  id: string
  name: string
  specialty: string
  feeHomeInr: number
  feeVideoInr: number
  rating: number
  reviewCount: number
  experienceLabel: string
  distanceKm: number
  isAvailable: boolean
  imageUrl: string
  etaLabel: string
  qualification: string
  homeVisitAreas: DelhiNcrArea[]
  clinicArea: DelhiNcrArea
}

const doctorSeeds: DoctorSeed[] = [
  {
    id: 'rajesh',
    name: 'Dr. Rajesh Sharma',
    specialty: 'General Physician',
    feeHomeInr: 799,
    feeVideoInr: 499,
    rating: 4.8,
    reviewCount: 120,
    experienceLabel: '12 yrs exp',
    distanceKm: 2.1,
    isAvailable: true,
    imageUrl: '/images/doctor-rajesh.jpg',
    etaLabel: 'Available now',
    qualification: 'MBBS',
    homeVisitAreas: ['South Delhi', 'East Delhi', 'Noida'],
    clinicArea: 'South Delhi',
  },
  {
    id: 'priya',
    name: 'Dr. Priya Nair',
    specialty: 'General Physician',
    feeHomeInr: 749,
    feeVideoInr: 549,
    rating: 4.7,
    reviewCount: 98,
    experienceLabel: '9 yrs exp',
    distanceKm: 3.4,
    isAvailable: true,
    imageUrl: '/images/doctor-priya.jpg',
    etaLabel: 'In 10 mins',
    qualification: 'BDS',
    homeVisitAreas: ['West Delhi', 'North Delhi', 'Ghaziabad'],
    clinicArea: 'Noida',
  },
  {
    id: 'amit',
    name: 'Dr. Amit Verma',
    specialty: 'Cardiologist',
    feeHomeInr: 999,
    feeVideoInr: 699,
    rating: 4.6,
    reviewCount: 64,
    experienceLabel: '8 yrs exp',
    distanceKm: 4.0,
    isAvailable: true,
    imageUrl: '/images/doctor-amit.jpg',
    etaLabel: 'Available now',
    qualification: 'BAMS',
    homeVisitAreas: ['South Delhi', 'Noida', 'Greater Noida'],
    clinicArea: 'Ghaziabad',
  },
  {
    id: 'neha',
    name: 'Dr. Neha Kapoor',
    specialty: 'Dermatologist',
    feeHomeInr: 899,
    feeVideoInr: 599,
    rating: 4.9,
    reviewCount: 156,
    experienceLabel: '15 yrs exp',
    distanceKm: 1.8,
    isAvailable: false,
    imageUrl: '/images/doctor-neha.jpg',
    etaLabel: 'Next slot 6 PM',
    qualification: 'BHMS',
    homeVisitAreas: ['East Delhi', 'Ghaziabad'],
    clinicArea: 'East Delhi',
  },
  {
    id: 'kavya',
    name: 'Dr. Kavya Menon',
    specialty: 'Paediatrician',
    feeHomeInr: 849,
    feeVideoInr: 549,
    rating: 4.8,
    reviewCount: 110,
    experienceLabel: '11 yrs exp',
    distanceKm: 2.8,
    isAvailable: true,
    imageUrl: '/images/doctor-kavya.jpg',
    etaLabel: 'Available now',
    qualification: 'MBBS',
    homeVisitAreas: ['North Delhi', 'West Delhi', 'Noida'],
    clinicArea: 'West Delhi',
  },
  {
    id: 'arjun',
    name: 'Dr. Arjun Mehta',
    specialty: 'Orthopaedic Surgeon',
    feeHomeInr: 1099,
    feeVideoInr: 749,
    rating: 4.7,
    reviewCount: 88,
    experienceLabel: '14 yrs exp',
    distanceKm: 3.2,
    isAvailable: true,
    imageUrl: '/images/doctor-arjun.jpg',
    etaLabel: 'In 20 mins',
    qualification: 'Dietitian',
    homeVisitAreas: ['Greater Noida', 'Noida', 'South Delhi'],
    clinicArea: 'Greater Noida',
  },
]

const modes: DoctorMode[] = ['on_call', 'video', 'home_visit', 'clinic_visit']

const doctorProfessionalSeedDocs = doctorSeeds.map((d, i) => {
  const feeDemo = (amountInr: number) => ({
    amountPaise: inrToPaise(amountInr),
    priceStatus: 'demo' as const,
  })
  return {
    _id: d.id,
    role: 'doctor' as const,
    name: d.name,
    specialty: d.specialty,
    qualifications: [d.qualification],
    experienceLabel: d.experienceLabel,
    distanceKm: d.distanceKm,
    etaLabel: d.etaLabel,
    imageUrl: d.imageUrl,
    rating: d.rating,
    reviewCount: d.reviewCount,
    isAvailable: d.isAvailable,
    consultationMinutes: 15,
    clinicAddress: `${12 + i}, Community Clinic, ${d.clinicArea}`,
    homeVisitAreas: d.homeVisitAreas,
    availability: weekdayWindows.filter((_, idx) => idx % 2 === i % 2 || idx === i),
    modes,
    fees: {
      home_visit: feeDemo(d.feeHomeInr),
      clinic_visit: feeDemo(d.feeHomeInr),
      video: feeDemo(d.feeVideoInr),
      on_call: feeDemo(d.feeVideoInr),
    },
    active: true,
  }
})

type NurseSeed = {
  id: string
  name: string
  specialty: string
  qualifications: string[]
  experienceLabel: string
  distanceKm: number
  etaLabel: string
  imageUrl: string
  rating: number
  reviewCount: number
  isAvailable: boolean
  consultationMinutes: number
  clinicAddress: string
  homeVisitAreas: DelhiNcrArea[]
  feeHomeInr: number
}

const nurseSeeds: NurseSeed[] = [
  {
    id: 'nurse-anjali',
    name: 'Anjali Verma',
    specialty: 'Registered Nurse',
    qualifications: ['B.Sc Nursing', 'Delhi Nursing Council'],
    experienceLabel: '8 yrs exp',
    distanceKm: 1.6,
    etaLabel: 'Available now',
    imageUrl: '/images/assigned_nurse_anjali.jpg',
    rating: 4.9,
    reviewCount: 86,
    isAvailable: true,
    consultationMinutes: 60,
    clinicAddress: 'Home visits across South Delhi',
    homeVisitAreas: ['South Delhi', 'East Delhi', 'Noida'],
    feeHomeInr: 799,
  },
  {
    id: 'nurse-meera',
    name: 'Meera Iyer',
    specialty: 'Critical Care Nurse',
    qualifications: ['GNM', 'ICU certificate'],
    experienceLabel: '11 yrs exp',
    distanceKm: 2.4,
    etaLabel: 'In 20 mins',
    imageUrl: '/images/nurse_home_care.jpg',
    rating: 4.8,
    reviewCount: 64,
    isAvailable: true,
    consultationMinutes: 90,
    clinicAddress: 'Home visits across Noida',
    homeVisitAreas: ['Noida', 'Greater Noida', 'South Delhi'],
    feeHomeInr: 999,
  },
  {
    id: 'nurse-fatima',
    name: 'Fatima Khan',
    specialty: 'Elder Care Nurse',
    qualifications: ['B.Sc Nursing', 'Geriatric care'],
    experienceLabel: '6 yrs exp',
    distanceKm: 3.1,
    etaLabel: 'Available now',
    imageUrl: '/images/nurse_caring_elderly.jpg',
    rating: 4.7,
    reviewCount: 41,
    isAvailable: true,
    consultationMinutes: 60,
    clinicAddress: 'Home visits across West Delhi',
    homeVisitAreas: ['West Delhi', 'North Delhi', 'Ghaziabad'],
    feeHomeInr: 899,
  },
  {
    id: 'nurse-pooja',
    name: 'Pooja Singh',
    specialty: 'Wound Care Nurse',
    qualifications: ['GNM', 'Wound care certification'],
    experienceLabel: '9 yrs exp',
    distanceKm: 4.2,
    etaLabel: 'Next slot 5 PM',
    imageUrl: '/images/hero_nurse_clean.jpg',
    rating: 4.6,
    reviewCount: 33,
    isAvailable: false,
    consultationMinutes: 45,
    clinicAddress: 'Home visits across East Delhi',
    homeVisitAreas: ['East Delhi', 'Ghaziabad'],
    feeHomeInr: 749,
  },
]

const nurseModes: DoctorMode[] = ['home_visit']

export const nurseSeedDocs = nurseSeeds.map((n, i) => {
  const feeDemo = (amountInr: number) => ({
    amountPaise: inrToPaise(amountInr),
    priceStatus: 'demo' as const,
  })
  return {
    _id: n.id,
    role: 'nurse' as const,
    name: n.name,
    specialty: n.specialty,
    qualifications: n.qualifications,
    experienceLabel: n.experienceLabel,
    distanceKm: n.distanceKm,
    etaLabel: n.etaLabel,
    imageUrl: n.imageUrl,
    rating: n.rating,
    reviewCount: n.reviewCount,
    isAvailable: n.isAvailable,
    consultationMinutes: n.consultationMinutes,
    clinicAddress: n.clinicAddress,
    homeVisitAreas: n.homeVisitAreas,
    availability: weekdayWindows.filter((_, idx) => idx % 2 === i % 2 || idx === 0),
    modes: nurseModes,
    fees: {
      home_visit: feeDemo(n.feeHomeInr),
      clinic_visit: feeDemo(n.feeHomeInr),
      on_call: feeDemo(n.feeHomeInr),
    },
    active: true,
  }
})

type PhysioSeed = {
  id: string
  name: string
  specialty: string
  qualifications: string[]
  experienceLabel: string
  distanceKm: number
  etaLabel: string
  imageUrl: string
  rating: number
  reviewCount: number
  isAvailable: boolean
  consultationMinutes: number
  clinicAddress: string
  homeVisitAreas: DelhiNcrArea[]
  feeHomeInr: number
}

const physioSeeds: PhysioSeed[] = [
  {
    id: 'physio-neha',
    name: 'Neha Singh',
    specialty: 'Orthopedic Physiotherapist',
    qualifications: ['BPT', 'MPT Orthopedics'],
    experienceLabel: '10 yrs exp',
    distanceKm: 1.9,
    etaLabel: 'Available now',
    imageUrl: '/images/physio_neha_singh.jpg',
    rating: 4.9,
    reviewCount: 72,
    isAvailable: true,
    consultationMinutes: 45,
    clinicAddress: 'Home sessions across South Delhi',
    homeVisitAreas: ['South Delhi', 'East Delhi', 'Noida'],
    feeHomeInr: 999,
  },
  {
    id: 'physio-rahul',
    name: 'Rahul Mehra',
    specialty: 'Neuro Physiotherapist',
    qualifications: ['BPT', 'Neuro rehabilitation'],
    experienceLabel: '8 yrs exp',
    distanceKm: 2.7,
    etaLabel: 'In 25 mins',
    imageUrl: '/images/physiotherapy_home_care.jpg',
    rating: 4.7,
    reviewCount: 48,
    isAvailable: true,
    consultationMinutes: 60,
    clinicAddress: 'Home sessions across Noida',
    homeVisitAreas: ['Noida', 'Greater Noida', 'South Delhi'],
    feeHomeInr: 1299,
  },
  {
    id: 'physio-kavita',
    name: 'Kavita Rao',
    specialty: 'Geriatric Physiotherapist',
    qualifications: ['BPT', 'Geriatric mobility'],
    experienceLabel: '12 yrs exp',
    distanceKm: 3.3,
    etaLabel: 'Available now',
    imageUrl: '/images/physiotherapy_home_care.jpg',
    rating: 4.8,
    reviewCount: 55,
    isAvailable: true,
    consultationMinutes: 45,
    clinicAddress: 'Home sessions across West Delhi',
    homeVisitAreas: ['West Delhi', 'North Delhi', 'Ghaziabad'],
    feeHomeInr: 899,
  },
  {
    id: 'physio-arun',
    name: 'Arun Desai',
    specialty: 'Sports Physiotherapist',
    qualifications: ['BPT', 'Sports rehab'],
    experienceLabel: '7 yrs exp',
    distanceKm: 4.4,
    etaLabel: 'Next slot 6 PM',
    imageUrl: '/images/physio_neha_singh.jpg',
    rating: 4.6,
    reviewCount: 29,
    isAvailable: false,
    consultationMinutes: 45,
    clinicAddress: 'Home sessions across East Delhi',
    homeVisitAreas: ['East Delhi', 'Ghaziabad'],
    feeHomeInr: 1099,
  },
]

export const physioSeedDocs = physioSeeds.map((n, i) => {
  const feeDemo = (amountInr: number) => ({
    amountPaise: inrToPaise(amountInr),
    priceStatus: 'demo' as const,
  })
  return {
    _id: n.id,
    role: 'physiotherapist' as const,
    name: n.name,
    specialty: n.specialty,
    qualifications: n.qualifications,
    experienceLabel: n.experienceLabel,
    distanceKm: n.distanceKm,
    etaLabel: n.etaLabel,
    imageUrl: n.imageUrl,
    rating: n.rating,
    reviewCount: n.reviewCount,
    isAvailable: n.isAvailable,
    consultationMinutes: n.consultationMinutes,
    clinicAddress: n.clinicAddress,
    homeVisitAreas: n.homeVisitAreas,
    availability: weekdayWindows.filter((_, idx) => idx % 2 === i % 2 || idx === 0),
    modes: ['home_visit'] as DoctorMode[],
    fees: {
      home_visit: feeDemo(n.feeHomeInr),
      clinic_visit: feeDemo(n.feeHomeInr),
    },
    active: true,
  }
})

export const professionalSeedDocs = [
  ...doctorProfessionalSeedDocs,
  ...nurseSeedDocs,
  ...physioSeedDocs,
]

const nursingProcedureSeeds: ServiceSeed[] = [
  {
    id: 'nursing-iv',
    kind: 'nursing',
    title: 'IV Infusion',
    badge: 'At home',
    description: 'IV therapy and medication administration at home.',
    category: 'nursing',
    route: '/app/nursing',
    imageUrl: '/images/nurse_home_care.jpg',
    priceFromInr: 1500,
    rating: 4.8,
    bookingsLabel: '40+ bookings',
    sort: 110,
  },
  {
    id: 'nursing-injection',
    kind: 'nursing',
    title: 'Injection / IM–IV',
    badge: 'Prescribed',
    description: 'Trained nurse for prescribed injections.',
    category: 'nursing',
    route: '/app/nursing',
    imageUrl: '/images/assigned_nurse_anjali.jpg',
    priceFromInr: 499,
    rating: 4.7,
    bookingsLabel: '80+ bookings',
    sort: 120,
  },
  {
    id: 'nursing-wound',
    kind: 'nursing',
    title: 'Wound Dressing',
    badge: 'Sterile',
    description: 'Sterile surgical and chronic wound care.',
    category: 'nursing',
    route: '/app/nursing',
    imageUrl: '/images/nurse_caring_elderly.jpg',
    priceFromInr: 800,
    rating: 4.9,
    bookingsLabel: '55+ bookings',
    sort: 130,
  },
  {
    id: 'nursing-vitals',
    kind: 'nursing',
    title: 'Vital Monitoring',
    badge: 'Home check',
    description: 'BP, sugar, SpO₂ and vitals check at home.',
    category: 'nursing',
    route: '/app/nursing',
    imageUrl: '/images/hero_nurse_clean.jpg',
    priceFromInr: 599,
    rating: 4.6,
    bookingsLabel: '30+ bookings',
    sort: 140,
  },
  {
    id: 'nursing-elder',
    kind: 'nursing',
    title: 'Elderly Nursing Visit',
    badge: 'Older adults',
    description: 'General nursing support for older adults.',
    category: 'nursing',
    route: '/app/nursing',
    imageUrl: '/images/nurse_caring_elderly.jpg',
    priceFromInr: 1100,
    rating: 4.8,
    bookingsLabel: '25+ bookings',
    sort: 150,
  },
  {
    id: 'nursing-post-surgery',
    kind: 'nursing',
    title: 'Post-Surgery Nursing',
    badge: 'Recovery',
    description: 'Recovery care, dressing and medication help.',
    category: 'nursing',
    route: '/app/nursing',
    imageUrl: '/images/nurse_home_care.jpg',
    priceFromInr: 1400,
    rating: 4.7,
    bookingsLabel: '18+ bookings',
    sort: 160,
  },
]

export const nursingProcedureSeedDocs = nursingProcedureSeeds.map((s) => ({
  _id: s.id,
  kind: s.kind,
  slug: s.id,
  title: s.title,
  subtitle: s.badge,
  description: s.description,
  category: s.category,
  badge: s.badge,
  route: s.route,
  pricePaise: inrToPaise(s.priceFromInr),
  priceUnit: 'from',
  priceStatus: 'demo' as const,
  imageUrl: s.imageUrl,
  rating: s.rating,
  bookingsLabel: s.bookingsLabel,
  popular: false,
  active: true,
  sort: s.sort,
}))

const physioSessionSeeds: ServiceSeed[] = [
  {
    id: 'physio-ortho',
    kind: 'physiotherapy',
    title: 'Orthopedic physio',
    badge: 'Per session',
    description: 'Joint pain, post-fracture and sports recovery.',
    category: 'physiotherapy',
    route: '/app/physiotherapy',
    imageUrl: '/images/physiotherapy_home_care.jpg',
    priceFromInr: 999,
    rating: 4.8,
    bookingsLabel: '60+ bookings',
    sort: 210,
  },
  {
    id: 'physio-neuro',
    kind: 'physiotherapy',
    title: 'Neuro rehabilitation',
    badge: 'Per session',
    description: 'Stroke and neurological recovery support.',
    category: 'physiotherapy',
    route: '/app/physiotherapy',
    imageUrl: '/images/physio_neha_singh.jpg',
    priceFromInr: 1299,
    rating: 4.7,
    bookingsLabel: '28+ bookings',
    sort: 220,
  },
  {
    id: 'physio-geriatric',
    kind: 'physiotherapy',
    title: 'Geriatric mobility',
    badge: 'Per session',
    description: 'Balance, strength and fall prevention.',
    category: 'physiotherapy',
    route: '/app/physiotherapy',
    imageUrl: '/images/physiotherapy_home_care.jpg',
    priceFromInr: 899,
    rating: 4.8,
    bookingsLabel: '22+ bookings',
    sort: 230,
  },
]

export const physioSessionSeedDocs = physioSessionSeeds.map((s) => ({
  _id: s.id,
  kind: s.kind,
  slug: s.id,
  title: s.title,
  subtitle: s.badge,
  description: s.description,
  category: s.category,
  badge: s.badge,
  route: s.route,
  pricePaise: inrToPaise(s.priceFromInr),
  priceUnit: 'session',
  priceStatus: 'demo' as const,
  imageUrl: s.imageUrl,
  rating: s.rating,
  bookingsLabel: s.bookingsLabel,
  popular: false,
  active: true,
  sort: s.sort,
}))

type ServiceSeed = {
  id: string
  kind: CatalogKind
  title: string
  badge: string
  description: string
  category: string
  route: string
  imageUrl: string
  priceFromInr: number
  rating: number
  bookingsLabel: string
  popular?: boolean
  sort: number
}

const serviceSeeds: ServiceSeed[] = [
  {
    id: 'nursing',
    kind: 'nursing',
    title: 'Nurse at Home',
    badge: '8 / 12 / 24 hour care',
    description:
      'Professional nursing care for recovery, elderly support, and medical assistance.',
    category: 'Clinical Care',
    route: '/app/nursing',
    imageUrl: '/images/nurse-home-care.jpg',
    priceFromInr: 999,
    rating: 4.9,
    bookingsLabel: '120+ bookings',
    popular: true,
    sort: 10,
  },
  {
    id: 'doctors',
    kind: 'doctor_home',
    title: 'Doctor Home Visit',
    badge: 'Experienced doctors',
    description: 'Experienced doctors visit your home for consultation and treatment.',
    category: 'Clinical Care',
    route: '/app/doctors',
    imageUrl: '/images/doctor-rajesh.jpg',
    priceFromInr: 799,
    rating: 4.8,
    bookingsLabel: '200+ bookings',
    sort: 20,
  },
  {
    id: 'video',
    kind: 'video_consult',
    title: 'Video Consultation',
    badge: 'Talk to a doctor online',
    description: 'Consult doctors online from the comfort of your home.',
    category: 'Clinical Care',
    route: '/app/video-consult',
    imageUrl: '/images/doctor-rajesh.jpg',
    priceFromInr: 499,
    rating: 4.7,
    bookingsLabel: '350+ bookings',
    sort: 30,
  },
  {
    id: 'physio',
    kind: 'physiotherapy',
    title: 'Physiotherapy at Home',
    badge: 'Orthopedic & neuro',
    description: 'Personalized physiotherapy sessions for recovery and mobility.',
    category: 'Clinical Care',
    route: '/app/physiotherapy',
    imageUrl: '/images/physio-home.jpg',
    priceFromInr: 699,
    rating: 4.9,
    bookingsLabel: '180+ bookings',
    sort: 40,
  },
  {
    id: 'diagnostics',
    kind: 'diagnostics',
    title: 'Diagnostic Imaging',
    badge: 'NABL accredited labs',
    description: 'Lab tests, X-Ray and ECG collected at your doorstep.',
    category: 'Diagnostics',
    route: '/app/diagnostics',
    imageUrl: '/images/bp-monitor.jpg',
    priceFromInr: 399,
    rating: 4.6,
    bookingsLabel: '90+ bookings',
    sort: 50,
  },
  {
    id: 'caregiver',
    kind: 'caregiver',
    title: 'Patient Attendant / Caregiver',
    badge: 'Daily care & support',
    description: 'Compassionate caregivers for daily assistance and support.',
    category: 'Support',
    route: '/app/caregiver',
    imageUrl: '/images/nurse-caring-elderly.jpg',
    priceFromInr: 1199,
    rating: 4.8,
    bookingsLabel: '75+ bookings',
    sort: 60,
  },
  {
    id: 'equipment',
    kind: 'equipment',
    title: 'Medical Equipment Rental',
    badge: 'Hospital beds, oxygen concentrators',
    description: 'Rent hospital beds, oxygen concentrators and more.',
    category: 'Equipment',
    route: '/app/equipment',
    imageUrl: '/images/equipment.jpg',
    priceFromInr: 499,
    rating: 4.5,
    bookingsLabel: '60+ bookings',
    sort: 70,
  },
]

export const catalogItemSeedDocs = serviceSeeds.map((s) => ({
  _id: s.id,
  kind: s.kind,
  slug: s.id,
  title: s.title,
  subtitle: s.badge,
  description: s.description,
  category: s.category,
  badge: s.badge,
  route: s.route,
  pricePaise: inrToPaise(s.priceFromInr),
  priceUnit: s.kind === 'equipment' ? '/day' : 'from',
  priceStatus: 'demo' as const,
  imageUrl: s.imageUrl,
  rating: s.rating,
  bookingsLabel: s.bookingsLabel,
  popular: s.popular ?? false,
  active: true,
  sort: s.sort,
}))

type EquipmentSeed = {
  id: string
  name: string
  subtitle: string
  description: string
  category: 'Mobility' | 'Monitoring' | 'Respiratory' | 'Beds'
  imageUrl: string
  modes: Array<'buy' | 'rent'>
  purchasePriceInr?: number
  mrpInr?: number
  rentalRatesInr?: Partial<Record<'24h' | '7d' | '30d', number>>
  depositPerUnitInr?: number
  defaultDurationId?: '24h' | '7d' | '30d'
  stock: number
  maxQty: number
  fulfillmentNote: string
  features: string[]
  addons: Array<{
    id: string
    name: string
    priceInr: number
    charge: 'once' | 'per_unit'
    modes: Array<'buy' | 'rent'>
  }>
}

const equipmentSeeds: EquipmentSeed[] = [
  {
    id: 'hospital-bed',
    name: 'Hospital bed',
    subtitle: 'Adjustable home-care bed with side rails',
    description:
      'Semi-Fowler hospital bed for home recovery. Side rails and a mattress platform are included. This is a sample rental, not a confirmed clinical hire.',
    category: 'Beds',
    imageUrl: '/images/hospital_bed.jpg',
    modes: ['rent'],
    rentalRatesInr: { '24h': 1800, '7d': 2500, '30d': 7000 },
    depositPerUnitInr: 1500,
    defaultDurationId: '7d',
    stock: 4,
    maxQty: 3,
    fulfillmentNote: 'Sample delivery in Delhi NCR. The bed is collected on the return date.',
    features: [
      'Adjustable backrest',
      'Side rails included',
      'Refundable deposit per bed',
      '7-day rate is the usual sample plan',
    ],
    addons: [
      { id: 'setup', name: 'Home setup', priceInr: 199, charge: 'once', modes: ['rent'] },
      {
        id: 'consumable',
        name: 'Consumables kit',
        priceInr: 149,
        charge: 'per_unit',
        modes: ['rent'],
      },
    ],
  },
  {
    id: 'wheelchair',
    name: 'Manual wheelchair',
    subtitle: 'Foldable frame for indoor and outdoor use',
    description: 'Lightweight folding wheelchair for short-term home use. Sample rental only.',
    category: 'Mobility',
    imageUrl: '/images/wheelchair.jpg',
    modes: ['rent'],
    rentalRatesInr: { '24h': 400, '7d': 1200, '30d': 2800 },
    depositPerUnitInr: 600,
    defaultDurationId: '7d',
    stock: 6,
    maxQty: 2,
    fulfillmentNote: 'Sample delivery in Delhi NCR. Collected on the return date.',
    features: ['Foldable frame', 'Hand brakes', 'Refundable deposit per chair'],
    addons: [
      { id: 'cushion', name: 'Seat cushion', priceInr: 99, charge: 'per_unit', modes: ['rent'] },
    ],
  },
  {
    id: 'walker',
    name: 'Walking frame',
    subtitle: 'Stable support for recovery',
    description:
      'Aluminium walking frame. Sample rentals start at 7 days because a one-day hire is not offered for this item.',
    category: 'Mobility',
    imageUrl: '/images/walker.jpg',
    modes: ['rent'],
    rentalRatesInr: { '7d': 800, '30d': 1800 },
    depositPerUnitInr: 400,
    defaultDurationId: '7d',
    stock: 8,
    maxQty: 2,
    fulfillmentNote: 'Sample delivery in Delhi NCR. Collected on the return date.',
    features: ['Rubber tips', 'Height adjustment', 'No 24-hour rental on this item'],
    addons: [],
  },
  {
    id: 'oxygen-concentrator',
    name: 'Oxygen concentrator',
    subtitle: 'Home unit with setup on delivery',
    description:
      'Sample home oxygen concentrator. It is rented for 7 or 30 days only, because delivery includes setup and a one-hour hire is not offered.',
    category: 'Respiratory',
    imageUrl: '/images/oxygen_concentrator.jpg',
    modes: ['rent'],
    rentalRatesInr: { '7d': 4500, '30d': 12000 },
    depositPerUnitInr: 5000,
    defaultDurationId: '7d',
    stock: 2,
    maxQty: 1,
    fulfillmentNote: 'Sample technician delivery in Delhi NCR. Collected on the return date.',
    features: ['Setup on delivery', '7-day minimum', 'Refundable deposit', 'Not an hourly rental'],
    addons: [
      { id: 'setup', name: 'Setup visit', priceInr: 499, charge: 'once', modes: ['rent'] },
      { id: 'cannula', name: 'Cannula pack', priceInr: 299, charge: 'per_unit', modes: ['rent'] },
    ],
  },
  {
    id: 'bp-monitor',
    name: 'Home BP monitor',
    subtitle: 'Upper-arm monitor for home readings',
    description:
      'Sample purchase of a home blood-pressure monitor. You keep the device. There is no rental and no deposit.',
    category: 'Monitoring',
    imageUrl: '/images/bp_monitor_omron.jpg',
    modes: ['buy'],
    purchasePriceInr: 2499,
    mrpInr: 2999,
    stock: 12,
    maxQty: 3,
    fulfillmentNote:
      'Sample delivery in Delhi NCR. This is a purchase, so nothing is collected later.',
    features: ['One-touch reading', 'Purchase only', 'Sample MRP shown for this selling price'],
    addons: [],
  },
  {
    id: 'pulse-ox',
    name: 'Pulse oximeter',
    subtitle: 'Fingertip SpO2 and pulse display',
    description:
      'Sample purchase of a fingertip pulse oximeter. You keep the device. There is no rental and no deposit.',
    category: 'Monitoring',
    imageUrl: '/images/pulse_oximeter_product.jpg',
    modes: ['buy'],
    purchasePriceInr: 1299,
    mrpInr: 1699,
    stock: 15,
    maxQty: 4,
    fulfillmentNote:
      'Sample delivery in Delhi NCR. This is a purchase, so nothing is collected later.',
    features: ['SpO2 and pulse', 'Purchase only', 'Pocket size'],
    addons: [],
  },
]

export const equipmentSeedDocs = equipmentSeeds.map((e) => ({
  _id: e.id,
  name: e.name,
  subtitle: e.subtitle,
  description: e.description,
  category: e.category,
  imageUrl: e.imageUrl,
  modes: e.modes,
  purchasePricePaise: e.purchasePriceInr != null ? inrToPaise(e.purchasePriceInr) : undefined,
  mrpPaise: e.mrpInr != null ? inrToPaise(e.mrpInr) : undefined,
  rentalRatesPaise: e.rentalRatesInr
    ? Object.fromEntries(
        Object.entries(e.rentalRatesInr).map(([k, v]) => [k, inrToPaise(v as number)]),
      )
    : undefined,
  depositPerUnitPaise:
    e.depositPerUnitInr != null ? inrToPaise(e.depositPerUnitInr) : undefined,
  defaultDurationId: e.defaultDurationId,
  addons: e.addons.map((a) => ({
    id: a.id,
    name: a.name,
    pricePaise: inrToPaise(a.priceInr),
    charge: a.charge,
    modes: a.modes,
  })),
  stock: e.stock,
  maxQty: e.maxQty,
  fulfillmentNote: e.fulfillmentNote,
  features: e.features,
  priceStatus: 'demo' as const,
  published: true,
}))
