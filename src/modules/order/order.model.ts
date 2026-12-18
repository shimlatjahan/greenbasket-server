import mongoose, { Schema } from 'mongoose';
import type { Document, Types } from 'mongoose';

export type PaymentMethod = 'cod' | 'sslcommerz' | 'stripe';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface IOrderItem {
  product: Types.ObjectId;
  storeId: Types.ObjectId;
  title: string;
  image: string;
  unit: string;
  price: number;
  quantity: number;
  lineTotal: number;
}

export interface IShippingAddress {
  fullName: string;
  phone: string;
  street: string;
  city: string;
  area?: string;
  postalCode?: string;
  note?: string;
}

export interface IStatusHistoryEntry {
  status: OrderStatus;
  note: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface IOrder extends Document {
  orderNumber: string;
  userId: string;
  items: IOrderItem[];
  shippingAddress: IShippingAddress;
  subtotal: number;
  deliveryFee: number;
  discount: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionId: string;
  valId: string;
  orderStatus: OrderStatus;
  paidAt: Date | null;
  deliveredAt: Date | null;
  statusHistory: IStatusHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const orderItemSchema = new Schema<IOrderItem>(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    title: { type: String, required: true },
    image: { type: String, default: '' },
    unit: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const orderSchema = new Schema<IOrder>(
  {
    orderNumber: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    items: { type: [orderItemSchema], required: true },
    shippingAddress: {
      fullName: { type: String, required: true, trim: true },
      phone: { type: String, required: true, trim: true },
      street: { type: String, required: true, trim: true },
      city: { type: String, required: true, trim: true },
      area: { type: String, default: '', trim: true },
      postalCode: { type: String, default: '', trim: true },
      note: { type: String, default: '', trim: true },
    },
    subtotal: { type: Number, required: true, min: 0 },
    deliveryFee: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
     enum: ['cod', 'sslcommerz', 'stripe'],
      required: true,
      default: 'cod',
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'cancelled', 'refunded'],
      default: 'pending',
      index: true,
    },
    transactionId: { type: String, default: '', index: true },
    valId: { type: String, default: '' },
    orderStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'],
      default: 'pending',
      index: true,
    },
    paidAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    statusHistory: {
      type: [
        {
          status: {
            type: String,
            enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'],
            required: true,
          },
          note: { type: String, default: '' },
          updatedAt: { type: Date, default: Date.now },
          updatedBy: { type: String, default: '' },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ 'items.storeId': 1, createdAt: -1 });

export const Order = mongoose.model<IOrder>('Order', orderSchema);