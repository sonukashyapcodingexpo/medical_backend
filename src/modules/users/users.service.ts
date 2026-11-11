import { Types } from 'mongoose'
import { ApiError } from '../../utils/ApiError.js'
import { Address } from './address.model.js'
import { PatientProfile } from './patientProfile.model.js'

function serializeProfile(doc: InstanceType<typeof PatientProfile>) {
  const json = doc.toJSON() as Record<string, unknown> & { _id: Types.ObjectId }
  return {
    id: String(json._id),
    accountUserId: String(json.accountUserId),
    name: json.name,
    relation: json.relation,
    age: json.age,
    gender: json.gender,
    notes: json.notes,
    isDefault: json.isDefault,
    isAccountHolder: json.isAccountHolder,
    dateOfBirth: json.dateOfBirth,
  }
}

function serializeAddress(doc: InstanceType<typeof Address>) {
  const json = doc.toJSON() as Record<string, unknown> & { _id: Types.ObjectId }
  return {
    id: String(json._id),
    accountUserId: String(json.accountUserId),
    label: json.label,
    recipientName: json.recipientName,
    phone: json.phone,
    line1: json.line1,
    line2: json.line2,
    city: json.city,
    state: json.state,
    pincode: json.pincode,
    area: json.area,
    isDefault: json.isDefault,
  }
}

export async function ensureAccountHolderProfile(accountUserId: string, name: string) {
  const existing = await PatientProfile.findOne({
    accountUserId,
    isAccountHolder: true,
    deletedAt: null,
  })
  if (existing) return existing

  return PatientProfile.create({
    accountUserId,
    name,
    relation: 'Self',
    isDefault: true,
    isAccountHolder: true,
  })
}

export async function listPatients(accountUserId: string) {
  const rows = await PatientProfile.find({ accountUserId, deletedAt: null }).sort({
    isAccountHolder: -1,
    createdAt: 1,
  })
  return rows.map(serializeProfile)
}

export async function createPatient(
  accountUserId: string,
  input: {
    name: string
    relation?: string
    age?: number
    gender?: string
    notes?: string
    isDefault?: boolean
  },
) {
  if (input.isDefault) {
    await PatientProfile.updateMany(
      { accountUserId, deletedAt: null },
      { $set: { isDefault: false } },
    )
  }

  const created = await PatientProfile.create({
    accountUserId,
    name: input.name,
    relation: input.relation,
    age: input.age,
    gender: input.gender,
    notes: input.notes,
    isDefault: input.isDefault ?? false,
    isAccountHolder: false,
  })
  return serializeProfile(created)
}

export async function assertPatientOwned(accountUserId: string, patientProfileId: string) {
  if (!Types.ObjectId.isValid(patientProfileId)) {
    throw new ApiError(400, 'Invalid patientProfileId', { code: 'VALIDATION_ERROR' })
  }
  const profile = await PatientProfile.findOne({
    _id: patientProfileId,
    accountUserId,
    deletedAt: null,
  })
  if (!profile) {
    throw new ApiError(404, 'Patient profile not found', { code: 'PATIENT_NOT_FOUND' })
  }
  return profile
}

export async function listAddresses(accountUserId: string) {
  const rows = await Address.find({ accountUserId, deletedAt: null }).sort({
    isDefault: -1,
    createdAt: 1,
  })
  return rows.map(serializeAddress)
}

export async function createAddress(
  accountUserId: string,
  input: {
    label?: 'Home' | 'Work' | 'Other'
    recipientName: string
    phone?: string
    line1: string
    line2?: string
    city: string
    state?: string
    pincode: string
    area?: string
    isDefault?: boolean
  },
) {
  if (input.isDefault) {
    await Address.updateMany({ accountUserId, deletedAt: null }, { $set: { isDefault: false } })
  }
  const created = await Address.create({
    accountUserId,
    ...input,
    isDefault: input.isDefault ?? false,
  })
  return serializeAddress(created)
}

export async function assertAddressOwned(accountUserId: string, addressId: string) {
  if (!Types.ObjectId.isValid(addressId)) {
    throw new ApiError(400, 'Invalid addressId', { code: 'VALIDATION_ERROR' })
  }
  const address = await Address.findOne({ _id: addressId, accountUserId, deletedAt: null })
  if (!address) {
    throw new ApiError(404, 'Address not found', { code: 'ADDRESS_NOT_FOUND' })
  }
  return address
}
