export type CostLevel = 'low' | 'medium' | 'high';
export type Diet = 'vegetarian' | 'seafood';

/**
 * Healthy recipes picked by the team from TheMealDB (themealdb.com): mostly vegetables,
 * pulses, eggs, tofu and fish, cooked with little fat. The cost level is our own rough
 * estimate from the main ingredients (pulses and eggs low, fish high), shown as a guide only.
 */
export const CATALOG: { id: string; cost: CostLevel; diet: Diet }[] = [
  { id: '52785', cost: 'low', diet: 'vegetarian' }, // Dal fry
  { id: '52869', cost: 'low', diet: 'vegetarian' }, // Tahini lentils
  { id: '53372', cost: 'low', diet: 'vegetarian' }, // Chinese tomato egg stir fry
  { id: '52784', cost: 'low', diet: 'vegetarian' }, // Smoky lentil chili with squash
  { id: '52867', cost: 'low', diet: 'vegetarian' }, // Vegetarian chilli
  { id: '53113', cost: 'low', diet: 'vegetarian' }, // Sukuma wiki
  { id: '53506', cost: 'low', diet: 'vegetarian' }, // Rice and beans
  { id: '53486', cost: 'low', diet: 'vegetarian' }, // Easy white bean soup
  { id: '52963', cost: 'low', diet: 'vegetarian' }, // Shakshuka
  { id: '53077', cost: 'low', diet: 'vegetarian' }, // Cabbage soup
  { id: '52811', cost: 'low', diet: 'vegetarian' }, // Ribollita
  { id: '53025', cost: 'low', diet: 'vegetarian' }, // Ful medames
  { id: '53369', cost: 'low', diet: 'vegetarian' }, // Silken tofu with sesame soy sauce
  { id: '52955', cost: 'low', diet: 'vegetarian' }, // Egg drop soup
  { id: '52908', cost: 'medium', diet: 'vegetarian' }, // Ratatouille
  { id: '53240', cost: 'medium', diet: 'vegetarian' }, // Tofu, greens & cashew stir-fry
  { id: '53067', cost: 'medium', diet: 'vegetarian' }, // Stuffed peppers with quinoa and black beans
  { id: '53210', cost: 'medium', diet: 'vegetarian' }, // Thai pumpkin soup
  { id: '53213', cost: 'medium', diet: 'seafood' }, // Thai-style fish broth with greens
  { id: '53202', cost: 'medium', diet: 'seafood' }, // Thai-style steamed fish
  { id: '53375', cost: 'medium', diet: 'seafood' }, // Shrimp with snow peas
  { id: '53041', cost: 'medium', diet: 'seafood' }, // Grilled Portuguese sardines
  { id: '52959', cost: 'high', diet: 'seafood' }, // Baked salmon with fennel & tomatoes
  { id: '52960', cost: 'high', diet: 'seafood' }, // Salmon avocado salad
  { id: '52852', cost: 'high', diet: 'seafood' }, // Tuna nicoise
  { id: '53247', cost: 'high', diet: 'seafood' }, // Sea bass with ginger, chilli & spring onions
];
