# greenbasket-server

Backend API server for **GreenBasket ? Smart Grocery Marketplace & Delivery System**.

## Purpose

Provides RESTful APIs, role-based authentication, online payment processing, MongoDB aggregation analytics, and a Gemini AI grocery assistant for customers, store managers, and administrators.

## Live URL

- **Production API:** _Replace with deployed server URL after deployment_
- **Local Development:** `http://localhost:5000`

## Key Features

- **Authentication & RBAC:** Better Auth with MongoDB adapter supporting `customer`, `manager`, and `admin` roles.
- **Catalog & Stores:** Store, category, and product CRUD with search, filtering, and pagination.
- **Cart & Orders:** Shopping cart sync, checkout order creation, cancellation, and order status updates.
- **Payments:** Stripe Checkout integration and SSLCommerz v4 endpoints with callback/verification routes.
- **Dashboard Analytics:** MongoDB aggregation pipelines for admin, manager (including stock breakdown), and customer stats, plus paginated admin transactions API (`GET /dashboard/admin/transactions`) with payment status filter.
- **AI Grocery Assistant:** Google Gemini API endpoint with catalog-aware fallback and retry handling.
- **Reviews:** Product rating and review endpoints.

## Mounted Route Modules

Mounted under `/api/v1`:

- `/users` ? `userRoutes`
- `/stores` ? `storeRoutes`
- `/categories` ? `categoryRoutes`
- `/products` ? `productRoutes`
- `/cart` ? `cartRoutes`
- `/orders` ? `orderRoutes`
- `/payments` ? `paymentRoutes`
- `/reviews` ? `reviewRoutes`
- `/dashboard` ? `dashboardRoutes`
- `/ai` ? `aiRoutes`

## Scripts

- `npm run dev` ? `tsx watch src/server.ts`
- `npm run build` ? `tsc -p tsconfig.build.json`
- `npm run start` ? `node dist/server.js`
- `npm run typecheck` ? `tsc --noEmit`

## Environment Variables

Create a `.env` file in the server root with the following variable names (never commit actual secret values):

- `PORT`
- `NODE_ENV`
- `MONGODB_URI`
- `BETTER_AUTH_SECRET`
- `BETTER_AUTH_URL`
- `BETTER_AUTH_TRUSTED_ORIGINS`
- `CLIENT_URL`
- `SERVER_URL`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `STRIPE_SECRET_KEY`
- `GEMINI_API_KEY`
- `GEMINI_API_MODEL`

## npm Packages Used

### Dependencies

- `@better-auth/mongo-adapter` (^1.7.30)
- `@google/generative-ai` (^0.24.1)
- `bcryptjs` (^3.0.3)
- `better-auth` (^1.7.30)
- `cookie-parser` (^1.4.7)
- `cors` (^2.8.6)
- `dotenv` (^18.0.10)
- `express` (^5.3.0)
- `jsonwebtoken` (^9.0.3)
- `mongodb` (^7.10.1)
- `mongoose` (^9.13.6)
- `sslcommerz-lts` (^1.2.0)
- `stripe` (^23.3.0)
- `zod` (^4.6.7)

### Dev Dependencies

- `@types/bcryptjs` (^2.4.6)
- `@types/cookie-parser` (^1.4.10)
- `@types/cors` (^2.8.19)
- `@types/express` (^5.0.6)
- `@types/jsonwebtoken` (^9.0.10)
- `@types/node` (^26.6.12)
- `tsx` (^4.23.16)
- `typescript` (^7.0.2)
