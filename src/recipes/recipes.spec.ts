import { describe, expect, it } from 'vitest';
import { CATALOG } from './recipes.catalog.js';
import { toRecipe } from './recipes.service.js';

describe('recipes', () => {
  it('maps a TheMealDB record', () => {
    const recipe = toRecipe(
      {
        idMeal: '1',
        strMeal: ' Dal fry ',
        strMealThumb: 'https://www.themealdb.com/images/a.jpg',
        strCategory: 'Vegetarian',
        strArea: 'Indian',
        strInstructions: 'STEP 1\r\nWash the lentils.\r\n\r\n2. Boil them.\r\nServe.',
        strIngredient1: 'Lentils',
        strMeasure1: '1 cup',
        strIngredient2: '',
        strMeasure2: '',
        strIngredient3: 'Salt',
        strMeasure3: null,
        strYoutube: 'https://www.youtube.com/watch?v=abc',
        strSource: 'http://insecure.example.com',
      },
      { cost: 'low', diet: 'vegetarian' },
    );
    expect(recipe.name).toBe('Dal fry');
    expect(recipe.ingredients).toEqual([
      { name: 'Lentils', measure: '1 cup' },
      { name: 'Salt', measure: '' },
    ]);
    expect(recipe.steps).toEqual(['Wash the lentils.', 'Boil them.', 'Serve.']);
    expect(recipe.videoUrl).toBe('https://www.youtube.com/watch?v=abc');
    expect(recipe.sourceUrl).toBeNull(); // only https links are passed on
    expect(recipe.credit).toBe('TheMealDB');
  });
  it('has a unique catalog', () => {
    expect(new Set(CATALOG.map((c) => c.id)).size).toBe(CATALOG.length);
  });
});
