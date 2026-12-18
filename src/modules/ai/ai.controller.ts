import type { Request, Response } from 'express';
import { env } from '../../config/env.ts';
import { Product } from '../product/product.model.ts';

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: {
    message?: string;
    status?: string;
    code?: number;
  };
}

interface GeminiModelListResponse {
  models?: Array<{
    name?: string;
    supportedGenerationMethods?: string[];
  }>;
}

interface RecipeIngredientItem {
  name: string;
  quantity: string;
  searchKeyword?: string;
}

interface RecipePayload {
  dish: string;
  servings: number;
  summary: string;
  ingredients: RecipeIngredientItem[];
  steps: string[];
}

interface HistoryItem {
  role: 'user' | 'model';
  text: string;
}

interface CatalogProductItem {
  title: string;
  price: number;
  discountPrice: number;
  unit: string;
  stock: number;
  isOrganic?: boolean;
  category?: unknown;
}

class GeminiApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
  }
}

const DEFAULT_MODEL = 'gemini-2.5-flash';
const MODEL_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedFallbackModels: string[] = [];
let lastModelFetchAt = 0;

const escapeRegex = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const getEffectivePrice = (p: CatalogProductItem): number =>
  p.discountPrice > 0 && p.discountPrice < p.price ? p.discountPrice : p.price;

const isRetryableGeminiError = (error: unknown): boolean => {
  if (error instanceof GeminiApiError) {
    if ([404, 429, 500, 502, 503, 504].includes(error.status)) {
      return true;
    }
  }
  const msg = error instanceof Error ? error.message : String(error);
  return /high demand|overloaded|unavailable|resource exhausted|rate limit|quota|not found|try again|timed out|abort/i.test(
    msg
  );
};

const fetchWithTimeout = async (
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<globalThis.Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const discoverFallbackModels = async (primaryModel: string): Promise<string[]> => {
  const now = Date.now();
  if (cachedFallbackModels.length > 0 && now - lastModelFetchAt < MODEL_CACHE_TTL_MS) {
    return cachedFallbackModels.filter((m) => m !== primaryModel);
  }

  try {
    const response = await fetchWithTimeout(
      'https://generativelanguage.googleapis.com/v1beta/models',
      {
        method: 'GET',
        headers: {
          'x-goog-api-key': env.GEMINI_API_KEY,
        },
      },
      10000
    );

    if (!response.ok) return [];

    const data = (await response.json()) as GeminiModelListResponse;
    const rawModels = Array.isArray(data.models) ? data.models : [];

    const excludedPattern =
      /embedding|aqa|imagen|veo|tts|audio|music|lyria|robotics|computer-use|deep-research|learnlm|image|gemma/i;

    const candidates = rawModels
      .filter((m) => {
        const methods = m.supportedGenerationMethods || [];
        return typeof m.name === 'string' && methods.includes('generateContent');
      })
      .map((m) => (m.name || '').replace(/^models\//, '').trim())
      .filter(
        (name) =>
          name.startsWith('gemini-') &&
          name !== primaryModel &&
          !excludedPattern.test(name)
      );

    const unique = Array.from(new Set(candidates));

    const scoreModel = (name: string): number => {
      const lower = name.toLowerCase();
      let score = 4;
      if (lower.includes('flash-lite')) score = 0;
      else if (lower.includes('flash')) score = 1;
      else if (lower.includes('pro')) score = 3;
      if (lower.includes('preview') || lower.includes('exp')) score += 1;
      return score;
    };

    unique.sort((a, b) => scoreModel(a) - scoreModel(b));

    cachedFallbackModels = unique.slice(0, 6);
    lastModelFetchAt = now;

    return cachedFallbackModels.filter((m) => m !== primaryModel).slice(0, 4);
  } catch (err) {
    console.warn('Could not fetch Gemini model list:', err);
    return [];
  }
};

const callSingleGeminiModel = async (
  model: string,
  systemPrompt: string,
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>,
  jsonMode = false
): Promise<string> => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents,
        generationConfig: {
          temperature: jsonMode ? 0.3 : 0.6,
          maxOutputTokens: 2048,
          ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    },
    20000
  );

  let data: GeminiResponse = {};
  try {
    data = (await response.json()) as GeminiResponse;
  } catch {
    throw new GeminiApiError(
      `Gemini returned non-JSON response (${response.status})`,
      response.status
    );
  }

  if (!response.ok) {
    throw new GeminiApiError(
      data.error?.message || `Gemini API failed with status ${response.status}`,
      response.status
    );
  }

  const text = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new GeminiApiError('Gemini returned an empty response', 502);
  }

  return text;
};

