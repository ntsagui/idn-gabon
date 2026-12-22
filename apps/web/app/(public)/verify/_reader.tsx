"use client"

import { Camera, FileCheck2, ImagePlus } from "lucide-react"
import { useCallback, useRef, useState } from "react"

import { Button } from "@repo/ui/components/button"

import { documentPath } from "../../../lib/company-seal/document-path"
import { scanDocument } from "../../../lib/company-seal/scan"
import { useDocumentCamera } from "../../(citizen)/scanner/_components/use-document-camera"
import type { LetterResult } from "../../../lib/company-seal/registry"
import { formatActDate } from "../../../lib/official-act-verification"
import { companyLetter as content } from "../_content/fr"
import { VerifiedPreview } from "./_preview"
import { matchesSignedPdf } from "../../../lib/company-seal/compare"
import { verifySeal } from "./_action"

function mobileBridge() {
  return (window as Window & { ReactNativeWebView?: { postMessage: (value: string) => void } }).ReactNativeWebView
}

function LocalFile({
  mode, disabled, onSelect,
}: {
  mode: "photo" | "file" | "pdf"
  disabled: boolean
  onSelect: (file: File) => void
}) {
  const Icon = mode === "photo" ? Camera : mode === "pdf" ? FileCheck2 : ImagePlus
  return (
    <Button asChild variant={mode === "file" ? "outline" : "default"}>
      <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring">
        <Icon aria-hidden="true" />
        {content[mode]}
        <input
          type="file"
          className="sr-only"
          accept={mode === "pdf" ? "application/pdf" : mode === "file" ? "image/*,application/pdf" : "image/*"}
          capture={mode === "photo" ? "environment" : undefined}
          disabled={disabled}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ""
            if (file) onSelect(file)
          }}
        />
      </label>
    </Button>
  )
}

export function CompanyReader({ initial, reference, embedded = false, autoStart = false }: { initial: LetterResult | null; reference?: string; embedded?: boolean; autoStart?: boolean }) {
  const [result, setResult] = useState(initial)
  const [comparison, setComparison] = useState<string>("")
  const [token, setToken] = useState(reference)
  const [preview, setPreview] = useState<File | "registry" | null>(initial?.kind === "registered" && reference ? "registry" : null)
  const [busy, setBusy] = useState(false)

  const video = useRef<HTMLVideoElement>(null)
  const [live, setLive] = useState(autoStart)
  const locked = useRef(false)

  const compare = useCallback(async (file: File, expected: string) => {
    setBusy(true)
    setComparison("")
    setPreview(null)
    try {
      const outcome = await matchesSignedPdf(file, expected)
      setComparison(outcome === "invalid" ? content.invalidPdf : content[outcome])
      if (outcome === "same") setPreview(file)
    } catch {
      setComparison(content.invalidPdf)
    } finally {
      setBusy(false)
    }
  }, [])

  const openDocument = useCallback(async (path: string | null, file?: File) => {
    setPreview(null)
    setLive(false)
    setComparison("")
    if (!path) {
      setResult({ kind: "unreadable" })
      return
    }
    if (!path.startsWith("/verify/")) {
      if (embedded) {
        const bridge = mobileBridge()
        if (bridge) {
          bridge.postMessage(path.startsWith("/") ? "https://identite.ga" + path : path)
          return
        }
      }
      window.location.assign(path)
      return
    }
    setBusy(true)
    setResult(null)
    try {
      setToken(path.slice("/verify/".length))
      const verified = await verifySeal(path.slice("/verify/".length))
      setResult(verified)
      if (verified.kind === "registered" && file?.type === "application/pdf") {
        await compare(file, verified.pdfSha256)
      } else if (verified.kind === "registered") {
        setPreview("registry")
      }
    } catch {
      setResult({ kind: "unavailable" })
    } finally {
      setBusy(false)
    }
  }, [compare, embedded])

  const onScanned = useCallback((raw: string) => {
    if (locked.current) return
    locked.current = true
    if (embedded && (raw.startsWith("idn:cross-device:") || raw.startsWith("idn:p1:"))) {
      const bridge = mobileBridge()
      if (bridge) {
        setLive(false)
        bridge.postMessage(raw)
        return
      }
    }
    void openDocument(documentPath(raw))
  }, [openDocument, embedded])
  const camera = useDocumentCamera(video, onScanned, live)

  async function scan(file: File) {
    locked.current = true
    setLive(false)
    setBusy(true)
    setResult(null)
    setComparison("")
    try {
      await openDocument(await scanDocument(file).catch(() => null), file)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap gap-3">
        <Button disabled={busy} onClick={() => {
          locked.current = false
          setResult(null)
          setComparison("")
          setPreview(null)
          setLive(!live)
        }}>
          <Camera aria-hidden="true" />
          {live ? content.stop : content.start}
        </Button>
        {(!live || embedded) && <LocalFile mode="photo" disabled={busy} onSelect={scan} />}
        {(!live || embedded) && <LocalFile mode="file" disabled={busy} onSelect={scan} />}
      </div>
      {live && <>
        <video ref={video} muted autoPlay playsInline aria-label={content.start}
          className="aspect-square w-full max-w-sm rounded-xl bg-black object-cover" />
        <p role="status">{camera === "on" || camera === "starting" ? content.frame : content.cameraError}</p>
      </>}
      <p className="leading-relaxed text-muted-foreground">{content.privacy}</p>
      <div role="status" className="space-y-3">
        {busy && <p>{content.loading}</p>}
        {result?.kind === "registered" ? (
          <>
            <h2 className="text-base font-semibold">{content.registered}</h2>
            <p>
              {result.stamped ? content.stamped : content.signed} {formatActDate(result.issuedAt)}
              {result.pageCount !== undefined && <> · {content.pageCount(result.pageCount)}</>}
            </p>
            {!preview && token && <Button disabled={busy} onClick={() => setPreview("registry")}>{content.showOriginal}</Button>}
            {!preview && <p>{content.compare}</p>}
            {comparison && <p className="font-semibold">{comparison}</p>}
            {preview && <VerifiedPreview file={preview === "registry" ? null : preview} token={token} hash={result.pdfSha256} close={() => setPreview(null)} />}
            <LocalFile mode="pdf" disabled={busy} onSelect={file => void compare(file, result.pdfSha256)} />
          </>
        ) : result ? (
          <p className="border-l-2 border-idn-yellow pl-3">{content[result.kind]}</p>
        ) : null}
      </div>
    </div>
  )
}
