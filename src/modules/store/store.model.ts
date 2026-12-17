import mongoose, { Schema } from 'mongoose';
import type { Document } from 'mongoose';

export interface IStore extends Document {
  name: string;
  description: string;
  logo: string;
  address: string;
  managerId: string;
  isActive: boolean;
}

const storeSchema = new Schema<IStore>(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    logo: { type: String, default: '' },
    address: { type: String, default: '' },
    managerId: { type: String, required: true, index: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const Store = mongoose.model<IStore>('Store', storeSchema);