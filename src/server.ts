import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { toNodeHandler } from 'better-auth/node';
import { env } from './config/env.ts';
import { connectDB } from './config/db.ts';
import { auth } from './lib/auth.ts';
import apiRoutes from './routes/index.ts';
import { notFoundHandler, globalErrorHandler } from './middlewares/error.middleware.ts';

const app = express();

// Trust reverse proxy headers in production deployments (required for secure cookies)
app.set('trust proxy', 1);

const allowedOrigins = env.BETTER_AUTH_TRUSTED_ORIGINS.split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })
);

// Ensure database is connected before auth and API routes (required for serverless)
app.use(async (req, _res, next) => {
  if (req.method === 'OPTIONS' || req.path === '/' || req.path === '/health') {
    next();
    return;
  }
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

// Mount Better Auth handler before express.json()
app.all('/api/auth/*splat', toNodeHandler(auth));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.get('/', (_req, res) => {
  res.json({ success: true, message: `GreenBasket API running on port ${env.PORT}` });
});

app.get('/health', (_req, res) => {
  res.json({
    success: true,
    status: 'ok',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/v1', apiRoutes);

// 404 and global error handlers (keep after all routes)
app.use(notFoundHandler);
app.use(globalErrorHandler);

const startServer = async () => {
  try {
    await connectDB();
    app.listen(env.PORT, () => {
      console.log(`Server running at http://localhost:${env.PORT}`);
    });
  } catch {
    process.exit(1);
  }
};

if (!process.env.VERCEL) {
  startServer();
}

export default app;