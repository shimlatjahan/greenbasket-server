import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Product } from './product.model.ts';
import { Category } from '../category/category.model.ts';
import { Store } from '../store/store.model.ts';

const toSlug = (text: string): string =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const resolveCategoryId = async (value: string): Promise<mongoose.Types.ObjectId | null> => {
  const cleaned = value.trim();
  if (!cleaned) return null;

  if (mongoose.Types.ObjectId.isValid(cleaned)) {
    const cat = await Category.findById(cleaned).select('_id').lean();
    return cat ? (cat._id as mongoose.Types.ObjectId) : null;
  }

  const cat = await Category.findOne({ slug: cleaned.toLowerCase() }).select('_id').lean();
  return cat ? (cat._id as mongoose.Types.ObjectId) : null;
};

const getManagerStore = async (userId: string, userStoreId: string) => {
  if (userStoreId && mongoose.Types.ObjectId.isValid(userStoreId)) {
    const storeById = await Store.findById(userStoreId);
    if (storeById) return storeById;
  }
  return Store.findOne({ managerId: userId });
};

const parseStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim());
};

// GET /api/v1/products - Advanced Search, Filter, Sort & Pagination
export const getProducts = async (req: Request, res: Response): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
    const skip = (page - 1) * limit;

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const categoryQuery = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const storeQuery = typeof req.query.storeId === 'string' ? req.query.storeId.trim() : '';
    const sortQuery = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'newest';

    const filter: Record<string, any> = { isActive: true };

    if (search) {
      const safePattern = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ title: safePattern }, { description: safePattern }, { tags: safePattern }];
    }

    if (categoryQuery && categoryQuery !== 'all') {
      const categoryId = await resolveCategoryId(categoryQuery);
      if (!categoryId) {
        res.json({
          success: true,
          data: [],
          meta: { page, limit, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
        });
        return;
      }
      filter.category = categoryId;
    }

    if (storeQuery) {
      if (!mongoose.Types.ObjectId.isValid(storeQuery)) {
        res.json({
          success: true,
          data: [],
          meta: { page, limit, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
        });
        return;
      }
      filter.storeId = new mongoose.Types.ObjectId(storeQuery);
    }

    const minPrice = req.query.minPrice !== undefined ? Number(req.query.minPrice) : NaN;
    const maxPrice = req.query.maxPrice !== undefined ? Number(req.query.maxPrice) : NaN;
    if (!Number.isNaN(minPrice) || !Number.isNaN(maxPrice)) {
      filter.price = {};
      if (!Number.isNaN(minPrice) && minPrice >= 0) filter.price.$gte = minPrice;
      if (!Number.isNaN(maxPrice) && maxPrice >= 0) filter.price.$lte = maxPrice;
    }

    const minRating = req.query.minRating !== undefined ? Number(req.query.minRating) : NaN;
    if (!Number.isNaN(minRating) && minRating > 0) {
      filter.averageRating = { $gte: minRating };
    }

    if (req.query.inStock === 'true') filter.stock = { $gt: 0 };
    if (req.query.featured === 'true') filter.isFeatured = true;
    if (req.query.organic === 'true') filter.isOrganic = true;
    if (req.query.onSale === 'true') filter.discountPrice = { $gt: 0 };

    let sortOption: Record<string, 1 | -1>;
    switch (sortQuery) {
      case 'price_asc':
        sortOption = { price: 1 };
        break;
      case 'price_desc':
        sortOption = { price: -1 };
        break;
      case 'rating':
        sortOption = { averageRating: -1, reviewCount: -1 };
        break;
      case 'popular':
        sortOption = { soldCount: -1 };
        break;
      case 'name_asc':
        sortOption = { title: 1 };
        break;
      default:
        sortOption = { createdAt: -1 };
    }

    const [products, total] = await Promise.all([
      Product.find(filter)
        .populate('category', 'name slug')
        .populate('storeId', 'name logo')
        .sort(sortOption)
        .skip(skip)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limit);

    res.json({
      success: true,
      data: products,
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.error('getProducts error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch products' });
  }
};

// GET /api/v1/products/filters - সাইডবার ফিল্টারের জন্য প্রাইস রেঞ্জ ও ক্যাটাগরি
export const getFilterMeta = async (_req: Request, res: Response): Promise<void> => {
  try {
    const [priceStats, categories] = await Promise.all([
      Product.aggregate<{ minPrice: number; maxPrice: number }>([
        { $match: { isActive: true } },
        {
          $group: {
            _id: null,
            minPrice: { $min: '$price' },
            maxPrice: { $max: '$price' },
          },
        },
      ]),
      Category.find({ isActive: true }).select('name slug').sort({ name: 1 }).lean(),
    ]);

    res.json({
      success: true,
      data: {
        minPrice: priceStats[0]?.minPrice ?? 0,
        maxPrice: priceStats[0]?.maxPrice ?? 0,
        categories,
      },
    });
  } catch (error) {
    console.error('getFilterMeta error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch filter options' });
  }
};

// GET /api/v1/products/my-products - Store Manager নিজের স্টোরের প্রোডাক্ট দেখবে (Admin সব দেখবে)
export const getMyProducts = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const filter: Record<string, any> = {};

    if (req.user.role === 'manager') {
      const store = await getManagerStore(req.user.id, req.user.storeId);
      if (!store) {
        res.status(404).json({ success: false, message: 'No store found for this manager' });
        return;
      }
      filter.storeId = store._id;
    } else if (typeof req.query.storeId === 'string' && mongoose.Types.ObjectId.isValid(req.query.storeId)) {
      filter.storeId = new mongoose.Types.ObjectId(req.query.storeId);
    }

    if (search) {
      const safePattern = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ title: safePattern }, { tags: safePattern }];
    }

    const [products, total] = await Promise.all([
      Product.find(filter)
        .populate('category', 'name slug')
        .populate('storeId', 'name')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: products,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('getMyProducts error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch store products' });
  }
};

