import mongoose from 'mongoose';
import { connectDB, mongoClient } from '../config/db.ts';
import { Store } from '../modules/store/store.model.ts';
import { Category } from '../modules/category/category.model.ts';
import { Product } from '../modules/product/product.model.ts';

const sampleCategories = [
  { name: 'Vegetables', slug: 'vegetables', description: 'Fresh farm vegetables' },
  { name: 'Fruits', slug: 'fruits', description: 'Seasonal fresh fruits' },
  { name: 'Dairy & Eggs', slug: 'dairy-eggs', description: 'Pure milk, yogurt, and eggs' },
  { name: 'Rice & Grains', slug: 'rice-grains', description: 'Aromatic rice, lentils, and grains' },
  { name: 'Spices & Oil', slug: 'spices-oil', description: 'Pure mustard oil and natural spices' },
  { name: 'Organic Pantry', slug: 'organic-pantry', description: 'Raw honey, dates, and healthy essentials' },
];

const sampleProducts = [
  {
    title: 'Fresh Deshi Tomato',
    slug: 'fresh-deshi-tomato',
    description: 'Handpicked ripe red tomatoes sourced directly from local farmers.',
    price: 75,
    discountPrice: 60,
    unit: '1 kg',
    stock: 80,
    categorySlug: 'vegetables',
    images: ['https://live.staticflickr.com/8218/8322523531_73bbdede57.jpg'],
    tags: ['tomato', 'vegetable', 'fresh', 'salad'],
    isOrganic: true,
    isFeatured: true,
    averageRating: 4.8,
    reviewCount: 24,
    soldCount: 150,
    nutritionInfo: { calories: '18 kcal / 100g', origin: 'Bogura', shelfLife: '5-7 days' },
  },
  {
    title: 'Organic Red Potato',
    slug: 'organic-red-potato',
    description: 'Clean, nutrient-rich red potatoes ideal for curries and fries.',
    price: 55,
    discountPrice: 0,
    unit: '1 kg',
    stock: 120,
    categorySlug: 'vegetables',
    images: ['https://live.staticflickr.com/104/301319642_4b50852a88_b.jpg'],
    tags: ['potato', 'alu', 'organic', 'vegetable'],
    isOrganic: true,
    isFeatured: false,
    averageRating: 4.5,
    reviewCount: 18,
    soldCount: 210,
    nutritionInfo: { calories: '77 kcal / 100g', origin: 'Munshiganj', shelfLife: '2-3 weeks' },
  },
  {
    title: 'Fresh Green Spinach',
    slug: 'fresh-green-spinach',
    description: 'Crisp, pesticide-free palong shak washed and ready to cook.',
    price: 35,
    discountPrice: 28,
    unit: '1 bunch',
    stock: 50,
    categorySlug: 'vegetables',
    images: ['https://live.staticflickr.com/2488/3856064468_c42f4132f3_b.jpg'],
    tags: ['spinach', 'shak', 'leafy', 'green'],
    isOrganic: true,
    isFeatured: false,
    averageRating: 4.7,
    reviewCount: 12,
    soldCount: 95,
    nutritionInfo: { calories: '23 kcal / 100g', origin: 'Gazipur', shelfLife: '3 days' },
  },
  {
    title: 'Rajshahi Himsagar Mango',
    slug: 'rajshahi-himsagar-mango',
    description: 'Sweet, fiberless, naturally ripened Himsagar mangoes.',
    price: 220,
    discountPrice: 195,
    unit: '1 kg',
    stock: 40,
    categorySlug: 'fruits',
    images: ['https://live.staticflickr.com/2886/9252701345_e3f5b238d4_b.jpg'],
    tags: ['mango', 'fruit', 'sweet', 'seasonal'],
    isOrganic: true,
    isFeatured: true,
    averageRating: 4.9,
    reviewCount: 41,
    soldCount: 300,
    nutritionInfo: { calories: '60 kcal / 100g', origin: 'Rajshahi', shelfLife: '4-5 days' },
  },
  {
    title: 'Sagar Kola (Banana)',
    slug: 'sagar-kola-banana',
    description: 'Naturally sweet ripe bananas packed with potassium.',
    price: 110,
    discountPrice: 0,
    unit: '1 dozen',
    stock: 60,
    categorySlug: 'fruits',
    images: ['https://live.staticflickr.com/8092/8462993806_a1861baa20_b.jpg'],
    tags: ['banana', 'kola', 'fruit', 'energy'],
    isOrganic: false,
    isFeatured: false,
    averageRating: 4.4,
    reviewCount: 15,
    soldCount: 130,
    nutritionInfo: { calories: '89 kcal / 100g', origin: 'Narsingdi', shelfLife: '4 days' },
  },
  {
    title: 'Farm Fresh Brown Eggs',
    slug: 'farm-fresh-brown-eggs',
    description: 'High-protein brown eggs collected daily from healthy farms.',
    price: 165,
    discountPrice: 150,
    unit: '12 pcs',
    stock: 90,
    categorySlug: 'dairy-eggs',
    images: ['https://live.staticflickr.com/8703/16849713779_0ee91ed86e_b.jpg'],
    tags: ['eggs', 'dim', 'protein', 'breakfast'],
    isOrganic: false,
    isFeatured: true,
    averageRating: 4.8,
    reviewCount: 32,
    soldCount: 280,
    nutritionInfo: { calories: '72 kcal / egg', origin: 'Savar', shelfLife: '14 days' },
  },
  {
    title: 'Pure Cow Milk (Pasteurized)',
    slug: 'pure-cow-milk-pasteurized',
    description: 'Fresh, creamy full-fat milk with no preservatives added.',
    price: 105,
    discountPrice: 0,
    unit: '1 L',
    stock: 45,
    categorySlug: 'dairy-eggs',
    images: ['https://live.staticflickr.com/5298/5512783275_6b95c3e01b_b.jpg'],
    tags: ['milk', 'dudh', 'dairy', 'calcium'],
    isOrganic: true,
    isFeatured: false,
    averageRating: 4.6,
    reviewCount: 20,
    soldCount: 190,
    nutritionInfo: { calories: '61 kcal / 100ml', origin: 'Sirajganj', shelfLife: '3 days chilled' },
  },
  {
    title: 'Miniket Premium Rice',
    slug: 'miniket-premium-rice',
    description: 'Slender, aged Miniket rice with soft texture for everyday meals.',
    price: 390,
    discountPrice: 365,
    unit: '5 kg',
    stock: 70,
    categorySlug: 'rice-grains',
    images: ['https://live.staticflickr.com/5046/5333106385_3d274d8e2d_b.jpg'],
    tags: ['rice', 'chal', 'miniket', 'grain'],
    isOrganic: false,
    isFeatured: true,
    averageRating: 4.7,
    reviewCount: 28,
    soldCount: 240,
    nutritionInfo: { calories: '130 kcal / 100g cooked', origin: 'Naogaon', shelfLife: '12 months' },
  },
  {
    title: 'Red Lentil (Deshi Mosur Dal)',
    slug: 'red-lentil-deshi-mosur-dal',
    description: 'Protein-packed local red lentils that cook quickly and taste rich.',
    price: 145,
    discountPrice: 0,
    unit: '1 kg',
    stock: 100,
    categorySlug: 'rice-grains',
    images: ['https://live.staticflickr.com/3444/3210281474_f3950cb1c0_b.jpg'],
    tags: ['dal', 'lentil', 'protein', 'grain'],
    isOrganic: true,
    isFeatured: false,
    averageRating: 4.6,
    reviewCount: 14,
    soldCount: 165,
    nutritionInfo: { calories: '352 kcal / 100g dry', origin: 'Faridpur', shelfLife: '12 months' },
  },
  {
    title: 'Cold-Pressed Mustard Oil',
    slug: 'cold-pressed-mustard-oil',
    description: 'Traditional ghani-pressed pure mustard oil with strong natural aroma.',
    price: 295,
    discountPrice: 265,
    unit: '1 L',
    stock: 55,
    categorySlug: 'spices-oil',
    images: ['https://media.istockphoto.com/id/483924118/photo/mustard-oil-cake-with-flower.jpg?s=1024x1024&w=is&k=20&c=-cD1jh5HKJ5VHCZqoWBjHzXtOpeuJJTWsxA9kmtc6a0='],
    tags: ['oil', 'mustard', 'shorisha', 'cooking'],
    isOrganic: true,
    isFeatured: true,
    averageRating: 4.9,
    reviewCount: 37,
    soldCount: 225,
    nutritionInfo: { calories: '884 kcal / 100g', origin: 'Tangail', shelfLife: '10 months' },
  },
  {
    title: 'Pure Turmeric Powder',
    slug: 'pure-turmeric-powder',
    description: 'Stone-ground vibrant halud powder without artificial color.',
    price: 120,
    discountPrice: 0,
    unit: '250 gm',
    stock: 65,
    categorySlug: 'spices-oil',
    images: ['https://live.staticflickr.com/5252/5519129659_035b031027.jpg'],
    tags: ['spice', 'turmeric', 'halud', 'organic'],
    isOrganic: true,
    isFeatured: false,
    averageRating: 4.7,
    reviewCount: 19,
    soldCount: 112,
    nutritionInfo: { calories: '312 kcal / 100g', origin: 'Khagrachhari', shelfLife: '12 months' },
  },
  {
    title: 'Sundarban Raw Honey',
    slug: 'sundarban-raw-honey',
    description: 'Unprocessed wildflower honey harvested directly from Sundarban forests.',
    price: 650,
    discountPrice: 590,
    unit: '500 gm',
    stock: 30,
    categorySlug: 'organic-pantry',
    images: ['https://live.staticflickr.com/60/225555649_e459189661.jpg'],
    tags: ['honey', 'modhu', 'raw', 'organic', 'healthy'],
    isOrganic: true,
    isFeatured: true,
    averageRating: 5.0,
    reviewCount: 52,
    soldCount: 178,
    nutritionInfo: { calories: '304 kcal / 100g', origin: 'Sundarban', shelfLife: '24 months' },
  },
];

