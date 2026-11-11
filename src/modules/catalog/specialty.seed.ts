/** Default clinical specialties — managed afterwards via SuperAdmin. */
export const DEFAULT_SPECIALTIES: Array<{ name: string; subtitle: string; sort: number }> = [
  { name: 'General Physician', subtitle: 'Fever, infections, common illnesses', sort: 0 },
  { name: 'Cardiologist', subtitle: 'Heart diseases', sort: 1 },
  { name: 'Dermatologist', subtitle: 'Skin, hair and nail problems', sort: 2 },
  { name: 'Neurologist', subtitle: 'Brain and nerve disorders', sort: 3 },
  { name: 'Orthopaedic Surgeon', subtitle: 'Bones, joints and fractures', sort: 4 },
  { name: 'ENT Specialist', subtitle: 'Ear, nose and throat', sort: 5 },
  { name: 'Ophthalmologist', subtitle: 'Eye diseases and eye surgery', sort: 6 },
  { name: 'Dentist', subtitle: 'Teeth and gums', sort: 7 },
  { name: 'Orthodontist', subtitle: 'Braces and teeth alignment', sort: 8 },
  { name: 'Gynaecologist', subtitle: 'Female reproductive health', sort: 9 },
  { name: 'Obstetrician', subtitle: 'Pregnancy and childbirth', sort: 10 },
  { name: 'Paediatrician', subtitle: "Babies and children's health", sort: 11 },
  { name: 'Psychiatrist', subtitle: 'Mental health conditions', sort: 12 },
  { name: 'Psychologist', subtitle: 'Psychological assessment and therapy', sort: 13 },
  { name: 'Gastroenterologist', subtitle: 'Digestive system and liver', sort: 14 },
  { name: 'Nephrologist', subtitle: 'Kidney diseases', sort: 15 },
  { name: 'Urologist', subtitle: 'Urinary tract and male reproductive health', sort: 16 },
  { name: 'Pulmonologist', subtitle: 'Lungs and respiratory diseases', sort: 17 },
  { name: 'Endocrinologist', subtitle: 'Hormones, thyroid and diabetes', sort: 18 },
  { name: 'Oncologist', subtitle: 'Cancer', sort: 19 },
  { name: 'Rheumatologist', subtitle: 'Arthritis and autoimmune diseases', sort: 20 },
  { name: 'Haematologist', subtitle: 'Blood disorders', sort: 21 },
  { name: 'Radiologist', subtitle: 'X-rays, CT scans and MRI', sort: 22 },
  { name: 'Pathologist', subtitle: 'Laboratory tests and diagnosis', sort: 23 },
  { name: 'Physiotherapist', subtitle: 'Movement and rehabilitation', sort: 24 },
]

export function specialtyIdFromName(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64)
}
