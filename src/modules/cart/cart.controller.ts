import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Cart } from './cart.model.ts';
import { Product } from '../product/product.model.ts';

const DELIVERY_FEE = 60;
const FREE_DELIVERY_THRESHOLD = 1000;

interface PopulatedCartProduct {
  _id: mongoose.Types.ObjectId;
  title: string;
  slug: string;
  price: number;
  discountPrice: number;
  unit: string;
  stock: number;
  images: string[];
  storeId: mongoose.Types.ObjectId;
  isActive: boolean;
}

const getEffectivePrice = (price: number, discountPrice: number): number =>
  discountPrice > 0 && discountPrice < price ? discountPrice : price;

export const buildCartSummary = async (userId: string) => {
  const cart = await Cart.findOne({ userId })
    .populate<{ items: Array<{ product: PopulatedCartProduct | null; quantity: number }> }>({
      path: 'items.product',
      select: 'title slug price discountPrice unit stock images storeId isActive',
    })
    .lean();

  if (!cart) {
    return {
      items: [],
      totalItems: 0,
      subtotal: 0,
      discountTotal: 0,
      deliveryFee: 0,
      totalAmount: 0,
    };
  }

  let totalItems = 0;
  let subtotal = 0;
  let discountTotal = 0;

  const items = cart.items
    .filter(
      (item): item is { product: PopulatedCartProduct; quantity: number } =>
        item.product !== null && item.product.isActive
    )
    .map((item) => {
      const p = item.product;
      const unitPrice = getEffectivePrice(p.price, p.discountPrice);
      const lineTotal = unitPrice * item.quantity;
      const lineDiscount = (p.price - unitPrice) * item.quantity;

      totalItems += item.quantity;
      subtotal += lineTotal;
      discountTotal += lineDiscount;

      return {
        productId: String(p._id),
        title: p.title,
        slug: p.slug,
        image: p.images[0] || '',
        unit: p.unit,
        price: p.price,
        discountPrice: p.discountPrice,
        unitPrice,
        quantity: item.quantity,
        lineTotal,
        stock: p.stock,
        storeId: String(p.storeId),
        inStock: p.stock >= item.quantity,
      };
    });

  const deliveryFee =
    subtotal === 0 ? 0 : subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;

  return {
    items,
    totalItems,
    subtotal,
    discountTotal,
    deliveryFee,
    totalAmount: subtotal + deliveryFee,
  };
};

// GET /api/v1/cart
export const getCart = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const summary = await buildCartSummary(req.user.id);
    res.json({ success: true, data: summary });
  } catch (error) {
    console.error('getCart error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch cart' });
  }
};

// POST /api/v1/cart
export const addToCart = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const body = req.body ?? {};
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    const quantity = body.quantity !== undefined ? Number(body.quantity) : 1;

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      res.status(400).json({ success: false, message: 'Valid productId is required' });
      return;
    }

    if (!Number.isInteger(quantity) || quantity < 1) {
      res.status(400).json({ success: false, message: 'Quantity must be a positive integer' });
      return;
    }

    const product = await Product.findOne({ _id: productId, isActive: true }).lean();
    if (!product) {
      res.status(404).json({ success: false, message: 'Product not found' });
      return;
    }

    if (product.stock < 1) {
      res.status(400).json({ success: false, message: 'Product is out of stock' });
      return;
    }

    let cart = await Cart.findOne({ userId: req.user.id });
    if (!cart) {
      if (quantity > product.stock) {
        res.status(400).json({
          success: false,
          message: `Only ${product.stock} item(s) available in stock`,
        });
        return;
      }

      cart = await Cart.create({
        userId: req.user.id,
        items: [{ product: new mongoose.Types.ObjectId(productId), quantity }],
      });
    } else {
      const existingIndex = cart.items.findIndex((item) => String(item.product) === productId);
      if (existingIndex >= 0) {
        const existingItem = cart.items[existingIndex];
        if (existingItem) {
          const newQuantity = existingItem.quantity + quantity;
          if (newQuantity > product.stock) {
            res.status(400).json({
              success: false,
              message: `Only ${product.stock} item(s) available in stock`,
            });
            return;
          }
          existingItem.quantity = newQuantity;
        }
      } else {
        if (quantity > product.stock) {
          res.status(400).json({
            success: false,
            message: `Only ${product.stock} item(s) available in stock`,
          });
          return;
        }
        cart.items.push({ product: new mongoose.Types.ObjectId(productId), quantity });
      }
      await cart.save();
    }

    const summary = await buildCartSummary(req.user.id);
    res.json({ success: true, message: 'Item added to cart', data: summary });
  } catch (error) {
    console.error('addToCart error:', error);
    res.status(500).json({ success: false, message: 'Failed to add item to cart' });
  }
};

// PATCH /api/v1/cart/:productId
export const updateCartItem = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const productId = String(req.params.productId || '').trim();
    const quantity = Number(req.body?.quantity);

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      res.status(400).json({ success: false, message: 'Invalid productId' });
      return;
    }

    if (!Number.isInteger(quantity)) {
      res.status(400).json({ success: false, message: 'Quantity must be an integer' });
      return;
    }

    const cart = await Cart.findOne({ userId: req.user.id });
    if (!cart) {
      res.status(404).json({ success: false, message: 'Cart not found' });
      return;
    }

    const existingIndex = cart.items.findIndex((item) => String(item.product) === productId);
    if (existingIndex === -1) {
      res.status(404).json({ success: false, message: 'Item not found in cart' });
      return;
    }

    if (quantity <= 0) {
      cart.items.splice(existingIndex, 1);
    } else {
      const product = await Product.findOne({ _id: productId, isActive: true }).lean();
      if (!product) {
        res.status(404).json({ success: false, message: 'Product no longer available' });
        return;
      }
      if (quantity > product.stock) {
        res.status(400).json({
          success: false,
          message: `Only ${product.stock} item(s) available in stock`,
        });
        return;
      }
      const existingItem = cart.items[existingIndex];
      if (existingItem) {
        existingItem.quantity = quantity;
      }
    }

    await cart.save();
    const summary = await buildCartSummary(req.user.id);
    res.json({ success: true, message: 'Cart updated', data: summary });
  } catch (error) {
    console.error('updateCartItem error:', error);
    res.status(500).json({ success: false, message: 'Failed to update cart item' });
  }
};

// DELETE /api/v1/cart/:productId
export const removeCartItem = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const productId = String(req.params.productId || '').trim();
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      res.status(400).json({ success: false, message: 'Invalid productId' });
      return;
    }

    await Cart.findOneAndUpdate(
      { userId: req.user.id },
      { $pull: { items: { product: new mongoose.Types.ObjectId(productId) } } }
    );

    const summary = await buildCartSummary(req.user.id);
    res.json({ success: true, message: 'Item removed from cart', data: summary });
  } catch (error) {
    console.error('removeCartItem error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove item from cart' });
  }
};

// DELETE /api/v1/cart
export const clearCart = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    await Cart.findOneAndUpdate({ userId: req.user.id }, { $set: { items: [] } });
    const summary = await buildCartSummary(req.user.id);
    res.json({ success: true, message: 'Cart cleared', data: summary });
  } catch (error) {
    console.error('clearCart error:', error);
    res.status(500).json({ success: false, message: 'Failed to clear cart' });
  }
};