export type Height = {
  cm?: number | undefined;
  feet?: number | undefined;
  inches?: number | undefined;
};

export type Weight = {
  kg?: number | undefined;
  lb?: number | undefined;
  // Can come with lb, as in "12 stone 4".
  stone?: number | undefined;
};

export function heightCmFrom({ cm, feet, inches }: Height): number | undefined {
  if (cm !== undefined) return cm;
  if (feet === undefined && inches === undefined) return undefined;
  return ((feet ?? 0) * INCHES_PER_FOOT + (inches ?? 0)) * CM_PER_INCH;
}

export function weightLbFrom({ kg, lb, stone }: Weight): number | undefined {
  if (kg !== undefined) return lbFrom(kg);
  if (lb === undefined && stone === undefined) return undefined;
  return (stone ?? 0) * LB_PER_STONE + (lb ?? 0);
}

export function lbFrom(kg: number): number {
  return kg * LB_PER_KG;
}

export function kgFrom(lb: number): number {
  return lb / LB_PER_KG;
}

export function feetAndInchesFrom(cm: number): { feet: number; inches: number } {
  const totalInches = Math.round(cm / CM_PER_INCH);
  return { feet: Math.floor(totalInches / INCHES_PER_FOOT), inches: totalInches % INCHES_PER_FOOT };
}

const CM_PER_INCH = 2.54;
const INCHES_PER_FOOT = 12;
const LB_PER_KG = 2.2046226218;
const LB_PER_STONE = 14;
