import { isCompanyVerificationToken } from "./token"

export function companyToken(input: unknown): string | null {
  if (
    typeof input !== "string" ||
    !/^[\da-f]{8}-[\da-f]{4}-8[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(input)
  ) return null
  return isCompanyVerificationToken(input) ? input.toLowerCase() : null
}

export function readCompanyPayload(payload: string): string | null {
  const prefix = "CONSULAT:DOC:1:"
  return payload.startsWith(prefix) ? companyToken(payload.slice(prefix.length)) : null
}

/** Seule la référence décodée quitte l'appareil. Une image ambiguë est refusée. */
export async function scanCompanySeal(file: File): Promise<string | null> {
  if (file.size > 20 * 1024 * 1024 || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) return null
  const bitmap = await createImageBitmap(file)
  try {
    const ratio = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * ratio)
    canvas.height = Math.round(bitmap.height * ratio)
    const context = canvas.getContext("2d")
    if (!context || canvas.width < 32 || canvas.height < 32) return null
    context.fillStyle = "white"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const image = context.getImageData(0, 0, canvas.width, canvas.height)
    const codes = await decodeImage(image)
    return codes.length === 1 ? readCompanyPayload(codes[0]!) : null
  } finally {
    bitmap.close()
  }
}

async function decodeImage(image: ImageData): Promise<string[]> {
  const worker = new Worker(new URL("./decoder.worker.ts", import.meta.url), { type: "module" })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await new Promise<string[]>((resolve) => {
      timer = setTimeout(() => resolve([]), 30_000)
      worker.onmessage = (event: MessageEvent<string[]>) => resolve(event.data)
      worker.onerror = () => resolve([])
      worker.postMessage(image, [image.data.buffer])
    })
  } finally {
    clearTimeout(timer)
    worker.terminate()
  }
}
