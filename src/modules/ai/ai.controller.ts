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
  };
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

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const callGemini = async (
  systemPrompt: string,
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>,
  jsonMode = false
): Promise<string> => {
  const model = env.GEMINI_API_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(url, {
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
        maxOutputTokens: 1024,
        ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
      },
    }),
  });

  const data = (await response.json()) as GeminiResponse;

  if (!response.ok) {
    throw new Error(data.error?.message || `Gemini API failed with status ${response.status}`);
  }

  const text = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('Gemini returned an empty response');
  }

  return text;
};

// GET /api/v1/ai/status - Gemini AI সেটআপ আছে কি না চেক করা (কোনো API key ফাঁস না করে)
export const getAiStatus = (_req: Request, res: Response): void => {
  res.json({
    success: true,
    data: {
      configured: Boolean(env.GEMINI_API_KEY),
      model: env.GEMINI_API_MODEL || 'gemini-2.5-flash',
    },
  });
};

// POST /api/v1/ai/chat - লাইভ ইনভেন্টরি দেখে স্মার্ট গ্রোসারি চ্যাট অ্যাসিস্ট্যান্ট
export const chatWithAssistant = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!env.GEMINI_API_KEY) {
      res.status(503).json({
        success: false,
        message: 'GEMINI_API_KEY is missing in server .env file',
      });
      return;
    }

    const body = req.body ?? {};
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!message || message.length > 1000) {
      res.status(400).json({
        success: false,
        message: 'Message is required and must be under 1000 characters',
      });
      return;
    }

    const products = await Product.find({ isActive: true })
      .populate('category', 'name')
      .select('title price discountPrice unit stock isOrganic category')
      .limit(40)
      .lean();

    const catalogText = products
      .map((p) => {
        const effectivePrice =
          p.discountPrice > 0 && p.discountPrice < p.price ? p.discountPrice : p.price;
        const cat = p.category as unknown as { name?: string } | null;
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
          ((h as { role?: unknown }).role === 'user' || (h as { role?: unknown }).role === 'model') &&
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

    const reply = await callGemini(systemPrompt, contents, false);

    res.json({
      success: true,
      data: { reply },
    });
  } catch (error) {
    console.error('chatWithAssistant error:', error);
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : 'AI assistant failed to respond',
    });
  }
};

// POST /api/v1/ai/recipe-ingredients - রান্নার নাম দিলে উপকরণ + স্টোরের ম্যাচড প্রোডাক্ট লিস্ট
export const suggestRecipeIngredients = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!env.GEMINI_API_KEY) {
      res.status(503).json({
        success: false,
        message: 'GEMINI_API_KEY is missing in server .env file',
      });
      return;
    }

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

    const rawJson = await callGemini(
      systemPrompt,
      [{ role: 'user', parts: [{ text: userPrompt }] }],
      true
    );

    const cleaned = rawJson
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();

    const parsed = JSON.parse(cleaned) as RecipePayload;
    const ingredients = Array.isArray(parsed.ingredients) ? parsed.ingredients : [];

    const keywords = Array.from(
      new Set(
        ingredients
          .map((item) => (typeof item.searchKeyword === 'string' ? item.searchKeyword.trim() : ''))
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
        recipe: {
          dish: parsed.dish || dish,
          servings: parsed.servings || servings,
          summary: parsed.summary || '',
          ingredients,
          steps: Array.isArray(parsed.steps) ? parsed.steps : [],
        },
        matchedProducts,
      },
    });
  } catch (error) {
    console.error('suggestRecipeIngredients error:', error);
    res.status(500).json({
      success: false,
      message:
        error instanceof Error ? error.message : 'Failed to generate recipe suggestions',
    });
  }
};