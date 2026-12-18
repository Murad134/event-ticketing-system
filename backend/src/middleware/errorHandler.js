import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { AppError, NotFoundError } from '../utils/errors.js';

function mapPostgresError(err) {
  switch (err.code) {
    case '23505':
      return new AppError('A record with the given unique value already exists', {
        statusCode: 409,
        code: 'DUPLICATE_RESOURCE',
      });
    case '23503':
      return new AppError('Referenced resource does not exist or is still in use', {
        statusCode: 409,
        code: 'FOREIGN_KEY_VIOLATION',
      });
    case '23514':
      return new AppError('Data violates a database integrity constraint', {
        statusCode: 422,
        code: 'CHECK_CONSTRAINT_VIOLATION',
      });
    case '22P02':
      return new AppError('Invalid identifier or input format', {
        statusCode: 400,
        code: 'INVALID_INPUT_SYNTAX',
      });
    case '40P01':
      return new AppError('Concurrent update conflict, please retry', {
        statusCode: 409,
        code: 'CONCURRENCY_CONFLICT',
      });
    default:
      return null;
  }
}

export function notFoundHandler(req, _res, next) {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, _req, res, _next) {
  let normalized = err;

  if (err instanceof ZodError) {
    normalized = new AppError('Validation failed', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  } else if (
    err?.name === 'JsonWebTokenError' ||
    err?.name === 'TokenExpiredError' ||
    err?.name === 'NotBeforeError'
  ) {
    normalized = new AppError('Invalid or expired authentication token', {
      statusCode: 401,
      code: 'INVALID_TOKEN',
    });
  } else if (!(err instanceof AppError) && err?.code) {
    const mapped = mapPostgresError(err);
    if (mapped) {
      normalized = mapped;
    }
  }

  const isOperational = normalized instanceof AppError;
  const statusCode = isOperational ? normalized.statusCode : 500;
  const code = isOperational ? normalized.code : 'INTERNAL_SERVER_ERROR';
  const message = isOperational
    ? normalized.message
    : 'An unexpected internal error occurred';

  if (!isOperational && env.NODE_ENV !== 'test') {
    console.error('Unhandled error:', err);
  }

  const errorBody = {
    code,
    message,
  };

  if (isOperational && normalized.details) {
    errorBody.details = normalized.details;
  }

  if (env.NODE_ENV === 'development' && !isOperational && err?.stack) {
    errorBody.stack = err.stack;
  }

  return res.status(statusCode).json({
    success: false,
    error: errorBody,
  });
}
