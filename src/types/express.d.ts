export type AuthUser = {
  id: string
  email: string
  role: 'patient' | 'professional' | 'admin'
  name: string
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser
  }
}
