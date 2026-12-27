import type { Nutrition } from "../model/nutrition.js";

export type UsdaFood = {
  fdcId: number;
  description: string;
  per100g: Nutrition;
};

// From USDA FoodData Central's SR Legacy dataset. Check a food at https://fdc.nal.usda.gov/food-details/<fdcId>/nutrients.
export const USDA_FOODS = {
  boiledEgg: {
    fdcId: 173424,
    description: "Egg, whole, cooked, hard-boiled",
    per100g: { calories: 155, proteinG: 12.6, carbsG: 1.12, fatG: 10.6, alcoholG: 0 },
  },
  wholeWheatBread: {
    fdcId: 172688,
    description: "Bread, whole-wheat, commercially prepared",
    per100g: { calories: 252, proteinG: 12.4, carbsG: 42.7, fatG: 3.5, alcoholG: 0 },
  },
  wholeWheatToast: {
    fdcId: 172689,
    description: "Bread, whole-wheat, commercially prepared, toasted",
    per100g: { calories: 306, proteinG: 16.3, carbsG: 51.2, fatG: 4.07, alcoholG: 0 },
  },
  whiteToast: {
    fdcId: 174925,
    description: "Bread, white, commercially prepared, toasted",
    per100g: { calories: 290, proteinG: 9, carbsG: 54.5, fatG: 4, alcoholG: 0 },
  },
  chickenBreast: {
    fdcId: 171477,
    description: "Chicken, broilers or fryers, breast, meat only, cooked, roasted",
    per100g: { calories: 165, proteinG: 31, carbsG: 0, fatG: 3.57, alcoholG: 0 },
  },
  whiteRice: {
    fdcId: 168878,
    description: "Rice, white, long-grain, regular, enriched, cooked",
    per100g: { calories: 130, proteinG: 2.69, carbsG: 28.2, fatG: 0.28, alcoholG: 0 },
  },
  dryOats: {
    fdcId: 173904,
    description: "Cereals, oats, regular and quick, not fortified, dry",
    per100g: { calories: 379, proteinG: 13.2, carbsG: 67.7, fatG: 6.52, alcoholG: 0 },
  },
  wholeMilk: {
    fdcId: 171265,
    description: "Milk, whole, 3.25% milkfat, with added vitamin D",
    per100g: { calories: 61, proteinG: 3.15, carbsG: 4.8, fatG: 3.25, alcoholG: 0 },
  },
  banana: {
    fdcId: 173944,
    description: "Bananas, raw",
    per100g: { calories: 89, proteinG: 1.09, carbsG: 22.8, fatG: 0.33, alcoholG: 0 },
  },
  peanutButter: {
    fdcId: 174266,
    description: "Peanut butter, smooth style, with salt",
    per100g: { calories: 598, proteinG: 22.2, carbsG: 22.3, fatG: 51.4, alcoholG: 0 },
  },
  nonfatGreekYogurt: {
    fdcId: 170894,
    description: "Yogurt, Greek, plain, nonfat",
    per100g: { calories: 59, proteinG: 10.2, carbsG: 3.6, fatG: 0.39, alcoholG: 0 },
  },
  blueberries: {
    fdcId: 171711,
    description: "Blueberries, raw",
    per100g: { calories: 57, proteinG: 0.74, carbsG: 14.5, fatG: 0.33, alcoholG: 0 },
  },
  almonds: {
    fdcId: 170567,
    description: "Nuts, almonds",
    per100g: { calories: 579, proteinG: 21.2, carbsG: 21.6, fatG: 49.9, alcoholG: 0 },
  },
  salmon: {
    fdcId: 175168,
    description: "Fish, salmon, Atlantic, farmed, cooked, dry heat",
    per100g: { calories: 206, proteinG: 22.1, carbsG: 0, fatG: 12.4, alcoholG: 0 },
  },
  bakedSweetPotato: {
    fdcId: 168483,
    description: "Sweet potato, cooked, baked in skin, flesh, without salt",
    per100g: { calories: 90, proteinG: 2.01, carbsG: 20.7, fatG: 0.15, alcoholG: 0 },
  },
  bakedPotato: {
    fdcId: 170093,
    description: "Potatoes, baked, flesh and skin, without salt",
    per100g: { calories: 93, proteinG: 2.5, carbsG: 21.2, fatG: 0.13, alcoholG: 0 },
  },
  butter: {
    fdcId: 173410,
    description: "Butter, salted",
    per100g: { calories: 717, proteinG: 0.85, carbsG: 0.06, fatG: 81.1, alcoholG: 0 },
  },
  redWine: {
    fdcId: 173190,
    description: "Alcoholic beverage, wine, table, red",
    per100g: { calories: 85, proteinG: 0.07, carbsG: 2.61, fatG: 0, alcoholG: 10.6 },
  },
  bagel: {
    fdcId: 174899,
    description: "Bagels, plain, enriched, with calcium propionate (includes onion, poppy, sesame)",
    per100g: { calories: 264, proteinG: 10.6, carbsG: 52.4, fatG: 1.32, alcoholG: 0 },
  },
  creamCheese: {
    fdcId: 173418,
    description: "Cheese, cream",
    per100g: { calories: 350, proteinG: 6.15, carbsG: 5.52, fatG: 34.4, alcoholG: 0 },
  },
  apple: {
    fdcId: 171688,
    description: "Apples, raw, with skin",
    per100g: { calories: 52, proteinG: 0.26, carbsG: 13.8, fatG: 0.17, alcoholG: 0 },
  },
  cottageCheese: {
    fdcId: 172182,
    description: "Cheese, cottage, lowfat, 2% milkfat",
    per100g: { calories: 81, proteinG: 10.4, carbsG: 4.76, fatG: 2.27, alcoholG: 0 },
  },
  avocado: {
    fdcId: 171705,
    description: "Avocados, raw, all commercial varieties",
    per100g: { calories: 160, proteinG: 2, carbsG: 8.53, fatG: 14.7, alcoholG: 0 },
  },
  dryPasta: {
    fdcId: 169736,
    description: "Pasta, dry, enriched",
    per100g: { calories: 371, proteinG: 13, carbsG: 74.7, fatG: 1.51, alcoholG: 0 },
  },
  oliveOil: {
    fdcId: 171413,
    description: "Oil, olive, salad or cooking",
    per100g: { calories: 884, proteinG: 0, carbsG: 0, fatG: 100, alcoholG: 0 },
  },
  cannedTuna: {
    fdcId: 173709,
    description: "Fish, tuna, light, canned in water, drained solids",
    per100g: { calories: 86, proteinG: 19.4, carbsG: 0, fatG: 0.96, alcoholG: 0 },
  },
  cannedTunaWithoutSalt: {
    fdcId: 171986,
    description: "Fish, tuna, light, canned in water, without salt, drained solids",
    per100g: { calories: 116, proteinG: 25.5, carbsG: 0, fatG: 0.82, alcoholG: 0 },
  },
  cannedWhiteTuna: {
    fdcId: 175158,
    description: "Fish, tuna, white, canned in water, drained solids",
    per100g: { calories: 128, proteinG: 23.6, carbsG: 0, fatG: 2.97, alcoholG: 0 },
  },
  mayonnaise: {
    fdcId: 171009,
    description: "Salad dressing, mayonnaise, regular",
    per100g: { calories: 680, proteinG: 0.96, carbsG: 0.57, fatG: 74.8, alcoholG: 0 },
  },
  pepperoniPizza: {
    fdcId: 173295,
    description: "Fast Food, Pizza Chain, 14\" pizza, pepperoni topping, regular crust",
    per100g: { calories: 282, proteinG: 11.7, carbsG: 32, fatG: 11.9, alcoholG: 0 },
  },
  bigMac: {
    fdcId: 170720,
    description: "McDONALD'S, BIG MAC",
    per100g: { calories: 257, proteinG: 11.8, carbsG: 20.1, fatG: 15, alcoholG: 0 },
  },
  cola: {
    fdcId: 174852,
    description: "Beverages, carbonated, cola, regular",
    per100g: { calories: 42, proteinG: 0, carbsG: 10.4, fatG: 0.25, alcoholG: 0 },
  },
  sirloinSteak: {
    fdcId: 174054,
    description: "Beef, top sirloin, steak, separable lean only, trimmed to 1/8\" fat, all grades, cooked, broiled",
    per100g: { calories: 178, proteinG: 29.4, carbsG: 0, fatG: 5.84, alcoholG: 0 },
  },
  broccoli: {
    fdcId: 169967,
    description: "Broccoli, cooked, boiled, drained, without salt",
    per100g: { calories: 35, proteinG: 2.38, carbsG: 7.18, fatG: 0.41, alcoholG: 0 },
  },
  burgerPatty: {
    fdcId: 171797,
    description: "Beef, ground, 80% lean meat / 20% fat, patty, cooked, broiled",
    per100g: { calories: 270, proteinG: 25.8, carbsG: 0, fatG: 17.8, alcoholG: 0 },
  },
  cheddar: {
    fdcId: 173414,
    description: "Cheese, cheddar",
    per100g: { calories: 403, proteinG: 22.9, carbsG: 3.37, fatG: 33.3, alcoholG: 0 },
  },
  beer: {
    fdcId: 168746,
    description: "Alcoholic beverage, beer, regular, all",
    per100g: { calories: 43, proteinG: 0.46, carbsG: 3.55, fatG: 0, alcoholG: 3.9 },
  },
  coffee: {
    fdcId: 171890,
    description: "Beverages, coffee, brewed, prepared with tap water",
    per100g: { calories: 1, proteinG: 0.12, carbsG: 0, fatG: 0.02, alcoholG: 0 },
  },
} satisfies Record<string, UsdaFood>;
