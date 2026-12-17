import mongoose, { Schema } from 'mongoose';
import type { Document } from 'mongoose';

export type UserRole = 'admin' | 'manager' | 'customer';

export interface IUser extends Document {
  name: string;
  email: string;
  image?: string;
  phone: string;
  address: string;
  role: UserRole;
  storeId: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    image: { type: String, default: '' },
    phone: { type: String, default: '' },
    address: { type: String, default: '' },
    role: { type: String, enum: ['admin', 'manager', 'customer'], default: 'customer' },
    storeId: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { collection: 'user', timestamps: true }
);

export const User = mongoose.model<IUser>('User', userSchema);