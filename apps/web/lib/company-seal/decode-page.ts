import jsQR from "jsqr"
import { decodeSealCodes } from "./decoder"

/** Conserve la résolution des petits sceaux sur les pages photographiées ou importées. */
export function decodePage({ data, width, height }: Pick<ImageData, "data" | "width" | "height">): string[] {
  const codes = decodeSealCodes(data, width, height)
  const qr = jsQR(data, width, height)
  if (qr && !codes.includes(qr.data)) codes.push(qr.data)
  if (codes.length || width < 800 || height <= width) return codes

  // Les lignes imprimées peuvent masquer le centre du sceau dans la vue réduite.
  const side = Math.min(720, Math.round(width * 0.30))
  const region = new Uint8ClampedArray(side * side * 4)
  for (const top of [0, height - side]) {
    const left = width - side
    for (let y = 0; y < side; y++) {
      const start = ((y + top) * width + left) * 4
      region.set(data.subarray(start, start + side * 4), y * side * 4)
    }
    for (const code of decodeSealCodes(region, side, side)) {
      if (!codes.includes(code)) codes.push(code)
    }
  }
  return codes
}