// GET /api/v1/products/:id - ID বা Slug দিয়ে সিঙ্গেল প্রোডাক্ট
export const getProductById = async (req: Request, res: Response): Promise<void> => {
  try {
    const idOrSlug = String(req.params.id || '').trim();
    if (!idOrSlug) {
      res.status(400).json({ success: false, message: 'Product ID or slug is required' });
      return;
    }

    const query = mongoose.Types.ObjectId.isValid(idOrSlug)
      ? { _id: idOrSlug, isActive: true }
      : { slug: idOrSlug.toLowerCase(), isActive: true };

    const product = await Product.findOne(query)
      .populate('category', 'name slug')
      .populate('storeId', 'name description logo address')
      .lean();

    if (!product) {
      res.status(404).json({ success: false, message: 'Product not found' });
      return;
    }

    res.json({ success: true, data: product });
  } catch (error) {
    console.error('getProductById error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch product' });
  }
};

// POST /api/v1/products - নতুন প্রোডাক্ট যোগ (Manager/Admin)
export const createProduct = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const body = req.body ?? {};
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const unit = typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim() : '1 kg';
    const price = Number(body.price);
    const discountPrice = body.discountPrice !== undefined ? Number(body.discountPrice) : 0;
    const stock = body.stock !== undefined ? Number(body.stock) : 0;

    if (!title || !description) {
      res.status(400).json({ success: false, message: 'Title and description are required' });
      return;
    }

    if (!Number.isFinite(price) || price <= 0) {
      res.status(400).json({ success: false, message: 'Valid positive price is required' });
      return;
    }

    if (!Number.isFinite(discountPrice) || discountPrice < 0 || discountPrice >= price) {
      res.status(400).json({
        success: false,
        message: 'Discount price must be 0 or lower than regular price',
      });
      return;
    }

    if (!Number.isFinite(stock) || stock < 0) {
      res.status(400).json({ success: false, message: 'Stock must be 0 or greater' });
      return;
    }

    const categoryInput = typeof body.category === 'string' ? body.category : '';
    const categoryId = await resolveCategoryId(categoryInput);
    if (!categoryId) {
      res.status(400).json({ success: false, message: 'Valid category ID or slug is required' });
      return;
    }

    let storeId: mongoose.Types.ObjectId;
    if (req.user.role === 'manager') {
      const store = await getManagerStore(req.user.id, req.user.storeId);
      if (!store) {
        res.status(404).json({ success: false, message: 'No store found for this manager' });
        return;
      }
      storeId = store._id as mongoose.Types.ObjectId;
    } else {
      if (typeof body.storeId !== 'string' || !mongoose.Types.ObjectId.isValid(body.storeId)) {
        res.status(400).json({ success: false, message: 'Admin must provide a valid storeId' });
        return;
      }
      const targetStore = await Store.findById(body.storeId).select('_id').lean();
      if (!targetStore) {
        res.status(404).json({ success: false, message: 'Target store not found' });
        return;
      }
      storeId = targetStore._id as mongoose.Types.ObjectId;
    }

    const slug = `${toSlug(title)}-${Date.now().toString(36)}`;

    const product = await Product.create({
      title,
      slug,
      description,
      price,
      discountPrice,
      unit,
      stock,
      category: categoryId,
      storeId,
      images: parseStringArray(body.images),
      tags: parseStringArray(body.tags).map((t) => t.toLowerCase()),
      isOrganic: Boolean(body.isOrganic),
      isFeatured: Boolean(body.isFeatured),
      isActive: body.isActive !== false,
      nutritionInfo: {
        calories: typeof body.nutritionInfo?.calories === 'string' ? body.nutritionInfo.calories.trim() : '',
        origin: typeof body.nutritionInfo?.origin === 'string' ? body.nutritionInfo.origin.trim() : '',
        shelfLife: typeof body.nutritionInfo?.shelfLife === 'string' ? body.nutritionInfo.shelfLife.trim() : '',
      },
    });

    const populated = await Product.findById(product._id)
      .populate('category', 'name slug')
      .populate('storeId', 'name logo')
      .lean();

    res.status(201).json({ success: true, data: populated });
  } catch (error) {
    console.error('createProduct error:', error);
    res.status(500).json({ success: false, message: 'Failed to create product' });
  }
};

