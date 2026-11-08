import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CATALOG, type CostLevel, type Diet } from './recipes.catalog.js';

type MealDbMeal = Record<string, string | null>;

export type RecipeSummary = {
  id: string;
  name: string;
  imageUrl: string | null;
  category: string | null;
  area: string | null;
  cost: CostLevel;
  diet: Diet;
};
export type Recipe = RecipeSummary & {
  ingredients: { name: string; measure: string }[];
  steps: string[];
  videoUrl: string | null;
  sourceUrl: string | null;
  credit: string;
};

const API = 'https://www.themealdb.com/api/json/v1/1/lookup.php?i=';
const DAY_MS = 24 * 3600_000;

/** Only https links from the recipe data are passed on to the app. */
function httpsOrNull(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Turns one TheMealDB record into our shape. Exported for tests. */
export function toRecipe(
  meal: MealDbMeal,
  entry: { cost: CostLevel; diet: Diet },
): Recipe {
  const ingredients: Recipe['ingredients'] = [];
  for (let i = 1; i <= 20; i++) {
    const name = meal[`strIngredient${i}`]?.trim();
    if (name)
      ingredients.push({ name, measure: meal[`strMeasure${i}`]?.trim() ?? '' });
  }
  const steps = (meal.strInstructions ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(step\s*\d+[:.)]?|\d+[.)])\s*/i, '').trim())
    .filter((line) => line.length > 1);
  return {
    id: meal.idMeal ?? '',
    name: meal.strMeal?.trim() ?? '',
    imageUrl: httpsOrNull(meal.strMealThumb),
    category: meal.strCategory ?? null,
    area: meal.strArea ?? null,
    cost: entry.cost,
    diet: entry.diet,
    ingredients,
    steps,
    videoUrl: httpsOrNull(meal.strYoutube),
    sourceUrl: httpsOrNull(meal.strSource),
    credit: 'TheMealDB',
  };
}

/**
 * Healthy recipes from TheMealDB, limited to our catalog. Results are kept in memory for a
 * day, so the app never calls the outside service directly and a slow API does not slow us down.
 */
@Injectable()
export class RecipesService {
  private readonly logger = new Logger(RecipesService.name);
  private readonly cache = new Map<string, { at: number; recipe: Recipe }>();

  private async fetchOne(id: string): Promise<Recipe | null> {
    const entry = CATALOG.find((item) => item.id === id);
    if (!entry) return null;
    const hit = this.cache.get(id);
    if (hit && Date.now() - hit.at < DAY_MS) return hit.recipe;
    try {
      const response = await fetch(API + encodeURIComponent(id), {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as { meals: MealDbMeal[] | null };
      const meal = body.meals?.[0];
      if (!meal) return null;
      const recipe = toRecipe(meal, entry);
      this.cache.set(id, { at: Date.now(), recipe });
      return recipe;
    } catch (reason) {
      this.logger.warn(`Recipe ${id} not loaded: ${String(reason)}`);
      return hit?.recipe ?? null; // an old copy is better than nothing
    }
  }

  async list(): Promise<RecipeSummary[]> {
    const recipes = await Promise.all(CATALOG.map((item) => this.fetchOne(item.id)));
    const found = recipes.filter((r): r is Recipe => r !== null);
    if (!found.length)
      throw new ServiceUnavailableException('Recipes are not available right now');
    return found.map(
      ({ id, name, imageUrl, category, area, cost, diet }) => ({
        id,
        name,
        imageUrl,
        category,
        area,
        cost,
        diet,
      }),
    );
  }

  async get(id: string): Promise<Recipe> {
    const recipe = await this.fetchOne(id);
    if (!recipe) throw new NotFoundException();
    return recipe;
  }
}
