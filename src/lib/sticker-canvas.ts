/**
 * Geometry helpers for fitting an image inside a square sticker canvas.
 * Pure functions so they can be unit-tested and reused by native/Swift code paths.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Compute the largest centered rect with the image's aspect ratio that fits
 * into `canvas`, inset by a fraction of the canvas on every side.
 */
export function fitRect(
  imageSize: Size,
  canvasSize: number,
  paddingFraction = 0
): Rect {
  if (!Number.isFinite(imageSize.width) || !Number.isFinite(imageSize.height)) {
    throw new Error("image size must be finite");
  }
  if (imageSize.width <= 0 || imageSize.height <= 0) {
    throw new Error("image size must be positive");
  }
  if (!Number.isFinite(canvasSize) || canvasSize <= 0) {
    throw new Error("canvas size must be positive");
  }
  if (paddingFraction < 0 || paddingFraction >= 0.5) {
    throw new Error("paddingFraction must be in [0, 0.5)");
  }

  const inset = canvasSize * paddingFraction;
  const available = canvasSize - inset * 2;
  const aspect = imageSize.width / imageSize.height;

  let width = available;
  let height = available / aspect;
  if (height > available) {
    height = available;
    width = available * aspect;
  }

  return {
    x: (canvasSize - width) / 2,
    y: (canvasSize - height) / 2,
    width,
    height,
  };
}
