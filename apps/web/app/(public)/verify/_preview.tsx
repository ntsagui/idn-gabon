"use client"

import { useState, useRef, useEffect } from "react"
import { readSignedPage } from "./_action"
import { Button } from "@repo/ui/components/button"
import { companyLetter as text } from "../_content/fr"

export function VerifiedPreview({ file, token, hash, close }: { file: File | null; token?: string; hash: string; close: () => void }) {
  const view = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(false)
  const [attempt, retry] = useState(0)
  const [number, select] = useState(1)
  const [count, setCount] = useState(0)
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")

  useEffect(() => {
    const host = view.current
    if (!host) return
    host.parentElement?.scrollIntoView?.({ block: "start" })
    let disposed = false
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined
    async function render() {
      if (!file) {
        const rendered = token && await readSignedPage(token, hash, number)
        if (!rendered) throw Error()
        if (disposed) return
        const image = new Image()
        image.src = rendered.image
        await image.decode()
        if (disposed) return
        const canvas = document.createElement("canvas")
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const ctx = canvas.getContext("2d")
        if (!ctx) throw Error()
        ctx.drawImage(image, 0, 0)
        canvas.className = "block w-full pointer-events-none"
        host?.replaceChildren(canvas)
        setCount(rendered.pages)
        setStatus("ready")
        return
      }
      const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs")
      pdf.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString()
      const data = await file.arrayBuffer()
      if (disposed) return
      task = pdf.getDocument({ data, maxImageSize: 24_000_000, useWasm: false })
      const doc = await task.promise
      const page = await doc.getPage(number)
      if (disposed) return
      const size = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: 1250 / Math.max(size.width, size.height) })
      const canvas = document.createElement("canvas")
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const ctx = canvas.getContext("2d")
      if (!ctx) throw Error()
      await page.render({ canvas, viewport }).promise
      if (disposed) return
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate(-Math.PI / 6)
      ctx.textAlign = "center"
      ctx.fillStyle = "rgba(42,73,67,0.14)"
      ctx.font = "bold 30px sans-serif"
      for (let y = -600; y <= 600; y += 200) ctx.fillText(text.watermark, 0, y)
      canvas.className = "block w-full pointer-events-none"
      host?.replaceChildren(canvas)
      setCount(doc.numPages)
      setStatus("ready")
    }
    void render().catch(() => { if (!disposed) setStatus("error") })
      .finally(() => { if (!disposed) void task?.destroy() })
    return () => {
      disposed = true
      host.replaceChildren()
      void task?.destroy()
    }
  }, [file, number, token, hash, attempt])

  function go(next: number) {
    setStatus("loading")
    select(next)
  }
  return (
    <section className="space-y-3 select-none print:hidden" aria-label={text.preview}
      onContextMenu={event => event.preventDefault()} onDragStart={event => event.preventDefault()}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{text.preview}</h3>
        <Button type="button" variant="outline" onClick={close}>{text.close}</Button>
      </div>
      {status !== "ready" && <p>{status === "loading" ? text.loadingPage : text.previewError}</p>}
      {status === "error" && <Button onClick={() => { setStatus("loading"); retry(n => n + 1) }}>Réessayer</Button>}
      {status === "ready" && <Button variant="outline" type="button" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
        {zoom ? "Réduire" : "Agrandir"}
      </Button>}
      <div ref={view} className={zoom ? "overflow-auto rounded-lg border [&>canvas]:min-w-[850px]" : "overflow-hidden rounded-lg border"} role="img" aria-label={text.page(number, count)} />
      {count > 0 && <div className="flex flex-wrap items-center justify-between gap-1">
        <Button type="button" variant="outline" disabled={number <= 1 || status === "loading"} onClick={() => go(number - 1)}>{text.previous}</Button>
        <span>{text.page(number, count)}</span>
        <Button type="button" variant="outline" disabled={number >= count || status === "loading"} onClick={() => go(number + 1)}>{text.next}</Button>
      </div>}
    </section>
  )
}
