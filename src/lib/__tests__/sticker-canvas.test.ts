import { fitRect } from "../sticker-canvas";

describe("fitRect", () => {
  it("fits a landscape image at full width, centered vertically", () => {
    expect(fitRect({ width: 2000, height: 1000 }, 512)).toEqual({
      x: 0,
      y: 128,
      width: 512,
      height: 256,
    });
  });

  it("fits a portrait image at full height, centered horizontally", () => {
    expect(fitRect({ width: 1000, height: 2000 }, 512)).toEqual({
      x: 128,
      y: 0,
      width: 256,
      height: 512,
    });
  });

  it("respects symmetric padding", () => {
    const rect = fitRect({ width: 1, height: 1 }, 100, 0.1);
    expect(rect).toEqual({ x: 10, y: 10, width: 80, height: 80 });
  });

  it("rejects invalid sizes", () => {
    expect(() => fitRect({ width: 0, height: 10 }, 512)).toThrow();
    expect(() => fitRect({ width: 10, height: 0 }, 512)).toThrow();
    expect(() => fitRect({ width: NaN, height: 10 }, 512)).toThrow();
    expect(() => fitRect({ width: Infinity, height: 10 }, 512)).toThrow();
    expect(() => fitRect({ width: 10, height: 10 }, 0)).toThrow();
    expect(() => fitRect({ width: 10, height: 10 }, -5)).toThrow();
  });

  it("rejects out-of-range padding", () => {
    expect(() => fitRect({ width: 1, height: 1 }, 100, 0.5)).toThrow();
    expect(() => fitRect({ width: 1, height: 1 }, 100, -0.1)).toThrow();
  });
});
