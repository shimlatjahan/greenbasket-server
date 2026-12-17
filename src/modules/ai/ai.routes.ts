import { Router } from 'express';
import {
  getAiStatus,
  chatWithAssistant,
  suggestRecipeIngredients,
} from './ai.controller.ts';

const router = Router();

router.get('/status', getAiStatus);
router.post('/chat', chatWithAssistant);
router.post('/recipe-ingredients', suggestRecipeIngredients);

export default router;