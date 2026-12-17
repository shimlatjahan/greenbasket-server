import mongoose, { Schema } from 'mongoose';
import type { Document, Types } from 'mongoose';

export interface IReview extends Document {
  product: Types.ObjectId;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
  isVerifiedPurchase: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<IReview>(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    userId: { type: String, required: true, index: true },
    userName: { type: String, required: true, trim: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true, maxlength: 1000 },
    isVerifiedPurchase: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// একজন ইউজার একটি প্রোডাক্টে একটিই রিভিউ দিতে পারবে (আবার দিলে সেটি আপডেট হবে)
reviewSchema.index({ product: 1, userId: 1 }, { unique: true });

export const Review = mongoose.model<IReview>('Review', reviewSchema);