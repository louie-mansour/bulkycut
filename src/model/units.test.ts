import { describe, expect, it } from "vitest";
import { feetAndInchesFrom, heightCmFrom, kgFrom, weightLbFrom } from "./units.js";

describe("heightCmFrom", () => {
  it("keeps centimetres as they are", () => {
    expect(heightCmFrom({ cm: 180 })).toBe(180);
  });

  it("converts feet and inches", () => {
    expect(heightCmFrom({ feet: 5, inches: 11 })).toBeCloseTo(180.34);
  });

  it("converts feet or inches alone", () => {
    expect(heightCmFrom({ feet: 6 })).toBeCloseTo(182.88);
    expect(heightCmFrom({ inches: 71 })).toBeCloseTo(180.34);
  });

  it("is undefined when no height is given", () => {
    expect(heightCmFrom({})).toBeUndefined();
  });
});

describe("weightLbFrom", () => {
  it("keeps pounds as they are", () => {
    expect(weightLbFrom({ lb: 182.4 })).toBe(182.4);
  });

  it("converts kilograms", () => {
    expect(weightLbFrom({ kg: 80 })).toBeCloseTo(176.37);
  });

  it("converts stone, with or without pounds", () => {
    expect(weightLbFrom({ stone: 13 })).toBe(182);
    expect(weightLbFrom({ stone: 12, lb: 4 })).toBe(172);
  });

  it("is undefined when no weight is given", () => {
    expect(weightLbFrom({})).toBeUndefined();
  });
});

describe("kgFrom", () => {
  it("converts pounds", () => {
    expect(kgFrom(182)).toBeCloseTo(82.55);
  });
});

describe("feetAndInchesFrom", () => {
  it("rounds to the nearest inch", () => {
    expect(feetAndInchesFrom(180)).toEqual({ feet: 5, inches: 11 });
  });

  it("carries 12 inches over to a foot", () => {
    expect(feetAndInchesFrom(182.5)).toEqual({ feet: 6, inches: 0 });
  });
});
