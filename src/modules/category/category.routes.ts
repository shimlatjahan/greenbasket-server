import { Router } from 'express';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Category } from './category.model.ts';
import { Product } from '../product/product.model.ts';
import { protect, authorize } from '../../middlewares/auth.middleware.ts';

const router = Router();

const toSlug = (text: string): string =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// GET /api/v1/categories - সব অ্যাক্টিভ ক্যাটাগরি (প্রোডাক্ট সংখ্যাসহ)
router.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [categories, counts] = await Promise.all([
      Category.find({ isActive: true }).sort({ name: 1 }).lean(),
      Product.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { isActive: true } },
        { $group: { _id: '$category', count: { $sum: 1 } } },
      ]),
    ]);

    const countMap = new Map<string, number>(
      counts.map((item) => [String(item._id), item.count])
    );

    const data = categories.map((cat) => ({
      ...cat,
      productCount: countMap.get(String(cat._id)) || 0,
    }));

    res.json({ success: true, data });
  } catch (error) {
    console.error('getCategories error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch categories' });
  }
});

// POST /api/v1/categories - নতুন ক্যাটাগরি তৈরি (শুধু Admin)
router.post('/', protect, authorize('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';

    if (!name) {
      res.status(400).json({ success: false, message: 'Category name is required' });
      return;
    }

    const slug =
      typeof body.slug === 'string' && body.slug.trim() ? toSlug(body.slug) : toSlug(name);

    const exists = await Category.findOne({ $or: [{ slug }, { name }] });
    if (exists) {
      res.status(409).json({ success: false, message: 'Category already exists' });
      return;
    }

    const category = await Category.create({
      name,
      slug,
      description: typeof body.description === 'string' ? body.description.trim() : '',
      image: typeof body.image === 'string' ? body.image.trim() : '',
      isActive: body.isActive !== false,
    });

    res.status(201).json({ success: true, data: category });
  } catch (error) {
    console.error('createCategory error:', error);
    res.status(500).json({ success: false, message: 'Failed to create category' });
  }
});

// PATCH /api/v1/categories/:id - ক্যাটাগরি আপডেট (শুধু Admin)
router.patch(
  '/:id',
  protect,
  authorize('admin'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id || '');
      if (!mongoose.Types.ObjectId.isValid(id)) {
        res.status(400).json({ success: false, message: 'Invalid category ID' });
        return;
      }

      const category = await Category.findById(id);
      if (!category) {
        res.status(404).json({ success: false, message: 'Category not found' });
        return;
      }

      const body = req.body ?? {};
      if (typeof body.name === 'string' && body.name.trim()) {
        category.name = body.name.trim();
        category.slug =
          typeof body.slug === 'string' && body.slug.trim()
            ? toSlug(body.slug)
            : toSlug(body.name);
      }
      if (typeof body.description === 'string') category.description = body.description.trim();
      if (typeof body.image === 'string') category.image = body.image.trim();
      if (typeof body.isActive === 'boolean') category.isActive = body.isActive;

      await category.save();
      res.json({ success: true, data: category });
    } catch (error) {
      console.error('updateCategory error:', error);
      res.status(500).json({ success: false, message: 'Failed to update category' });
    }
  }
);

// DELETE /api/v1/categories/:id - ক্যাটাগরি ডিলিট (শুধু Admin)
router.delete(
  '/:id',
  protect,
  authorize('admin'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id || '');
      if (!mongoose.Types.ObjectId.isValid(id)) {
        res.status(400).json({ success: false, message: 'Invalid category ID' });
        return;
      }

      const linkedProducts = await Product.countDocuments({ category: id });
      if (linkedProducts > 0) {
        res.status(400).json({
          success: false,
          message: `Cannot delete: ${linkedProducts} product(s) use this category`,
        });
        return;
      }

      const deleted = await Category.findByIdAndDelete(id);
      if (!deleted) {
        res.status(404).json({ success: false, message: 'Category not found' });
        return;
      }

      res.json({ success: true, message: 'Category deleted successfully' });
    } catch (error) {
      console.error('deleteCategory error:', error);
      res.status(500).json({ success: false, message: 'Failed to delete category' });
    }
  }
);

export default router;