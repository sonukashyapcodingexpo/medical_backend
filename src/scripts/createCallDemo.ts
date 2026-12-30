import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import bcrypt from 'bcrypt'
import mongoose, { Types } from 'mongoose'
import { env } from '../config/env.js'
import { ProfessionalApplication } from '../modules/applications/application.model.js'
import { Assignment } from '../modules/assignment/assignment.model.js'
import { User } from '../modules/auth/user.model.js'
import { Booking } from '../modules/bookings/booking.model.js'
import { todayInKolkataIso } from '../modules/common/schedule.js'
import { ProfessionalAccount } from '../modules/professionals/professionalAccount.model.js'
import { PatientProfile } from '../modules/users/patientProfile.model.js'

// Operator-only. No HTTP route, shared passwords, payment records or public doctor.
async function createCallDemo() {
  if (!process.argv.includes('--create')) throw new Error('Pass --create to provision a new pair of test logins.')
  const suffix = randomBytes(6).toString('hex')
  const professionalId = `call-demo-${suffix}`
  const now = new Date()
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60_000)
  const people = (['patient', 'professional'] as const).map((role) => ({
    _id: new Types.ObjectId(),
    name: role === 'patient' ? 'Demo Patient' : 'Demo Doctor',
    role,
    email: `${role}.${suffix}@calls.healthhome.example`,
    password: randomBytes(18).toString('base64url'),
  }))
  const [patient, doctor] = people
  const users = await Promise.all(people.map(async ({ password, ...person }) => ({
    ...person, passwordHash: await bcrypt.hash(password, env.BCRYPT_ROUNDS), callDemoExpiresAt: expires,
  })))
  const file = join(homedir(), `HealthHome-call-demo-${suffix}.txt`)
  const instructions = [
    'HealthHome private call test',
    'Use two separate browsers or devices. Open the same booking on both sides.',
    'Use only sample information. Neither booking requires checkout.',
    'Available until ' + expires.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST',
    ...people.flatMap(({ name, email, password, role }) => [
      '', name, `${env.WEB_ORIGIN}/?callDemo=${role}`, 'Email    ' + email, 'Password ' + password,
    ]),
    '', 'After signing in, open Demo audio call or Demo video call under Bookings.',
    'Allow device access when prompted. End call closes the room. Join again to start a fresh room.',
  ].join('\n')
  await mongoose.connect(env.MONGODB_URI, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000 })
  // Save the private file first so a successful commit always has recoverable credentials.
  await writeFile(file, instructions + '\n', { flag: 'wx', mode: 0o600 })
  await mongoose.connection.transaction(async (session) => {
    await User.insertMany(users, { session })
    const profile = await new PatientProfile({
      accountUserId: patient._id, name: patient.name, relation: 'Self', isDefault: true, isAccountHolder: true,
    }).save({ session })
    const application = await new ProfessionalApplication({
      accountUserId: doctor._id, role: 'doctor', status: 'approved',
      professionalPublicId: professionalId, steps: { demo: true }, reviewedAt: now,
    }).save({ session })
    await new ProfessionalAccount({
      accountUserId: doctor._id, applicationId: application._id,
      publicProfessionalId: professionalId, operationalState: 'active',
    }).save({ session })
    for (const mode of ['on_call', 'video'] as const) {
      const bookingId = new Types.ObjectId()
      const assignment = await new Assignment({
        bookingId, professionalId, status: 'accepted', model: 'platform', decidedAt: now,
        history: [{ status: 'accepted', at: now, note: 'Private test call' }],
      }).save({ session })
      await new Booking({
        _id: bookingId, accountUserId: patient._id, patientProfileId: profile._id,
        patientName: patient.name, professionalId, professionalName: doctor.name,
        currentAssignmentId: assignment._id, mode, kind: mode === 'video' ? 'video_consult' : 'on_call',
        serviceTitle: mode === 'video' ? 'Demo video call' : 'Demo audio call',
        slotKey: `call-demo:${professionalId}:${patient._id}:${mode}`,
        status: 'Active', pricePaise: 0, currency: 'INR', callDemoExpiresAt: expires,
        scheduledDate: todayInKolkataIso(now), scheduledSlotStart: '00:00', scheduledSlotEnd: '23:59',
        timeline: [{ at: now, status: 'Active', note: 'Private test call. No payment collected.' }],
      }).save({ session })
    }
  })
  console.log('Created private demo logins and two calls. Access file', file)
  console.log('Expires', expires.toISOString())
}

createCallDemo().catch((error: unknown) => {
  console.error('Demo creation failed', error instanceof Error ? error.name : 'Unknown error',
    (error as { code?: number })?.code ?? '')
  process.exitCode = 1
}).finally(() => mongoose.disconnect())
