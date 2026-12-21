"use client"

import { Camera, FileCheck2, ImagePlus } from "lucide-react"
import { useState } from "react"

import { Button } from "@repo/ui/components/button"

import { scanCompanySeal } from "../../../lib/company-seal/read"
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
          accept={mode === "pdf" ? "application/pdf" : "image/*"}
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

  async function scan(file: File) {
    setBusy(true)
    setComparison("")
    setResult(null)
    try {
      const token = await scanCompanySeal(file).catch(() => null)
      setResult(token ? await verifySeal(token) : { kind: "unreadable" })
    } catch {
      setResult({ kind: "unavailable" })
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
        <LocalFile mode="photo" disabled={busy} onSelect={scan} />
        <LocalFile mode="file" disabled={busy} onSelect={scan} />
      </div>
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
