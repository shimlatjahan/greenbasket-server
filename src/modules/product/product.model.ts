import mongoose, { Schema } from 'mongoose';
import type { Document, Types } from 'mongoose';

export interface INutritionInfo {
  calories?: string;
  origin?: string;
  shelfLife?: string;
}

export interface IProduct extends Document {
  title: string;
  slug: string;
  description: string;
  price: number;
  discountPrice: number;
  unit: string;
  stock: number;
  category: Types.ObjectId;
  storeId: Types.ObjectId;
  images: string[];
  tags: string[];
  isOrganic: boolean;
  isFeatured: boolean;
  isActive: boolean;
  averageRating: number;
  reviewCount: number;
  soldCount: number;
  nutritionInfo: INutritionInfo;
  createdAt: Date;
  updatedAt: Date;
}

const productSchema = new Schema<IProduct>(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, required: true, trim: true },
    price: { type: Number, required: true, min: 0 },
    discountPrice: { type: Number, default: 0, min: 0 },
    unit: { type: String, required: true, trim: true, default: '1 kg' },
    stock: { type: Number, required: true, min: 0, default: 0 },
    category: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    images: { type: [String], default: [] },
    tags: { type: [String], default: [] },
    isOrganic: { type: Boolean, default: false, index: true },
    isFeatured: { type: Boolean, default: false, index: true },
    isActive: { type: Boolean, default: true, index: true },
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
    soldCount: { type: Number, default: 0, min: 0 },
    nutritionInfo: {
      calories: { type: String, default: '' },
      origin: { type: String, default: '' },
      shelfLife: { type: String, default: '' },
    },
  },
  { timestamps: true }
);

productSchema.index({ title: 'text', description: 'text', tags: 'text' });
productSchema.index({ category: 1, price: 1 });
productSchema.index({ storeId: 1, createdAt: -1 });

export const Product = mongoose.model<IProduct>('Product', productSchema);