const seed = async () => {
  await connectDB();

  try {
    let store = await Store.findOne({ managerId: 'seed-manager' });
    if (!store) {
      store = await Store.create({
        name: 'GreenBasket Fresh Hub',
        description: 'Official organic and farm-fresh grocery hub',
        address: 'Dhaka, Bangladesh',
        managerId: 'seed-manager',
      });
    }

    const categoryMap = new Map<string, mongoose.Types.ObjectId>();
    for (const cat of sampleCategories) {
      const doc = await Category.findOneAndUpdate(
        { slug: cat.slug },
        { $setOnInsert: cat },
        { upsert: true, new: true }
      );
      categoryMap.set(cat.slug, doc._id as mongoose.Types.ObjectId);
    }

    for (const item of sampleProducts) {
      const categoryId = categoryMap.get(item.categorySlug);
      if (!categoryId) continue;

      const { categorySlug: _ignored, ...rest } = item;
      await Product.findOneAndUpdate(
        { slug: item.slug },
        {
          $setOnInsert: {
            ...rest,
            category: categoryId,
            storeId: store._id,
            isActive: true,
          },
        },
        { upsert: true, new: true }
      );
    }

    console.log('✅ Seeded 1 store, 6 categories, and 12 products successfully');
  } finally {
    await mongoose.disconnect();
    await mongoClient.close();
    process.exit(0);
  }
};

seed().catch((error) => {
  console.error('❌ Seed failed:', error);
  process.exit(1);
});