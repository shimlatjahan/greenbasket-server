import mongoose from 'mongoose';
import { connectDB } from '../config/db.ts';
import { Product } from '../modules/product/product.model.ts';

// Usage: npx tsx src/seed/updateProductImage.ts --slug cold-pressed-mustard-oil --url https://...
const args = process.argv.slice(2);
const readArg = (flag: string): string => {
  const index = args.indexOf(flag);
  return index >= 0 && args[index + 1] ? args[index + 1].trim() : '';
};

const slug = readArg('--slug');
const imageUrl = readArg('--url');

const run = async (): Promise<void> => {
  if (!slug || !/^https?:\/\/\S+$/i.test(imageUrl)) {
    console.error('Usage: npx tsx src/seed/updateProductImage.ts --slug <product-slug> --url <https-image-url>');
    process.exitCode = 1;
    return;
  }

  await connectDB();
  try {
    const product = await Product.findOneAndUpdate(
      { slug },
      { $set: { images: [imageUrl] } },
      { new: true }
    );

    if (!product) {
      console.error(`No product found with slug: ${slug}`);
      process.exitCode = 1;
      return;
    }

    console.log(`Updated image for "${product.title}" (${product.slug})`);
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((err) => {
  console.error('Failed to update product image:', err);
  process.exit(1);
});