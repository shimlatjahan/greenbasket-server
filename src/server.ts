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

app.use(
  cors({
    origin: env.BETTER_AUTH_TRUSTED_ORIGINS.split(',').map((o) => o.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })
);

// Better Auth রাউট (অবশ্যই express.json()-এর আগে রাখতে হবে)
app.all('/api/auth/*splat', toNodeHandler(auth));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.get('/', (_req, res) => {
  res.json({ success: true, message: `GreenBasket API running on port ${env.PORT}` });
});

app.use('/api/v1', apiRoutes);

// 404 ও Global Error Handler (অবশ্যই সব রাউটের শেষে থাকবে)
app.use(notFoundHandler);
app.use(globalErrorHandler);

const startServer = async () => {
  await connectDB();
  app.listen(env.PORT, () => {
    console.log(`Server running at http://localhost:${env.PORT}`);
  });
};

startServer();