const callGeminiWithFallback = async (
  systemPrompt: string,
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>,
  jsonMode = false
): Promise<{ text: string; modelUsed: string }> => {
  const primaryModel = (env.GEMINI_API_MODEL || DEFAULT_MODEL).trim();
  let lastError: unknown;

  // 1) Try primary model (with 1 quick retry for temporary spikes)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callSingleGeminiModel(
        primaryModel,
        systemPrompt,
        contents,
        jsonMode
      );
      return { text, modelUsed: primaryModel };
    } catch (error) {
      lastError = error;
      const isNotFound = error instanceof GeminiApiError && error.status === 404;
      if (isNotFound || !isRetryableGeminiError(error)) {
        break;
      }
      if (attempt === 0) {
        await delay(700);
      }
    }
  }

  // 2) Try alternative models available on this API key
  if (isRetryableGeminiError(lastError)) {
    const fallbackModels = await discoverFallbackModels(primaryModel);
    for (const model of fallbackModels) {
      try {
        const text = await callSingleGeminiModel(
          model,
          systemPrompt,
          contents,
          jsonMode
        );
        console.log(`Gemini fallback succeeded with model: ${model}`);
        return { text, modelUsed: model };
      } catch (error) {
        lastError = error;
        console.warn(`Gemini fallback model ${model} failed:`, error);
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All Gemini models are temporarily unavailable');
};

const buildCatalogFallbackReply = (
  message: string,
  products: CatalogProductItem[]
): string => {
  const lower = message.toLowerCase();
  const isBangla = /[\u0980-\u09FF]/.test(message);
  const note = isBangla
    ? '\n\n(নোট: Gemini AI এখন সাময়িকভাবে ব্যস্ত, তাই GreenBasket-এর লাইভ স্টোর ডেটা থেকে এই উত্তরটি দেওয়া হলো।)'
    : '\n\n(Note: Gemini AI is temporarily busy right now, so this reply is generated from live GreenBasket inventory.)';

  const formatLine = (p: CatalogProductItem): string => {
    const price = getEffectivePrice(p);
    return `• ${p.title} (${p.unit}) — ৳${price} (Stock: ${p.stock})`;
  };

  if (/\b(delivery|shipping|charge|fee)\b|ডেলিভারি/i.test(message)) {
    return (
      (isBangla
        ? 'GreenBasket-এ ডেলিভারি চার্জ ৳60। ৳1,000 বা তার বেশি অর্ডারে ডেলিভারি একদম ফ্রি!'
        : 'Delivery fee at GreenBasket is ৳60, and orders of ৳1,000 or more get free delivery.') +
      note
    );
  }

  if (
    /^(hi|hey|hello|helo|salam|assalamu|hola|good\s*(morning|afternoon|evening))\b/i.test(
      lower.trim()
    )
  ) {
    const featured = products.slice(0, 4).map(formatLine).join('\n');
    const body = isBangla
      ? `হ্যালো! আমি GreenBasket অ্যাসিস্ট্যান্ট। এখন আমাদের স্টোরে পাওয়া যাচ্ছে এমন কিছু পণ্য:\n${featured || 'এখনো কোনো প্রোডাক্ট লিস্ট করা হয়নি।'}\n\nকোনো নির্দিষ্ট পণ্য, দাম বা ডেলিভারি সম্পর্কে জানতে চাইলে লিখুন!`
      : `Hey! Welcome to GreenBasket. Here are a few items available right now:\n${featured || 'No products are currently listed.'}\n\nAsk me about any product, price, or delivery fee!`;
    return body + note;
  }

  const stopWords = new Set([
    'the',
    'and',
    'for',
    'with',
    'please',
    'answer',
    'want',
    'need',
    'show',
    'give',
    'list',
    'about',
    'under',
    'from',
    'what',
    'your',
    'have',
    'can',
    'you',
    'me',
  ]);

  const tokens = Array.from(
    new Set(
      lower
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !stopWords.has(w))
    )
  );

  const matched =
    tokens.length > 0
      ? products.filter((p) => {
          const cat = p.category as { name?: string } | null;
          const haystack = `${p.title} ${cat?.name || ''}`.toLowerCase();
          return tokens.some((tok) => haystack.includes(tok));
        })
      : [];

  if (matched.length > 0) {
    const listText = matched.slice(0, 6).map(formatLine).join('\n');
    return (
      (isBangla
        ? `আপনার মেসেজ অনুযায়ী GreenBasket-এ এই পণ্যগুলো পাওয়া গেছে:\n${listText}`
        : `Here are matching items currently available in GreenBasket:\n${listText}`) +
      note
    );
  }

  const topItems = products.slice(0, 5).map(formatLine).join('\n');
  return (
    (isBangla
      ? `আপনার জিজ্ঞাসিত পণ্যের হুবহু মিল পাওয়া যায়নি, তবে আমাদের জনপ্রিয় কিছু পণ্য দেখুন:\n${topItems || 'এখনো কোনো প্রোডাক্ট পাওয়া যায়নি।'}`
      : `I couldn't find an exact match for "${message}", but here are some popular items available right now:\n${topItems || 'No products are currently available.'}`) +
    note
  );
};

const buildRecipeFallback = (dish: string, servings: number): RecipePayload => {
  const lower = dish.toLowerCase();
  const scale = Math.max(1, Math.round((servings / 4) * 10) / 10);
  const note =
    'Gemini AI is temporarily busy, so we prepared a starter ingredient guide matched to live GreenBasket stock.';

  if (lower.includes('tehari')) {
    return {
      dish,
      servings,
      summary: `Traditional Bangladeshi aromatic beef tehari with mustard oil and fragrant rice. ${note}`,
      ingredients: [
        { name: 'Chinigura or Basmati Rice', quantity: `${Math.round(500 * scale)} g`, searchKeyword: 'rice' },
        { name: 'Beef (small cubes)', quantity: `${Math.round(600 * scale)} g`, searchKeyword: 'beef' },
        { name: 'Mustard Oil', quantity: `${Math.round(120 * scale)} ml`, searchKeyword: 'oil' },
        { name: 'Onion (sliced)', quantity: `${Math.round(250 * scale)} g`, searchKeyword: 'onion' },
        { name: 'Ginger & Garlic Paste', quantity: `${Math.round(3 * scale)} tbsp`, searchKeyword: 'ginger' },
        { name: 'Plain Yogurt / Curd', quantity: `${Math.round(120 * scale)} g`, searchKeyword: 'yogurt' },
        { name: 'Green Chili & Garam Masala', quantity: 'To taste', searchKeyword: 'chili' },
      ],
      steps: [
        'Marinate beef with ginger-garlic paste, yogurt, salt, and garam masala for 30 minutes.',
        'Heat mustard oil, fry sliced onions until golden, and cook the beef until tender.',
        'Add washed rice and sauté briefly with green chilies, then pour warm water (double the rice volume).',
        'Cover and simmer on low heat until the rice is fluffy and aromatic.',
      ],
    };
  }

  if (lower.includes('biryani') || lower.includes('biriyani')) {
    return {
      dish,
      servings,
      summary: `Fragrant layered biryani with spiced meat and aromatic rice. ${note}`,
      ingredients: [
        { name: 'Basmati / Chinigura Rice', quantity: `${Math.round(500 * scale)} g`, searchKeyword: 'rice' },
        { name: 'Chicken or Beef', quantity: `${Math.round(600 * scale)} g`, searchKeyword: 'chicken' },
        { name: 'Potatoes (halved)', quantity: `${Math.round(300 * scale)} g`, searchKeyword: 'potato' },
        { name: 'Onion (fried / beresta)', quantity: `${Math.round(250 * scale)} g`, searchKeyword: 'onion' },
        { name: 'Cooking Oil or Ghee', quantity: `${Math.round(100 * scale)} ml`, searchKeyword: 'ghee' },
        { name: 'Yogurt & Biryani Spices', quantity: 'To taste', searchKeyword: 'spice' },
      ],
      steps: [
        'Marinate meat with yogurt, ginger-garlic paste, and biryani spices for 30 minutes.',
        'Cook the meat and lightly fried potatoes until tender with a rich gravy.',
        'Parboil soaked rice with whole spices until 70% cooked, then drain.',
        'Layer rice over meat, top with fried onions and ghee, and steam on low heat for 20 minutes.',
      ],
    };
  }

  if (lower.includes('khichuri')) {
    return {
      dish,
      servings,
      summary: `Comforting Bangladeshi rice and lentil khichuri with warm spices. ${note}`,
      ingredients: [
        { name: 'Rice', quantity: `${Math.round(350 * scale)} g`, searchKeyword: 'rice' },
        { name: 'Lentils (Dal)', quantity: `${Math.round(200 * scale)} g`, searchKeyword: 'dal' },
        { name: 'Turmeric Powder', quantity: `${Math.max(1, Math.round(scale))} tsp`, searchKeyword: 'turmeric' },
        { name: 'Onion & Garlic', quantity: `${Math.round(150 * scale)} g`, searchKeyword: 'onion' },
        { name: 'Oil or Ghee', quantity: `${Math.round(60 * scale)} ml`, searchKeyword: 'oil' },
        { name: 'Seasonal Vegetables / Potato', quantity: `${Math.round(250 * scale)} g`, searchKeyword: 'potato' },
      ],
      steps: [
        'Wash and soak rice and lentils for 15 minutes.',
        'Sauté onion, garlic, ginger, and turmeric in oil or ghee.',
        'Add rice, lentils, and vegetables; stir for 2–3 minutes.',
        'Pour warm water, cover, and simmer until soft and fragrant.',
      ],
    };
  }

  return {
    dish,
    servings,
    summary: `Essential pantry ingredients for preparing ${dish}. ${note}`,
    ingredients: [
      { name: 'Cooking Oil / Mustard Oil', quantity: `${Math.round(4 * scale)} tbsp`, searchKeyword: 'oil' },
      { name: 'Rice or Main Carb', quantity: `${Math.round(350 * scale)} g`, searchKeyword: 'rice' },
      { name: 'Onion & Garlic', quantity: `${Math.round(150 * scale)} g`, searchKeyword: 'onion' },
      { name: 'Turmeric & Basic Spices', quantity: 'To taste', searchKeyword: 'turmeric' },
      { name: 'Fresh Vegetables / Potato', quantity: `${Math.round(300 * scale)} g`, searchKeyword: 'potato' },
      { name: 'Tomatoes or Green Chili', quantity: 'To taste', searchKeyword: 'tomato' },
    ],
    steps: [
      'Wash and prep all fresh produce and protein ingredients.',
      'Heat oil in a pan and sauté aromatics (onion, garlic, ginger) until fragrant.',
      'Add spices and main ingredients, cooking on medium heat until tender.',
      'Adjust salt and seasoning, then serve warm.',
    ],
  };
};

// GET /api/v1/ai/status
export const getAiStatus = (_req: Request, res: Response): void => {
  res.json({
    success: true,
    data: {
      configured: Boolean(env.GEMINI_API_KEY),
      model: env.GEMINI_API_MODEL || DEFAULT_MODEL,
    },
  });
};

// POST /api/v1/ai/chat
export const chatWithAssistant = async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body ?? {};
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!message || message.length > 1000) {
      res.status(400).json({
        success: false,
        message: 'Message is required and must be under 1000 characters',
      });
      return;
    }

    const products = (await Product.find({ isActive: true })
      .populate('category', 'name')
      .select('title price discountPrice unit stock isOrganic category')
      .limit(40)
      .lean()) as unknown as CatalogProductItem[];

    if (!env.GEMINI_API_KEY) {
      res.json({
        success: true,
        data: {
          reply: buildCatalogFallbackReply(message, products),
          modelUsed: 'catalog-fallback',
          fallback: true,
        },
      });
      return;
    }

    const catalogText = products
      .map((p) => {
        const effectivePrice = getEffectivePrice(p);
        const cat = p.category as { name?: string } | null;
        return `- ${p.title} (${p.unit}) | ৳${effectivePrice} | Stock: ${p.stock} | Category: ${cat?.name || 'General'}${p.isOrganic ? ' | Organic' : ''}`;
      })
      .join('\n');

    const systemPrompt = `You are GreenBasket AI, a friendly and concise grocery shopping assistant for Bangladesh.
Always answer in the same language the user writes (Bangla, Banglish, or English).
Prices are in BDT (৳). Delivery fee is ৳60, and orders of ৳1000 or more get free delivery.
Only recommend products and exact prices from the live catalog below. If an item is not listed, politely mention it is currently unavailable.

Live GreenBasket Catalog:
${catalogText || 'No products available right now.'}`;

    const rawHistory: unknown[] = Array.isArray(body.history) ? body.history : [];
    const historyContents = rawHistory
      .filter(
        (h: unknown): h is HistoryItem =>
          Boolean(h) &&
          typeof h === 'object' &&
          ((h as { role?: unknown }).role === 'user' ||
            (h as { role?: unknown }).role === 'model') &&
          typeof (h as { text?: unknown }).text === 'string' &&
          (h as { text: string }).text.trim().length > 0
      )
      .slice(-10)
      .map((h: HistoryItem) => ({
        role: h.role,
        parts: [{ text: h.text.trim().slice(0, 1000) }],
      }));

    while (historyContents.length > 0 && historyContents[0]?.role === 'model') {
      historyContents.shift();
    }

    const contents = [
      ...historyContents,
      { role: 'user' as const, parts: [{ text: message }] },
    ];

    try {
      const { text, modelUsed } = await callGeminiWithFallback(
        systemPrompt,
        contents,
        false
      );

      res.json({
        success: true,
        data: {
          reply: text,
          modelUsed,
          fallback: false,
        },
      });
    } catch (aiError) {
      console.warn('chatWithAssistant Gemini unavailable, using catalog fallback:', aiError);
      res.json({
        success: true,
        data: {
          reply: buildCatalogFallbackReply(message, products),
          modelUsed: 'catalog-fallback',
          fallback: true,
        },
      });
    }
  } catch (error) {
    console.error('chatWithAssistant error:', error);
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : 'AI assistant failed to respond',
    });
  }
};

