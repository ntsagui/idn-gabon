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
import { verifySeal } from "./_action"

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

export function CompanyReader({ initial }: { initial: LetterResult | null }) {
  const [result, setResult] = useState(initial)
  const [comparison, setComparison] = useState<string>("")
  const [busy, setBusy] = useState(false)

  const video = useRef<HTMLVideoElement>(null)
  const [live, setLive] = useState(false)
  const locked = useRef(false)

  const openDocument = useCallback(async (path: string | null) => {
    setLive(false)
    setComparison("")
    if (!path) {
      setResult({ kind: "unreadable" })
      return
    }
    if (!path.startsWith("/verify/")) {
      window.location.assign(path)
      return
    }
    setBusy(true)
    setResult(null)
    try {
      setResult(await verifySeal(path.slice("/verify/".length)))
    } catch {
      setResult({ kind: "unavailable" })
    } finally {
      setBusy(false)
    }
  }, [])

  const onScanned = useCallback((raw: string) => {
    if (locked.current) return
    locked.current = true
    void openDocument(documentPath(raw))
  }, [openDocument])
  const camera = useDocumentCamera(video, onScanned, live)

  async function scan(file: File) {
    setBusy(true)
    setResult(null)
    setComparison("")
    try {
      await openDocument(await scanDocument(file).catch(() => null))
    } finally {
      setBusy(false)
    }
  }

  async function compare(file: File) {
    if (result?.kind !== "registered") return
    setBusy(true)
    setComparison("")
    try {
      if (file.type !== "application/pdf" || file.size > 50_000_000) {
        setComparison(content.invalidPdf)
        return
      }
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer())
      const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
      setComparison(hex === result.pdfSha256 ? content.same : content.different)
    } catch {
      setComparison(content.invalidPdf)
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
          setLive(!live)
        }}>
          <Camera aria-hidden="true" />
          {live ? content.stop : content.start}
        </Button>
        {!live && <LocalFile mode="photo" disabled={busy} onSelect={scan} />}
        {!live && <LocalFile mode="file" disabled={busy} onSelect={scan} />}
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
            <p>{content.compare}</p>
            <LocalFile mode="pdf" disabled={busy} onSelect={compare} />
            {comparison && <p className="font-semibold">{comparison}</p>}
          </>
        ) : result ? (
          <p className="border-l-2 border-idn-yellow pl-3">{content[result.kind]}</p>
        ) : null}
      </div>
    </div>
  )
}
