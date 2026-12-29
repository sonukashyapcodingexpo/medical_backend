import { createHash } from 'node:crypto'
import mongoose, { Types } from 'mongoose'
import bcrypt from 'bcrypt'
import { env } from '../config/env.js'
import { User } from '../modules/auth/user.model.js'
import { PatientProfile } from '../modules/users/patientProfile.model.js'
import { Address } from '../modules/users/address.model.js'
import { Booking } from '../modules/bookings/booking.model.js'
import { EquipmentOrder } from '../modules/equipment/equipmentOrder.model.js'
import { Payment } from '../modules/payments/payment.model.js'
import { Invoice } from '../modules/finance/invoice.model.js'
import {
  createInvoiceForPaidPayment,
  getInvoiceDetail,
} from '../modules/finance/finance.service.js'

/** Stable IDs keep this demo seed repeatable without changing real records. */
function demoId(key: string) {
  return new Types.ObjectId(
    createHash('sha256')
      .update(`healthhome-demo-v1:${key}`)
      .digest('hex')
      .slice(0, 24),
  )
}

function isoDay(offset: number) {
  const day = new Date()
  day.setUTCHours(12, 0, 0, 0)
  day.setUTCDate(day.getUTCDate() + offset)
  return day.toISOString().slice(0, 10)
}

