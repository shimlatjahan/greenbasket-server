import { betterAuth } from 'better-auth';
import { mongodbAdapter } from '@better-auth/mongo-adapter';
import { env } from '../config/env.ts';
import { mongoDb } from '../config/db.ts';
import { Store } from '../modules/store/store.model.ts';
import { User } from '../modules/user/user.model.ts';

export const auth = betterAuth({
  database: mongodbAdapter(mongoDb),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: env.BETTER_AUTH_TRUSTED_ORIGINS.split(',').map((o) => o.trim()),

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
  },

  ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? {
        socialProviders: {
          google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
          },
        },
      }
    : {}),

  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ['google'],
    },
  },

  user: {
    additionalFields: {
      role: {
        type: 'string',
        defaultValue: 'customer',
        input: true,
      },
      phone: {
        type: 'string',
        defaultValue: '',
        input: true,
      },
      address: {
        type: 'string',
        defaultValue: '',
        input: true,
      },
      storeId: {
        type: 'string',
        defaultValue: '',
        input: false,
      },
      isActive: {
        type: 'boolean',
        defaultValue: true,
        input: false,
      },
    },
  },

  databaseHooks: {
    user: {
      create: {
        // কেউ যেন রেজিস্ট্রেশনে admin রোল পাঠিয়ে অ্যাডমিন হতে না পারে
        before: async (user) => {
          const requestedRole = (user as Record<string, unknown>).role;
          const safeRole = requestedRole === 'manager' ? 'manager' : 'customer';
          return {
            data: {
              ...user,
              role: safeRole,
              isActive: true,
            },
          };
        },
        // Store Manager হিসেবে রেজিস্টার করলে অটোমেটিক তার একটি Store তৈরি হবে
        after: async (user) => {
          const role = (user as Record<string, unknown>).role;
          if (role === 'manager') {
            const store = await Store.create({
              name: `${user.name}'s Store`,
              managerId: user.id,
            });
            await User.updateOne(
              { email: user.email },
              { $set: { storeId: String(store._id) } }
            );
          }
        },
      },
    },
  },

  advanced: {
    defaultCookieAttributes: {
      sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
      secure: env.NODE_ENV === 'production',
    },
  },
});