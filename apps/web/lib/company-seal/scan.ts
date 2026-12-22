import { uniqueDocumentPath } from "./document-path"

/** Seule la référence décodée quitte l'appareil. Une image ambiguë est refusée. */
export async function scanDocument(file: File): Promise<string | null> {
  if (file.type === "application/pdf") return scanPdf(file)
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
    return uniqueDocumentPath(codes)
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

// Les documents émis portent le sceau en en-tête ou sur la page de signature.
async function scanPdf(file: File): Promise<string | null> {
  if (file.size > 50_000_000) return null
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs")
  pdf.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString()
  const task = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    maxImageSize: 24_000_000,
    useWasm: false,
  })
  try {
    const doc = await task.promise
    for (const index of new Set([1, doc.numPages])) {
      const page = await doc.getPage(index)
      const natural = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: 2200 / Math.max(natural.width, natural.height) })
      const canvas = document.createElement("canvas")
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const context = canvas.getContext("2d")
      if (!context) return null
      await page.render({ canvas, viewport }).promise
      const codes = await decodeImage(context.getImageData(0, 0, canvas.width, canvas.height))
      canvas.width = canvas.height = 0
      page.cleanup()
      if (codes.length) return uniqueDocumentPath(codes)
    }
    return null
  } finally {
    await task.destroy()
  }
}
