import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { env } from './env.ts';

if (!env.MONGODB_URI) {
  throw new Error('MONGODB_URI is missing in .env file');
}

export const mongoClient = new MongoClient(env.MONGODB_URI);
export const mongoDb = mongoClient.db();

let connectPromise: Promise<void> | null = null;

export const connectDB = async (): Promise<void> => {
  if (!connectPromise) {
    connectPromise = (async () => {
      try {
        await mongoClient.connect();
        if (mongoose.connection.readyState === 0) {
          await mongoose.connect(env.MONGODB_URI);
        }
        console.log('MongoDB connected successfully');
      } catch (error) {
        connectPromise = null;
        console.error('MongoDB connection failed:', error);
        throw error;
      }
    })();
  }

  return connectPromise;
};