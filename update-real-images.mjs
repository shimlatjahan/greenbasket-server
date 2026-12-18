import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';

const PRODUCTS = [
  {
    slug: 'fresh-deshi-tomato',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Deshi+Tomato',
    queries: ['fresh red tomatoes', 'ripe red tomato'],
  },
  {
    slug: 'organic-red-potato',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Red+Potato',
    queries: ['fresh red potatoes', 'raw red potato'],
  },
  {
    slug: 'fresh-green-spinach',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Green+Spinach',
    queries: ['fresh green spinach leaves', 'spinach bunch'],
  },
  {
    slug: 'rajshahi-himsagar-mango',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Himsagar+Mango',
    queries: ['ripe yellow mango fruit', 'fresh mangoes'],
  },
  {
    slug: 'sagar-kola-banana',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Sagar+Banana',
    queries: ['ripe yellow bananas bunch', 'fresh bananas'],
  },
  {
    slug: 'farm-fresh-brown-eggs',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Brown+Eggs',
    queries: ['fresh brown eggs basket', 'brown chicken eggs'],
  },
  {
    slug: 'pure-cow-milk-pasteurized',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Cow+Milk',
    queries: ['fresh milk glass bottle', 'glass of milk bottle'],
  },
  {
    slug: 'miniket-premium-rice',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Miniket+Rice',
    queries: ['white rice grains bowl', 'uncooked white rice'],
  },
  {
    slug: 'red-lentil-deshi-mosur-dal',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Mosur+Dal',
    queries: ['red lentils bowl', 'masoor dal lentils'],
  },
  {
    slug: 'cold-pressed-mustard-oil',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Mustard+Oil',
    queries: ['mustard oil bottle', 'golden cooking oil bottle'],
  },
  {
    slug: 'pure-turmeric-powder',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Turmeric+Powder',
    queries: ['turmeric powder bowl', 'ground turmeric spice'],
  },
  {
    slug: 'sundarban-raw-honey',
    placeholder: 'https://placehold.co/600x600/e8f5e9/1b5e20?text=Sundarban+Honey',
    queries: ['raw honey jar golden', 'honey glass jar'],
  },
];

const BAD_WORDS =
  /logo|icon|clipart|vector|cartoon|drawing|illustration|diagram|map|flag|poster|stamp|painting|sketch|label|menu|chart|screenshot|infographic|signboard/i;
const BAD_EXT = /\.(svg|gif|tif|tiff|bmp)(\?|$)/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function hostPriority(url) {
  if (/staticflickr\.com|images\.pexels\.com|images\.unsplash\.com|cdn\.pixabay\.com/i.test(url)) {
    return 0;
  }
  if (/wikimedia\.org/i.test(url)) {
    return 2;
  }
  return 1;
}

