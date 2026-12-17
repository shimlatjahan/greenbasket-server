import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { env } from './env.ts';

if (!env.MONGODB_URI) {
  throw new Error('MONGODB_URI is missing in .env file');
}

export const mongoClient = new MongoClient(env.MONGODB_URI);
export const mongoDb = mongoClient.db();

export const connectDB = async (): Promise<void> => {
  try {
    await mongoClient.connect();
    await mongoose.connect(env.MONGODB_URI);
    console.log('✅ MongoDB connected successfully');
  } catch (error) {
    console.error('❌ MongoDB connection failed:', error);
    process.exit(1);
  }
};