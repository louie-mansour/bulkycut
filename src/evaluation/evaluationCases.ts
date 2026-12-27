import { USDA_FOODS, type UsdaFood } from "./usdaFoods.js";

export type EvaluationCase = {
  message: string;
  expected: ExpectedItem[];
};

export type ExpectedItem = {
  food: UsdaFood;
  // Other USDA foods the message fits equally well; the closest to the agent's answer is used. Only for a message that
  // really is ambiguous, never to excuse a wrong answer.
  alternatives?: UsdaFood[];
  // Defaults to today.
  day?: "yesterday";
  grams: number;
  // Matches the food_name the agent gives this item.
  name: RegExp;
};

// Grams are what the message states, or else USDA's weight for the portion (e.g. 1 large egg = 50 g).
export const EVALUATION_CASES: EvaluationCase[] = [
  {
    message: "two large boiled eggs and a slice of whole wheat toast",
    expected: [
      { food: USDA_FOODS.boiledEgg, grams: 2 * 50, name: /egg/i },
      { food: USDA_FOODS.wholeWheatToast, grams: 25, name: /toast|bread/i },
    ],
  },
  {
    message: "200g chicken breast and 150g white rice",
    expected: [
      { food: USDA_FOODS.chickenBreast, grams: 200, name: /chicken/i },
      { food: USDA_FOODS.whiteRice, grams: 150, name: /rice/i },
    ],
  },
  {
    message: "Porridge made with 60g dry oats and a cup of whole milk",
    expected: [
      { food: USDA_FOODS.dryOats, grams: 60, name: /oat|porridge/i },
      { food: USDA_FOODS.wholeMilk, grams: 244, name: /milk/i },
    ],
  },
  {
    message: "had a medium banana",
    expected: [{ food: USDA_FOODS.banana, grams: 118, name: /banana/i }],
  },
  {
    message: "2 slices of whole wheat bread with 2 tablespoons of peanut butter",
    expected: [
      { food: USDA_FOODS.wholeWheatBread, grams: 2 * 32, name: /bread|toast/i },
      { food: USDA_FOODS.peanutButter, grams: 32, name: /peanut butter/i },
    ],
  },
  {
    message: "200g nonfat greek yogurt with 100g blueberries",
    expected: [
      { food: USDA_FOODS.nonfatGreekYogurt, grams: 200, name: /yogh?urt/i },
      { food: USDA_FOODS.blueberries, grams: 100, name: /blueberr/i },
    ],
  },
  {
    message: "a handful of almonds",
    expected: [{ food: USDA_FOODS.almonds, grams: 28.35, name: /almond/i }],
  },
  {
    message: "For dinner I had 180g of baked salmon and 200g of baked sweet potato",
    expected: [
      { food: USDA_FOODS.salmon, grams: 180, name: /salmon/i },
      { food: USDA_FOODS.bakedSweetPotato, grams: 200, name: /sweet potato/i },
    ],
  },
  {
    message: "a large baked potato with a tablespoon of butter",
    expected: [
      { food: USDA_FOODS.bakedPotato, grams: 299, name: /potato/i },
      { food: USDA_FOODS.butter, grams: 14.2, name: /butter/i },
    ],
  },
  {
    message: "two 5 oz glasses of red wine",
    expected: [{ food: USDA_FOODS.redWine, grams: 2 * 147, name: /wine/i }],
  },
  {
    message:
      "breakfast was a medium plain bagel with 2 tablespoons of cream cheese, and for a snack I had a medium apple",
    expected: [
      { food: USDA_FOODS.bagel, grams: 105, name: /bagel/i },
      { food: USDA_FOODS.creamCheese, grams: 2 * 14.5, name: /cream cheese/i },
      { food: USDA_FOODS.apple, grams: 182, name: /apple/i },
    ],
  },
  {
    message: "a cup of 2% cottage cheese",
    expected: [{ food: USDA_FOODS.cottageCheese, grams: 226, name: /cottage cheese/i }],
  },
  {
    message: "half an avocado on a slice of white toast",
    expected: [
      { food: USDA_FOODS.avocado, grams: 201 / 2, name: /avocado/i },
      { food: USDA_FOODS.whiteToast, grams: 22, name: /toast|bread/i },
    ],
  },
  {
    message: "100g of dry spaghetti with a tablespoon of olive oil",
    expected: [
      { food: USDA_FOODS.dryPasta, grams: 100, name: /spaghetti|pasta/i },
      { food: USDA_FOODS.oliveOil, grams: 13.5, name: /oil/i },
    ],
  },
  {
    message: "150g canned tuna in water, drained, mixed with a tablespoon of mayo",
    expected: [
      {
        food: USDA_FOODS.cannedTuna,
        // The message doesn't say light or white, or salted or not.
        alternatives: [USDA_FOODS.cannedTunaWithoutSalt, USDA_FOODS.cannedWhiteTuna],
        grams: 150,
        name: /tuna/i,
      },
      { food: USDA_FOODS.mayonnaise, grams: 13.8, name: /mayo/i },
    ],
  },
  {
    message: "2 slices of a 14 inch pepperoni pizza",
    expected: [{ food: USDA_FOODS.pepperoniPizza, grams: 2 * 111, name: /pizza/i }],
  },
  {
    message: "Big Mac and a can of coke for lunch",
    expected: [
      { food: USDA_FOODS.bigMac, grams: 219, name: /big mac/i },
      { food: USDA_FOODS.cola, grams: 370, name: /coke|cola/i },
    ],
  },
  {
    message: "150g lean sirloin steak and a cup of boiled broccoli",
    expected: [
      { food: USDA_FOODS.sirloinSteak, grams: 150, name: /steak|sirloin/i },
      { food: USDA_FOODS.broccoli, grams: 2 * 78, name: /broccoli/i },
    ],
  },
  {
    message: "last night I had a 150g 80/20 beef burger patty with a 1 oz slice of cheddar, no bun",
    expected: [
      { food: USDA_FOODS.burgerPatty, day: "yesterday", grams: 150, name: /beef|burger|patty/i },
      { food: USDA_FOODS.cheddar, day: "yesterday", grams: 28, name: /cheddar/i },
    ],
  },
  {
    message: "drank 2 cans of regular beer",
    expected: [{ food: USDA_FOODS.beer, grams: 2 * 356, name: /beer|lager/i }],
  },
  {
    message: "a coffee yesterday and today",
    expected: [
      { food: USDA_FOODS.coffee, day: "yesterday", grams: 237, name: /coffee/i },
      { food: USDA_FOODS.coffee, grams: 237, name: /coffee/i },
    ],
  },
];