// POST /api/v1/ai/recipe-ingredients
export const suggestRecipeIngredients = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const body = req.body ?? {};
    const dish = typeof body.dish === 'string' ? body.dish.trim() : '';
    const servings = Math.min(20, Math.max(1, Number(body.servings) || 4));

    if (!dish || dish.length > 120) {
      res.status(400).json({
        success: false,
        message: 'Please provide a dish name (up to 120 characters)',
      });
      return;
    }

    let recipe: RecipePayload;
    let modelUsed = 'catalog-fallback';
    let fallback = false;

    if (!env.GEMINI_API_KEY) {
      recipe = buildRecipeFallback(dish, servings);
      fallback = true;
    } else {
      const systemPrompt = `You are a culinary planner for GreenBasket grocery store in Bangladesh.
Return ONLY valid JSON matching this exact shape:
{
  "dish": "string",
  "servings": number,
  "summary": "short 1-2 sentence overview",
  "ingredients": [
    { "name": "ingredient name", "quantity": "amount with unit", "searchKeyword": "single English grocery keyword like tomato, rice, oil, milk, egg, potato, turmeric, dal, mango" }
  ],
  "steps": ["step 1", "step 2", "step 3", "step 4"]
}`;

      const userPrompt = `List ingredients and concise cooking steps for "${dish}" serving ${servings} people.`;

      try {
        const result = await callGeminiWithFallback(
          systemPrompt,
          [{ role: 'user', parts: [{ text: userPrompt }] }],
          true
        );

        const cleaned = result.text
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/, '')
          .trim();

        const parsed = JSON.parse(cleaned) as RecipePayload;
        recipe = {
          dish: parsed.dish || dish,
          servings: parsed.servings || servings,
          summary: parsed.summary || '',
          ingredients: Array.isArray(parsed.ingredients) ? parsed.ingredients : [],
          steps: Array.isArray(parsed.steps) ? parsed.steps : [],
        };
        modelUsed = result.modelUsed;
      } catch (aiError) {
        console.warn(
          'suggestRecipeIngredients Gemini unavailable, using fallback:',
          aiError
        );
        recipe = buildRecipeFallback(dish, servings);
        fallback = true;
      }
    }

    const keywords = Array.from(
      new Set(
        recipe.ingredients
          .map((item) =>
            typeof item.searchKeyword === 'string' ? item.searchKeyword.trim() : ''
          )
          .filter((kw) => kw.length >= 2)
      )
    ).slice(0, 12);

    const matchedProducts =
      keywords.length > 0
        ? await Product.find({
            isActive: true,
            stock: { $gt: 0 },
            $or: keywords.flatMap((kw) => {
              const rx = new RegExp(escapeRegex(kw), 'i');
              return [{ title: rx }, { tags: rx }];
            }),
          })
            .populate('category', 'name slug')
            .select('title slug price discountPrice unit stock images isOrganic category')
            .limit(12)
            .lean()
        : [];

    res.json({
      success: true,
      data: {
        recipe,
        matchedProducts,
        modelUsed,
        fallback,
      },
    });
  } catch (error) {
    console.error('suggestRecipeIngredients error:', error);
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : 'Failed to generate recipe suggestions',
    });
  }
};