async function verifyImageUrl(url) {
  if (!url || !url.startsWith('https://') || BAD_EXT.test(url)) return false;
  const isWiki = /wikimedia\.org/i.test(url);
  const headers = isWiki
    ? { 'User-Agent': 'GreenBasketDev/1.0 (local dev image check)' }
    : {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8',
        Referer: 'http://localhost:3000/',
      };

  try {
    const res = await fetch(url, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return false;
    const contentType = res.headers.get('content-type') || '';
    if (!/^image\/(jpeg|jpg|png|webp)/i.test(contentType)) return false;
    const buf = await res.arrayBuffer();
    return buf.byteLength >= 10_000 && buf.byteLength <= 5_000_000;
  } catch {
    return false;
  }
}

async function searchOpenverse(query, usedUrls) {
  const endpoint = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=20&mature=false&extension=jpg,jpeg,png`;
  try {
    const res = await fetch(endpoint, {
      headers: { 'User-Agent': 'GreenBasketDev/1.0' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const candidates = (data.results || [])
      .filter((item) => {
        if (!item?.url || usedUrls.has(item.url)) return false;
        if (BAD_EXT.test(item.url) || BAD_WORDS.test(item.title || '')) return false;
        if (item.width && item.height) {
          const ratio = item.width / item.height;
          if (item.width < 400 || item.height < 300 || ratio > 2.2 || ratio < 0.45) return false;
        }
        return true;
      })
      .sort((a, b) => hostPriority(a.url) - hostPriority(b.url));

    for (const cand of candidates.slice(0, 10)) {
      if (await verifyImageUrl(cand.url)) {
        return cand.url;
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function searchWikimedia(query, usedUrls) {
  const endpoint = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=640`;
  try {
    const res = await fetch(endpoint, {
      headers: { 'User-Agent': 'GreenBasketDev/1.0 (local dev image check)' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {});
    for (const p of pages) {
      const title = p?.title || '';
      const info = p?.imageinfo?.[0];
      if (!info || BAD_WORDS.test(title)) continue;
      if (!/^image\/(jpeg|png)$/i.test(info.mime || '')) continue;
      if ((info.width || 0) < 400) continue;
      const url = info.thumburl || info.url;
      if (!url || usedUrls.has(url)) continue;
      if (await verifyImageUrl(url)) {
        return url;
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function findRealImage(queries, usedUrls) {
  for (const q of queries) {
    const ov = await searchOpenverse(q, usedUrls);
    if (ov) return ov;
    await sleep(300);
  }
  for (const q of queries) {
    const wm = await searchWikimedia(q, usedUrls);
    if (wm) return wm;
    await sleep(300);
  }
  return null;
}

async function main() {
  const usedUrls = new Set();
  const resolved = [];

  console.log('Finding & verifying real image URLs...\n');
  for (const item of PRODUCTS) {
    const url = await findRealImage(item.queries, usedUrls);
    if (url) {
      usedUrls.add(url);
      resolved.push({ ...item, url });
      console.log(`OK   ${item.slug} -> ${url}`);
    } else {
      console.log(`MISS ${item.slug}`);
    }
    await sleep(300);
  }

  if (resolved.length === 0) {
    throw new Error('Could not find any verified image URLs.');
  }

  // 1. Update seedProducts.ts
  const seedPath = path.join(process.cwd(), 'src', 'seed', 'seedProducts.ts');
  let seedContent = fs.readFileSync(seedPath, 'utf8');
  let replacedInSeed = 0;
  for (const item of resolved) {
    const safeUrl = item.url.replace(/'/g, '%27');
    if (seedContent.includes(item.placeholder)) {
      seedContent = seedContent.replaceAll(item.placeholder, safeUrl);
      replacedInSeed++;
    }
  }
  fs.writeFileSync(seedPath, seedContent, 'utf8');
  console.log(`\nseedProducts.ts updated: ${replacedInSeed}/${resolved.length} placeholders replaced`);

  // 2. Update live MongoDB
  let mongoClientToClose = null;
  try {
    let dbMod = null;
    try {
      dbMod = await import('./src/config/db.ts');
    } catch (err) {
      console.log('Note: could not import src/config/db.ts directly, falling back to mongoose.connect:', err.message);
    }

    if (dbMod?.connectDB) {
      await dbMod.connectDB();
      mongoClientToClose = dbMod.mongoClient || null;
    } else {
      if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing from .env');
      await mongoose.connect(process.env.MONGODB_URI);
    }

    const col = mongoose.connection.db.collection('products');
    let matched = 0;
    let modified = 0;
    for (const item of resolved) {
      const safeUrl = item.url.replace(/'/g, '%27');
      const result = await col.updateOne({ slug: item.slug }, { $set: { images: [safeUrl] } });
      matched += result.matchedCount;
      modified += result.modifiedCount;
      if (result.matchedCount === 0) {
        console.log(`WARN not found in DB: ${item.slug}`);
      }
    }
    console.log(`MongoDB updated: matched=${matched}, modified=${modified}`);
  } finally {
    await mongoose.disconnect().catch(() => {});
    if (mongoClientToClose) await mongoClientToClose.close().catch(() => {});
  }
}

main()
  .then(() => {
    console.log('\nDONE! Hard refresh http://localhost:3000 (Ctrl + Shift + R).');
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nERROR:', err.message);
    process.exit(1);
  });