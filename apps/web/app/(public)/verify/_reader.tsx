"use client"

import { ScanLine } from "lucide-react"
import { useCallback, useRef, useState } from "react"
import { Button } from "@repo/ui/components/button"
import { documentPath } from "../../../lib/company-seal/document-path"
import { useDocumentCamera } from "../../(citizen)/scanner/_components/use-document-camera"
import type { LetterResult } from "../../../lib/company-seal/registry"
import { companyLetter as content } from "../_content/fr"
import { VerifiedPreview } from "./_preview"
import { verifySeal } from "./_action"

function mobileBridge() {
  return (window as Window & { ReactNativeWebView?: { postMessage: (value: string) => void } }).ReactNativeWebView
}

export function CompanyReader({ initial, reference, embedded = false, autoStart = false }: {
  initial: LetterResult | null
  reference?: string
  embedded?: boolean
  autoStart?: boolean
}) {
  const [result, setResult] = useState(initial)
  const [token, setToken] = useState(reference)
  const [busy, setBusy] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const [live, setLive] = useState(autoStart)
  const locked = useRef(false)

  const onScanned = useCallback((raw: string) => {
    if (locked.current) return
    locked.current = true
    setLive(false)
    const bridge = embedded && mobileBridge()
    if (bridge && (raw.startsWith("idn:cross-device:") || raw.startsWith("idn:p1:"))) {
      bridge.postMessage(raw)
      return
    }
    const path = documentPath(raw)
    if (!path) {
      setResult({ kind: "unreadable" })
      return
    }
    if (!path.startsWith("/verify/")) {
      if (bridge) bridge.postMessage(path.startsWith("/") ? "https://identite.ga" + path : path)
      else window.location.assign(path)
      return
    }
    const id = path.slice("/verify/".length)
    setToken(id)
    setBusy(true)
    void verifySeal(id).then(setResult).catch(() => setResult({ kind: "unavailable" }))
      .finally(() => setBusy(false))
  }, [embedded])
  const camera = useDocumentCamera(video, onScanned, live)
  const blocked = live && camera !== "on" && camera !== "starting"

  function scan() {
    locked.current = false
    setResult(null)
    setToken(undefined)
    setLive(true)
  }

  return (
    <div data-reader="scan" className="fixed inset-x-0 top-0 z-[100] h-dvh overflow-hidden overscroll-none bg-[#101411] text-white"
      style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      {result?.kind === "registered" && token ? (
        <VerifiedPreview token={token} result={result} scan={scan} />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-4 px-4 py-3 text-center">
          <h1 className="text-lg font-semibold">Identité.ga · Document signé</h1>
          {live && <div className="relative flex min-h-0 w-full max-w-md flex-1 items-center justify-center overflow-hidden rounded-xl bg-black [container-type:size]">
            <video ref={video} muted autoPlay playsInline aria-label="Scanner" className="size-[min(100cqw,100cqh)] object-cover" />
            {!blocked && <div aria-hidden className="absolute inset-0 m-auto aspect-square w-[min(74cqw,74cqh)] rounded-3xl border-2 border-white/80" />}
          </div>}
          <p role="status" className="max-w-sm text-sm text-white/85">
            {busy ? content.loading : result && result.kind !== "registered" ? content[result.kind]
              : blocked ? "Autorisez la caméra dans les réglages, puis relancez le scan."
              : "Centrez le code circulaire ou le QR carré."}
          </p>
          {!busy && <Button className="h-11 rounded-full px-6" onClick={live ? () => setLive(false) : scan}>
            <ScanLine aria-hidden />{live ? "Arrêter" : "Scanner"}
          </Button>}
        </div>
      )}
    </div>
  )
}
