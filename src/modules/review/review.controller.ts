import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Review } from './review.model.ts';
import { Product } from '../product/product.model.ts';
import { Order } from '../order/order.model.ts';

const recalculateProductRating = async (productId: mongoose.Types.ObjectId): Promise<void> => {
  const stats = await Review.aggregate<{ _id: null; avgRating: number; count: number }>([
    { $match: { product: productId } },
    {
      $group: {
        _id: null,
        avgRating: { $avg: '$rating' },
        count: { $sum: 1 },
      },
    },
  ]);

  const summary = stats[0];
  const averageRating = summary ? Number(summary.avgRating.toFixed(1)) : 0;
  const reviewCount = summary ? summary.count : 0;

  await Product.findByIdAndUpdate(productId, {
    $set: { averageRating, reviewCount },
  });
};

// GET /api/v1/reviews/product/:productId - একটি প্রোডাক্টের সব রিভিউ
export const getProductReviews = async (req: Request, res: Response): Promise<void> => {
  try {
    const productId = String(req.params.productId || '').trim();
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      res.status(400).json({ success: false, message: 'Invalid product ID' });
      return;
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const [reviews, total] = await Promise.all([
      Review.find({ product: productId }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Review.countDocuments({ product: productId }),
    ]);

    res.json({
      success: true,
      data: reviews,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('getProductReviews error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch reviews' });
  }
};

// POST /api/v1/reviews - নতুন রিভিউ তৈরি বা আগের রিভিউ আপডেট
export const upsertReview = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    const rating = Number(req.body?.rating);
    const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      res.status(400).json({ success: false, message: 'Valid productId is required' });
      return;
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ success: false, message: 'Rating must be an integer between 1 and 5' });
      return;
    }

    if (comment.length < 2 || comment.length > 1000) {
      res.status(400).json({
        success: false,
        message: 'Comment must be between 2 and 1000 characters',
      });
      return;
    }

    const product = await Product.findOne({ _id: productId, isActive: true }).select('_id').lean();
    if (!product) {
      res.status(404).json({ success: false, message: 'Product not found' });
      return;
    }

    const productObjId = new mongoose.Types.ObjectId(productId);
    const hasDeliveredOrder = await Order.exists({
      userId: req.user.id,
      orderStatus: 'delivered',
      'items.product': productObjId,
    });

    const review = await Review.findOneAndUpdate(
      { product: productObjId, userId: req.user.id },
      {
        $set: {
          userName: req.user.name,
          rating,
          comment,
          isVerifiedPurchase: Boolean(hasDeliveredOrder),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    await recalculateProductRating(productObjId);

    res.status(201).json({
      success: true,
      message: 'Review saved successfully',
      data: review,
    });
  } catch (error) {
    console.error('upsertReview error:', error);
    res.status(500).json({ success: false, message: 'Failed to save review' });
  }
};

// DELETE /api/v1/reviews/:id - নিজের রিভিউ (অথবা Admin যেকোনো রিভিউ) ডিলিট
export const deleteReview = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = String(req.params.id || '').trim();
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid review ID' });
      return;
    }

    const review = await Review.findById(id);
    if (!review) {
      res.status(404).json({ success: false, message: 'Review not found' });
      return;
    }

    if (review.userId !== req.user.id && req.user.role !== 'admin') {
      res.status(403).json({ success: false, message: 'Forbidden: You can only delete your own review' });
      return;
    }

    const productId = review.product as mongoose.Types.ObjectId;
    await review.deleteOne();
    await recalculateProductRating(productId);

    res.json({ success: true, message: 'Review deleted successfully' });
  } catch (error) {
    console.error('deleteReview error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete review' });
  }
};