// PATCH /api/v1/products/:id - প্রোডাক্ট আপডেট (নিজের স্টোরের Manager বা Admin)
export const updateProduct = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid product ID' });
      return;
    }

    const product = await Product.findById(id);
    if (!product) {
      res.status(404).json({ success: false, message: 'Product not found' });
      return;
    }

    if (req.user.role === 'manager') {
      const store = await getManagerStore(req.user.id, req.user.storeId);
      if (!store || String(product.storeId) !== String(store._id)) {
        res.status(403).json({
          success: false,
          message: 'Forbidden: You can only update products from your own store',
        });
        return;
      }
    }

    const body = req.body ?? {};
    const nextPrice = body.price !== undefined ? Number(body.price) : product.price;
    const nextDiscount =
      body.discountPrice !== undefined ? Number(body.discountPrice) : product.discountPrice;

    if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
      res.status(400).json({ success: false, message: 'Valid positive price is required' });
      return;
    }

    if (!Number.isFinite(nextDiscount) || nextDiscount < 0 || nextDiscount >= nextPrice) {
      res.status(400).json({
        success: false,
        message: 'Discount price must be 0 or lower than regular price',
      });
      return;
    }

    if (body.category !== undefined) {
      const categoryId = await resolveCategoryId(String(body.category));
      if (!categoryId) {
        res.status(400).json({ success: false, message: 'Invalid category ID or slug' });
        return;
      }
      product.category = categoryId;
    }

    if (typeof body.title === 'string' && body.title.trim()) product.title = body.title.trim();
    if (typeof body.description === 'string' && body.description.trim()) {
      product.description = body.description.trim();
    }
    if (typeof body.unit === 'string' && body.unit.trim()) product.unit = body.unit.trim();

    product.price = nextPrice;
    product.discountPrice = nextDiscount;

    if (body.stock !== undefined) {
      const nextStock = Number(body.stock);
      if (!Number.isFinite(nextStock) || nextStock < 0) {
        res.status(400).json({ success: false, message: 'Stock must be 0 or greater' });
        return;
      }
      product.stock = nextStock;
    }

    if (Array.isArray(body.images)) product.images = parseStringArray(body.images);
    if (Array.isArray(body.tags)) {
      product.tags = parseStringArray(body.tags).map((t) => t.toLowerCase());
    }
    if (typeof body.isOrganic === 'boolean') product.isOrganic = body.isOrganic;
    if (typeof body.isFeatured === 'boolean') product.isFeatured = body.isFeatured;
    if (typeof body.isActive === 'boolean') product.isActive = body.isActive;

    if (body.nutritionInfo && typeof body.nutritionInfo === 'object') {
      product.nutritionInfo = {
        calories:
          typeof body.nutritionInfo.calories === 'string'
            ? body.nutritionInfo.calories.trim()
            : product.nutritionInfo?.calories || '',
        origin:
          typeof body.nutritionInfo.origin === 'string'
            ? body.nutritionInfo.origin.trim()
            : product.nutritionInfo?.origin || '',
        shelfLife:
          typeof body.nutritionInfo.shelfLife === 'string'
            ? body.nutritionInfo.shelfLife.trim()
            : product.nutritionInfo?.shelfLife || '',
      };
    }

    await product.save();

    const populated = await Product.findById(product._id)
      .populate('category', 'name slug')
      .populate('storeId', 'name logo')
      .lean();

    res.json({ success: true, data: populated });
  } catch (error) {
    console.error('updateProduct error:', error);
    res.status(500).json({ success: false, message: 'Failed to update product' });
  }
};

// DELETE /api/v1/products/:id - প্রোডাক্ট ডিলিট (নিজের স্টোরের Manager বা Admin)
export const deleteProduct = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid product ID' });
      return;
    }

    const product = await Product.findById(id);
    if (!product) {
      res.status(404).json({ success: false, message: 'Product not found' });
      return;
    }

    if (req.user.role === 'manager') {
      const store = await getManagerStore(req.user.id, req.user.storeId);
      if (!store || String(product.storeId) !== String(store._id)) {
        res.status(403).json({
          success: false,
          message: 'Forbidden: You can only delete products from your own store',
        });
        return;
      }
    }

    await product.deleteOne();
    res.json({ success: true, message: 'Product deleted successfully' });
  } catch (error) {
    console.error('deleteProduct error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete product' });
  }
};