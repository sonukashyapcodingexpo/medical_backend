import { env } from '../config/env.js'

/** Phase 1 OpenAPI — auth + public catalog frozen for client contracts. */
export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: `${env.APP_NAME} API`,
    version: '0.8.0',
    description:
      'HealthHome Cares production API. Production phases A–F: Agora calls (video + on_call audio), live location, payment providers, storage, Sentry hooks.',
  },
  servers: [{ url: env.APP_URL, description: env.NODE_ENV }],
  tags: [
    { name: 'Health' },
    { name: 'Auth' },
    { name: 'Catalog' },
    { name: 'Bookings' },
    { name: 'Payments' },
    { name: 'Cart' },
    { name: 'Admin' },
    { name: 'PaymentMethods' },
    { name: 'Messages' },
    { name: 'Support' },
    { name: 'Docs' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Liveness probe',
        responses: {
          '200': {
            description: 'Service is alive',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/SuccessEnvelope' },
              },
            },
          },
        },
      },
    },
    '/ready': {
      get: {
        tags: ['Health'],
        summary: 'Readiness probe (Mongo connected)',
        responses: {
          '200': { description: 'Ready to accept traffic' },
          '503': { description: 'Database not ready' },
        },
      },
    },
    [`${env.API_PREFIX}/auth/register`]: {
      post: {
        tags: ['Auth'],
        summary: 'Register a patient account',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/RegisterRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Registered; refresh token also set as httpOnly cookie',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AuthSuccess' },
              },
            },
          },
          '409': { description: 'Email already registered' },
        },
      },
    },
    [`${env.API_PREFIX}/auth/login`]: {
      post: {
        tags: ['Auth'],
        summary: 'Login',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/LoginRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Logged in',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AuthSuccess' },
              },
            },
          },
          '401': { description: 'Invalid credentials' },
        },
      },
    },
    [`${env.API_PREFIX}/auth/refresh`]: {
      post: {
        tags: ['Auth'],
        summary: 'Rotate refresh token and issue new access token',
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { refreshToken: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Refreshed' },
          '401': { description: 'Invalid refresh token' },
        },
      },
    },
    [`${env.API_PREFIX}/auth/logout`]: {
      post: {
        tags: ['Auth'],
        summary: 'Revoke current refresh session',
        responses: { '200': { description: 'Logged out' } },
      },
    },
    [`${env.API_PREFIX}/auth/logout-all`]: {
      post: {
        tags: ['Auth'],
        summary: 'Revoke all refresh sessions for the user',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'All sessions revoked' } },
      },
    },
    [`${env.API_PREFIX}/auth/me`]: {
      get: {
        tags: ['Auth'],
        summary: 'Current authenticated user',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Current user' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    [`${env.API_PREFIX}/auth/forgot`]: {
      post: {
        tags: ['Auth'],
        summary: 'Request password reset (always opaque success)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email'],
                properties: { email: { type: 'string', format: 'email' } },
              },
            },
          },
        },
        responses: { '200': { description: 'Accepted' } },
      },
    },
    [`${env.API_PREFIX}/auth/reset`]: {
      post: {
        tags: ['Auth'],
        summary: 'Reset password with one-time token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['token', 'password'],
                properties: {
                  token: { type: 'string' },
                  password: { type: 'string', minLength: 6 },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Password updated' },
          '400': { description: 'Invalid token' },
        },
      },
    },
    [`${env.API_PREFIX}/catalog/services`]: {
      get: {
        tags: ['Catalog'],
        summary: 'List hub services',
        parameters: [
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: { '200': { description: 'Service list' } },
      },
    },
    [`${env.API_PREFIX}/catalog/professionals`]: {
      get: {
        tags: ['Catalog'],
        summary: 'List public professionals',
        parameters: [
          { name: 'specialty', in: 'query', schema: { type: 'string' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'available', in: 'query', schema: { type: 'boolean' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: { '200': { description: 'Professional list (rating + reviewCount only)' } },
      },
    },
    [`${env.API_PREFIX}/catalog/professionals/{id}`]: {
      get: {
        tags: ['Catalog'],
        summary: 'Professional profile detail',
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'rajesh' },
          },
        ],
        responses: {
          '200': { description: 'Professional detail' },
          '404': { description: 'Not found' },
        },
      },
    },
    [`${env.API_PREFIX}/catalog/equipment`]: {
      get: {
        tags: ['Catalog'],
        summary: 'List equipment products',
        responses: { '200': { description: 'Equipment list' } },
      },
    },
    [`${env.API_PREFIX}/catalog/equipment/{id}`]: {
      get: {
        tags: ['Catalog'],
        summary: 'Equipment product detail',
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'hospital-bed' },
          },
        ],
        responses: {
          '200': { description: 'Equipment detail' },
          '404': { description: 'Not found' },
        },
      },
    },
    [`${env.API_PREFIX}/catalog/areas`]: {
      get: {
        tags: ['Catalog'],
        summary: 'Delhi NCR home-visit coverage areas',
        responses: { '200': { description: 'Area list' } },
      },
    },
    [`${env.API_PREFIX}/bookings`]: {
      post: {
        tags: ['Bookings'],
        summary: 'Create unpaid reservation (requires Idempotency-Key)',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '201': { description: 'PendingPayment reservation' },
          '409': { description: 'SLOT_TAKEN or conflict' },
        },
      },
      get: {
        tags: ['Bookings'],
        summary: 'List account bookings',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Booking list' } },
      },
    },
    [`${env.API_PREFIX}/bookings/{id}`]: {
      get: {
        tags: ['Bookings'],
        summary: 'Booking detail',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Booking' }, '404': { description: 'Not found' } },
      },
    },
    [`${env.API_PREFIX}/bookings/{id}/cancel`]: {
      post: {
        tags: ['Bookings'],
        summary: 'Cancel booking (not a refund)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Cancelled' } },
      },
    },
    [`${env.API_PREFIX}/bookings/{id}/track`]: {
      get: {
        tags: ['Bookings'],
        summary: 'Tracking timeline',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Track steps' } },
      },
    },
    [`${env.API_PREFIX}/payments/intent`]: {
      post: {
        tags: ['Payments'],
        summary: 'Create payment intent',
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Intent created' }, '409': { description: 'Not payable' } },
      },
    },
    [`${env.API_PREFIX}/payments/confirm`]: {
      post: {
        tags: ['Payments'],
        summary: 'Confirm mock payment (Idempotency-Key recommended)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Paid + target updated' },
          '409': { description: 'RESERVATION_EXPIRED or conflict' },
        },
      },
    },
    [`${env.API_PREFIX}/payments/webhook`]: {
      post: {
        tags: ['Payments'],
        summary: 'Mock provider webhook',
        responses: { '200': { description: 'Processed' } },
      },
    },
    [`${env.API_PREFIX}/cart`]: {
      get: {
        tags: ['Cart'],
        summary: 'Get equipment cart with quotes',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Cart' } },
      },
      put: {
        tags: ['Cart'],
        summary: 'Replace cart lines',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Updated cart' } },
      },
    },
    [`${env.API_PREFIX}/cart/checkout`]: {
      post: {
        tags: ['Cart'],
        summary: 'Checkout cart into unpaid equipment order (stock decrement)',
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Order created' }, '409': { description: 'OUT_OF_STOCK' } },
      },
    },
    [`${env.API_PREFIX}/admin/bookings/{id}/assign`]: {
      post: {
        tags: ['Admin'],
        summary: 'Assign professional to booking',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Assigned' } },
      },
    },
    [`${env.API_PREFIX}/payment-methods`]: {
      get: {
        tags: ['PaymentMethods'],
        summary: 'List saved payment methods (masked)',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Methods for current user' } },
      },
      post: {
        tags: ['PaymentMethods'],
        summary: 'Add UPI or masked card last4 (no full PAN)',
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Created' }, '400': { description: 'Validation' } },
      },
    },
    [`${env.API_PREFIX}/payment-methods/{id}/default`]: {
      post: {
        tags: ['PaymentMethods'],
        summary: 'Set default payment method',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Updated' }, '404': { description: 'Not found' } },
      },
    },
    [`${env.API_PREFIX}/payment-methods/{id}`]: {
      delete: {
        tags: ['PaymentMethods'],
        summary: 'Soft-delete payment method',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Deleted' }, '404': { description: 'Not found' } },
      },
    },
    [`${env.API_PREFIX}/messages/threads`]: {
      get: {
        tags: ['Messages'],
        summary: 'List message threads for current user',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Threads' } },
      },
      post: {
        tags: ['Messages'],
        summary: 'Create thread with peer',
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Created' }, '400': { description: 'Validation' } },
      },
    },
    [`${env.API_PREFIX}/messages/threads/{id}`]: {
      get: {
        tags: ['Messages'],
        summary: 'Get thread + messages (participants only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Thread' }, '403': { description: 'Not participant' } },
      },
    },
    [`${env.API_PREFIX}/messages/threads/{id}/messages`]: {
      post: {
        tags: ['Messages'],
        summary: 'Send message in thread',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '201': { description: 'Sent' }, '400': { description: 'Empty body' } },
      },
    },
    [`${env.API_PREFIX}/messages/threads/{id}/read`]: {
      post: {
        tags: ['Messages'],
        summary: 'Mark thread read',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'OK' } },
      },
    },
    [`${env.API_PREFIX}/support/tickets`]: {
      get: {
        tags: ['Support'],
        summary: 'List own support tickets',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Tickets' } },
      },
      post: {
        tags: ['Support'],
        summary: 'Create support ticket (emails via Resend when configured)',
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Created' }, '400': { description: 'Validation' } },
      },
    },
    [`${env.API_PREFIX}/docs.json`]: {
      get: {
        tags: ['Docs'],
        summary: 'OpenAPI document',
        responses: { '200': { description: 'OpenAPI JSON' } },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      SuccessEnvelope: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'OK' },
          data: {},
          meta: { type: 'object' },
        },
      },
      ErrorEnvelope: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string' },
          code: { type: 'string' },
          errors: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                field: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
          requestId: { type: 'string', format: 'uuid' },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['name', 'email', 'password'],
        properties: {
          name: { type: 'string', minLength: 2 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 6 },
          phone: { type: 'string' },
          city: { type: 'string' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string' },
        },
      },
      PublicUser: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string' },
          role: { type: 'string', enum: ['patient', 'professional', 'admin'] },
          phone: { type: 'string' },
          city: { type: 'string' },
        },
      },
      AuthSuccess: {
        allOf: [
          { $ref: '#/components/schemas/SuccessEnvelope' },
          {
            type: 'object',
            properties: {
              data: {
                type: 'object',
                properties: {
                  user: { $ref: '#/components/schemas/PublicUser' },
                  tokens: {
                    type: 'object',
                    properties: {
                      accessToken: { type: 'string' },
                      expiresIn: { type: 'string', example: '15m' },
                      tokenType: { type: 'string', example: 'Bearer' },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    },
  },
} as const
