# GreenBasket Server – Smart Grocery Marketplace API

Backend REST API and authentication server for **GreenBasket**, built with Express, TypeScript, MongoDB/Mongoose, Better Auth, Stripe, and Google Gemini AI.

## Links

- **Live API (Server):** `<UPDATE_WITH_RENDER_LIVE_URL>`
- **Live Site (Client):** `<UPDATE_WITH_VERCEL_LIVE_URL>`
- **Server Repository:** https://github.com/shimlatjahan/greenbasket-server
- **Client Repository:** https://github.com/shimlatjahan/greenbasket-client

## Key Features

- **Authentication & RBAC:** Better Auth mounted at `/api/auth/*` with `@better-auth/mongo-adapter`, email/password auth, **Google OAuth** with `accountLinking`, role assignment hooks (prevents privilege escalation to `admin`), and production cross-origin cookie settings (`sameSite: 'none'`, `secure: true`).
- **Store & Catalog Management:** Store profiles (including manager-scoped `/api/v1/stores/my-store`), categories CRUD, and product CRUD with search, filtering, and pagination.
- **Orders & Payments:** Order lifecycle tracking, status updates, cancellation, and **Stripe** payment checkout integration (`sslcommerz-lts` also installed).
- **Dashboard Analytics:** Dynamic MongoDB aggregation pipelines powering Admin, Store Manager, and Customer dashboards.
- **AI Grocery Assistant:** Google Gemini integration on the backend with retry/fallback error handling so API keys are never exposed to the client.
- **Validation & Security:** Zod validation, CORS configured with trusted origins, and all credentials stored strictly in environment variables.

## API Overview

- **Auth Routes:** `/api/auth/*` (Email/Password, Google OAuth callback at `/api/auth/callback/google`, session management)
- **REST API Base:** `/api/v1`
  - Users & Store Manager status management
  - Stores (including `/api/v1/stores/my-store`)
  - Categories & Products
  - Orders & Payment processing
  - Dashboard aggregation statistics (Admin, Manager, Customer)
  - Gemini AI Grocery Assistant endpoints

## Tech Stack & npm Packages

### Dependencies
- `express`, `cors`, `cookie-parser`, `dotenv`, `zod`
- `mongodb`, `mongoose`
- `better-auth`, `@better-auth/mongo-adapter`, `bcryptjs`, `jsonwebtoken`
- `stripe`, `sslcommerz-lts`
- `@google/generative-ai`

### Dev Dependencies
- `typescript`, `tsx`
- `@types/node`, `@types/express`, `@types/cors`, `@types/cookie-parser`, `@types/bcryptjs`, `@types/jsonwebtoken`

## Available Scripts

| Script | Command | Description |
| --- | --- | --- |
| `dev` | `tsx watch src/server.ts` | Run development server with watch mode |
| `typecheck` | `tsc --noEmit` | Run TypeScript type checking |
| `build` | `tsc -p tsconfig.build.json` | Compile TypeScript to `dist/` |
| `start` | `node dist/server.js` | Start production server |

## Environment Variables

Create a `.env` file in the root of `greenbasket-server`:

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=your_mongodb_connection_string
BETTER_AUTH_SECRET=your_random_secret
BETTER_AUTH_URL=http://localhost:5000
BETTER_AUTH_TRUSTED_ORIGINS=http://localhost:3000
CLIENT_URL=http://localhost:3000
SERVER_URL=http://localhost:5000
GOOGLE_CLIENT_ID=your_google_oauth_client_id
GOOGLE_CLIENT_SECRET=your_google_oauth_client_secret
STRIPE_SECRET_KEY=your_stripe_secret_key
GEMINI_API_KEY=your_gemini_api_key
GEMINI_API_MODEL=your_gemini_model_name
```

> In production (Render), set `NODE_ENV=production`, update `BETTER_AUTH_URL` and `SERVER_URL` to your live Render URL, update `CLIENT_URL` and `BETTER_AUTH_TRUSTED_ORIGINS` to your live Vercel URL (comma-separated if multiple), and add the production redirect URI (`https://<your-render-url>/api/auth/callback/google`) in Google Cloud Console.

## Local Setup

```bash
git clone [https://github.com/shimlatjahan/greenbasket-server.git](https://github.com/shimlatjahan/greenbasket-server.git)
cd greenbasket-server
npm install
# Create .env with the variables listed above
npm run dev
```

Build and start in production:

```bash
npm run build
npm run start
```