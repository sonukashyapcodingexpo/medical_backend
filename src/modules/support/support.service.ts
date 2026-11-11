import { Types } from 'mongoose'
import { ApiError } from '../../utils/ApiError.js'
import { User } from '../auth/user.model.js'
import { sendEmail } from '../notifications/providers/delivery.providers.js'
import { SupportTicket } from './support.model.js'

function serialize(doc: InstanceType<typeof SupportTicket>) {
  const json = doc.toJSON() as Record<string, unknown> & { _id: Types.ObjectId }
  return {
    id: String(json._id),
    subject: json.subject,
    body: json.body,
    status: json.status,
    createdAt: (json as { createdAt?: Date }).createdAt?.toISOString?.(),
  }
}

export async function listTickets(userId: string) {
  const rows = await SupportTicket.find({ userId }).sort({ createdAt: -1 }).limit(50)
  return rows.map(serialize)
}

export async function createTicket(userId: string, input: { subject: string; body: string }) {
  if (input.subject.trim().length < 3 || input.body.trim().length < 5) {
    throw new ApiError(400, 'Subject and message required', { code: 'VALIDATION_ERROR' })
  }
  const ticket = await SupportTicket.create({
    userId,
    subject: input.subject.trim(),
    body: input.body.trim(),
    status: 'open',
  })
  const user = await User.findById(userId).select('email name')
  await sendEmail({
    to: 'support@healthhome.care',
    subject: `[Support] ${ticket.subject}`,
    text: `From: ${user?.name ?? userId} <${user?.email ?? 'unknown'}>\n\n${ticket.body}\n\nTicket: ${ticket._id}`,
  })
  return serialize(ticket)
}
