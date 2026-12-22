"use client"

import { useState, useRef, useEffect } from "react"
import { ChevronLeft, ChevronRight, ScanLine, BadgeCheck } from "lucide-react"
import { readSignedPage } from "./_action"
import { companyLetter as text } from "../_content/fr"
import type { LetterResult } from "../../../lib/company-seal/registry"
import { attachZoom } from "../../../lib/company-seal/page-zoom"

type Props = {
  token: string
  result: Extract<LetterResult, { kind: "registered" }>
  scan: () => void
}

export function VerifiedPreview({ token, result, scan }: Props) {
  const view = useRef<HTMLDivElement>(null)
  const [attempt, retry] = useState(0)
  const [number, select] = useState(1)
  const [count, setCount] = useState(result.pageCount ?? 0)
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")

  useEffect(() => {
    const host = view.current
    if (!host) return
    let disposed = false
    let detach: (() => void) | undefined
    async function render(target: HTMLDivElement) {
      const rendered = await readSignedPage(token, result.pdfSha256, number)
      if (disposed) return
      if (!rendered || (result.pageCount && result.pageCount !== rendered.pages)) throw Error()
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
      canvas.className = "block max-w-none shrink-0 pointer-events-none"
      target.replaceChildren(canvas)
      detach = attachZoom(target, canvas)
      setCount(rendered.pages)
      setStatus("ready")
    }
    void render(host).catch(() => { if (!disposed) setStatus("error") })
    return () => {
      disposed = true
      detach?.()
      host.replaceChildren()
    }
  }, [number, token, result.pdfSha256, result.pageCount, attempt])

  function go(next: number) {
    setStatus("loading")
    select(next)
  }
  const date = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short", timeStyle: "short", timeZone: "Africa/Libreville",
  }).format(result.issuedAt)
  const control = "inline-flex h-11 min-w-11 items-center justify-center rounded-full bg-white/10 disabled:opacity-30 active:bg-white/20"
  return (
    <section className="grid h-full grid-rows-[auto_minmax(0,1fr)_auto] select-none bg-[#101411] text-white print:hidden"
      aria-label={text.preview} onContextMenu={e => e.preventDefault()} onDragStart={e => e.preventDefault()}>
      <header className="flex items-center gap-2 px-3 py-1">
        <BadgeCheck aria-hidden className="size-6 shrink-0 text-emerald-400" />
        <div className="flex-1 leading-tight">
          <h1 className="text-sm font-semibold">NTSAGUI Digital</h1>
          <p className="text-xs text-white/75">{result.stamped ? "Signé et tamponné" : "Signé"} · {date}</p>
        </div>
        <button type="button" className={control} aria-label="Scanner à nouveau" title="Scanner à nouveau" onClick={scan}><ScanLine size={21}/></button>
      </header>
      <div className="relative min-h-0 overflow-hidden bg-black">
        <div ref={view} className="absolute inset-0 flex touch-none items-center justify-center overflow-hidden overscroll-none"
          style={{ WebkitTouchCallout: "none" }} role="img" aria-label={"Page " + number + (count ? " sur " + count : "")} />
        {status !== "ready" && <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm">
          {status === "loading" ? text.loadingPage : text.previewError}
          {status === "error" && <button className={control + " px-4"} onClick={() => { setStatus("loading"); retry(n => n + 1) }}>Réessayer</button>}
        </div>}
      </div>
      <nav className="flex items-center justify-center gap-4 py-1" aria-label="Pages">
        <button className={control} aria-label={text.previous} disabled={number <= 1 || status === "loading"} onClick={() => go(number - 1)}><ChevronLeft /></button>
        <span aria-live="polite" className="min-w-16 text-center text-sm font-medium tabular-nums">{count ? text.page(number,count) : "…"}</span>
        <button className={control} aria-label={text.next} disabled={number >= count || status === "loading"} onClick={() => go(number + 1)}><ChevronRight /></button>
      </nav>
    </section>
  )
}