async function seedDemo() {
  if (env.NODE_ENV === 'production')
    throw new Error('Demo seeding is disabled in production')
  // Models are imported above, so regular connect is sufficient and does not rebuild indexes.
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 12000 })
  const accountId = demoId('customer')
  const patientId = demoId('patient')
  const addressId = demoId('address')
  const bookingOneId = demoId('doctor-booking')
  const bookingTwoId = demoId('nursing-booking')
  const orderId = demoId('equipment-order')
  const visitDate = isoDay(2)
  const pastDate = isoDay(-5)

  const demoEmail = 'sample.patient@healthhome.example'
  const existing = await User.findById(accountId)
  if (existing && existing.email !== demoEmail)
    throw new Error('Demo ID belongs to another user')
  const passwordHash = await bcrypt.hash('SamplePatient!2026', 10)
  await User.updateOne(
    { _id: accountId },
    {
      $set: { passwordHash },
      $setOnInsert: {
        _id: accountId,
        email: demoEmail,
        name: 'Sample Patient',
        city: 'New Delhi',
        role: 'patient',
      },
    },
    { upsert: true },
  )
  await PatientProfile.updateOne(
    { _id: patientId },
    {
      $setOnInsert: {
        _id: patientId,
        accountUserId: accountId,
        name: 'Sample Patient',
        relation: 'Self',
        isDefault: true,
        isAccountHolder: true,
      },
    },
    { upsert: true },
  )
  await Address.updateOne(
    { _id: addressId },
    {
      $setOnInsert: {
        _id: addressId,
        accountUserId: accountId,
        label: 'Home',
        recipientName: 'Sample Patient',
        line1: '12 Demo Lane',
        city: 'New Delhi',
        state: 'Delhi',
        pincode: '110001',
        area: 'Central Delhi',
        isDefault: true,
      },
    },
    { upsert: true },
  )

  const bookings = [
    {
      id: bookingOneId,
      kind: 'doctor_home',
      serviceTitle: 'Sample doctor home visit',
      professionalId: 'rajesh',
      professionalName: 'Dr. Rajesh Sharma',
      pricePaise: 79900,
      date: visitDate,
      start: '10:00',
      end: '10:15',
      status: 'Upcoming',
    },
    {
      id: bookingTwoId,
      kind: 'nursing',
      serviceTitle: 'Sample nursing care',
      professionalId: 'nurse-anjali',
      professionalName: 'Anjali Verma',
      pricePaise: 99900,
      date: pastDate,
      start: '11:00',
      end: '12:00',
      status: 'Completed',
    },
  ] as const
  for (const item of bookings) {
    const paymentId = demoId(`${item.kind}-payment`)
    await Booking.updateOne(
      { _id: item.id },
      {
        $setOnInsert: {
          _id: item.id,
          accountUserId: accountId,
          patientProfileId: patientId,
          addressId,
          kind: item.kind,
          status: item.status,
          serviceTitle: item.serviceTitle,
          professionalId: item.professionalId,
          professionalName: item.professionalName,
          patientName: 'Sample Patient',
          pricePaise: item.pricePaise,
          currency: 'INR',
          scheduledDate: item.date,
          scheduledSlotStart: item.start,
          scheduledSlotEnd: item.end,
          slotKey: `demo:${item.kind}:${item.date}:${item.start}`,
          mode: 'home',
          paymentId,
          addressLine: '12 Demo Lane, New Delhi 110001',
          serviceArea: 'Central Delhi',
          timeline: [
            { at: new Date(), status: item.status, note: 'Sample data' },
          ],
        },
      },
      { upsert: true },
    )
    await Payment.updateOne(
      { _id: paymentId },
      {
        $setOnInsert: {
          _id: paymentId,
          accountUserId: accountId,
          targetType: 'booking',
          targetId: String(item.id),
          amountPaise: item.pricePaise,
          currency: 'INR',
          provider: 'mock',
          status: 'paid',
          providerOrderId: `SAMPLE-${item.id}`,
          statusHistory: [
            {
              status: 'paid',
              at: new Date(),
              note: 'Sample payment. No money collected.',
            },
          ],
        },
      },
      { upsert: true },
    )
    const payment = await Payment.findById(paymentId)
    if (payment) await createInvoiceForPaidPayment(payment)
  }

  const orderPaymentId = demoId('equipment-payment')
  await EquipmentOrder.updateOne(
    { _id: orderId },
    {
      $setOnInsert: {
        _id: orderId,
        accountUserId: accountId,
        addressId,
        addressSnapshot: {
          recipientName: 'Sample Patient',
          line1: '12 Demo Lane',
          city: 'New Delhi',
          state: 'Delhi',
          pincode: '110001',
        },
        lines: [
          {
            lineId: 'sample-bed',
            productId: 'hospital-bed',
            name: 'Sample hospital bed rental',
            mode: 'rent',
            durationId: '7d',
            addonIds: [],
            qty: 1,
            unitPricePaise: 250000,
            addonPaise: 0,
            depositPaise: 150000,
            lineTotalPaise: 250000,
          },
        ],
        merchandisePaise: 250000,
        depositPaise: 150000,
        payablePaise: 400000,
        currency: 'INR',
        paymentStatus: 'paid',
        fulfillmentStatus: 'scheduled',
        paymentId: orderPaymentId,
        statusHistory: [
          { status: 'scheduled', at: new Date(), note: 'Sample data' },
        ],
      },
    },
    { upsert: true },
  )
  await Payment.updateOne(
    { _id: orderPaymentId },
    {
      $setOnInsert: {
        _id: orderPaymentId,
        accountUserId: accountId,
        targetType: 'equipment_order',
        targetId: String(orderId),
        amountPaise: 400000,
        currency: 'INR',
        provider: 'mock',
        status: 'paid',
        providerOrderId: `SAMPLE-${orderId}`,
        statusHistory: [
          {
            status: 'paid',
            at: new Date(),
            note: 'Sample payment. No money collected.',
          },
        ],
      },
    },
    { upsert: true },
  )
  const orderPayment = await Payment.findById(orderPaymentId)
  if (orderPayment) await createInvoiceForPaidPayment(orderPayment)
  const invoiceIds = [
    demoId('doctor_home-payment'),
    demoId('nursing-payment'),
    orderPaymentId,
  ]
  const invoices = await Invoice.find({
    paymentId: { $in: invoiceIds },
  }).select('invoiceNumber targetType grossPaise')
  if (invoices.length !== 3)
    throw new Error(`Expected 3 sample invoices, found ${invoices.length}`)
  for (const invoice of invoices) {
    const detail = await getInvoiceDetail(String(invoice._id))
    if (
      !detail.sample ||
      detail.lines.reduce((sum, line) => sum + line.amountPaise, 0) !==
        detail.grossPaise
    ) {
      throw new Error(
        `Sample invoice ${invoice.invoiceNumber} failed verification`,
      )
    }
  }
  console.log(
    JSON.stringify(
      {
        sampleCustomer: demoEmail,
        bookings: bookings.length,
        equipmentOrders: 1,
        invoices: invoices.map((row) => ({
          number: row.invoiceNumber,
          type: row.targetType,
          amountPaise: row.grossPaise,
        })),
      },
      null,
      2,
    ),
  )
}

seedDemo()
  .catch((error) => {
    console.error('Demo seed failed:', error.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await mongoose.disconnect()
  })
