import path from 'node:path';
import { fileURLToPath } from 'node:url';
import swaggerJsdoc from 'swagger-jsdoc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const routesGlob = path.join(__dirname, '..', 'routes', '*.js').replace(/\\/g, '/');

const options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Event Ticketing System API',
      version: '1.0.0',
      description:
        'Modular monolith REST API for event management, VIP/Regular ticket tiers, atomic reservations, promo codes, payments, refunds, and organizer earnings.',
    },
    servers: [
      {
        url: '/api/v1',
        description: 'API v1',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
      schemas: {
        CreateEventInput: {
          type: 'object',
          required: ['title', 'venue', 'startsAt', 'totalCapacity'],
          properties: {
            title: { type: 'string', example: 'Summer Rock Concert' },
            description: { type: 'string', example: 'Live stadium concert' },
            venue: { type: 'string', example: 'Main Concert Hall' },
            startsAt: {
              type: 'string',
              format: 'date-time',
              example: '2027-06-15T19:00:00Z',
            },
            totalCapacity: { type: 'integer', minimum: 1, example: 100 },
          },
        },
        UpdateEventInput: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            venue: { type: 'string' },
            startsAt: { type: 'string', format: 'date-time' },
            totalCapacity: { type: 'integer', minimum: 1 },
          },
        },
        CreateTicketTypeInput: {
          type: 'object',
          required: ['tierType', 'name', 'pricePaisa', 'capacity'],
          properties: {
            tierType: { type: 'string', enum: ['VIP', 'REGULAR'] },
            name: { type: 'string', example: 'VIP Front Row' },
            pricePaisa: { type: 'string', example: '250000' },
            capacity: { type: 'integer', minimum: 1, example: 20 },
          },
        },
        UpdateTicketTypeInput: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            pricePaisa: { type: 'string', example: '300000' },
            capacity: { type: 'integer', minimum: 1 },
          },
        },
        CreatePromoInput: {
          type: 'object',
          required: ['code', 'discountType', 'discountValue', 'maxUses', 'validUntil'],
          properties: {
            eventId: { type: 'string', format: 'uuid', nullable: true },
            code: { type: 'string', example: 'VIP20' },
            discountType: { type: 'string', enum: ['PERCENTAGE', 'FIXED'] },
            discountValue: { type: 'string', example: '20' },
            maxUses: { type: 'integer', minimum: 1, example: 50 },
            maxUsesPerUser: { type: 'integer', minimum: 1, example: 1 },
            minPurchasePaisa: { type: 'string', example: '100000' },
            validUntil: { type: 'string', format: 'date-time', example: '2027-06-15T19:00:00Z' },
          },
        },
        CreateBookingInput: {
          type: 'object',
          required: ['eventId', 'items'],
          properties: {
            eventId: { type: 'string', format: 'uuid' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                required: ['ticketTypeId', 'quantity'],
                properties: {
                  ticketTypeId: { type: 'string', format: 'uuid' },
                  quantity: { type: 'integer', minimum: 1, maximum: 20 },
                },
              },
            },
            promoCode: { type: 'string', example: 'EARLYBIRD20' },
            idempotencyKey: { type: 'string' },
          },
        },
      },
    },
  },
  apis: [routesGlob],
};

export const swaggerSpec = swaggerJsdoc(options);
