import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.ts';

interface AppError extends Error {
  status?: number;
  statusCode?: number;
  code?: number;
  keyValue?: Record<string, unknown>;
}

export const notFoundHandler = (req: Request, res: Response): void => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

export const globalErrorHandler = (
  err: AppError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  let statusCode = err.statusCode || err.status || 500;
  let message = err.message || 'Internal Server Error';

  if (err instanceof SyntaxError && 'status' in err) {
    statusCode = 400;
    message = 'Invalid JSON payload';
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid resource ID format';
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
  } else if (err.code === 11000 && err.keyValue) {
    statusCode = 409;
    const field = Object.keys(err.keyValue)[0] || 'field';
    message = `Duplicate value for ${field}`;
  }

  if (statusCode >= 500) {
    console.error('Unhandled Server Error:', err);
  }

  res.status(statusCode).json({
    success: false,
    message:
      statusCode >= 500 && env.NODE_ENV === 'production'
        ? 'Internal Server Error'
        : message,
  });
};