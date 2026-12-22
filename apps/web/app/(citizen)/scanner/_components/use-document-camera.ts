"use client"

import { useEffect, useState, type RefObject } from "react"

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> }
type DetectorCtor = new (opts: { formats: string[] }) => Detector
type CameraState = "starting" | "on" | "unsupported" | "denied" | "unavailable"

/** Le lecteur des anneaux fonctionne aussi sans BarcodeDetector (Safari, Firefox). */
export function useDocumentCamera(
  videoRef: RefObject<HTMLVideoElement | null>,
  onScanned: (data: string) => void,
  enabled: boolean
): CameraState {
  const [camera, setCamera] = useState<CameraState>("starting")

  useEffect(() => {
    const video = videoRef.current
    if (!enabled || !video) return
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera("unsupported")
      return
    }
    setCamera("starting")
    let stream: MediaStream | undefined
    let worker: Worker | undefined
    let timer: ReturnType<typeof setInterval> | undefined
    let stopped = false
    let readingSeal = false
    let readingQr = false
    const canvas = document.createElement("canvas")
    const context = canvas.getContext("2d", { willReadFrequently: true })
    const Ctor = (window as Window & { BarcodeDetector?: DetectorCtor }).BarcodeDetector
    let detector: Detector | undefined
    try {
      if (Ctor) detector = new Ctor({ formats: ["qr_code"] })
    } catch {
      // Certains navigateurs exposent l’API sans prendre en charge le QR.
    }

    function capture() {
      if (stopped || !video || video.readyState < 2 || document.hidden) return
      // Un seul cliché à la fois par lecteur, sans file d'attente de trames.
      if (worker && context && !readingSeal) {
        const { videoWidth: width, videoHeight: height } = video
        const side = Math.min(width, height)
        if (side < 32) return
        const size = Math.min(720, side)
        if (canvas.width !== size) canvas.width = canvas.height = size
        context.drawImage(video, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size)
        const image = context.getImageData(0, 0, size, size)
        worker.postMessage(image, [image.data.buffer])
        readingSeal = true
      }
      // Le lecteur natif seul pourrait ignorer un sceau voisin et ouvrir un autre code.
      if (!worker && detector && !readingQr) {
        readingQr = true
        detector.detect(video).then((codes) => {
          if (!stopped && codes.length === 1 && codes[0]?.rawValue) onScanned(codes[0].rawValue)
        }).catch(() => {
          // La prochaine image peut être nette.
        }).finally(() => { readingQr = false })
      }
    }

    function stop() {
      stopped = true
      clearInterval(timer)
      worker?.terminate()
      stream?.getTracks().forEach((track) => track.stop())
      if (video && video.srcObject === stream) video.srcObject = null
    }

    navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    }).then(async (source) => {
      if (stopped) return source.getTracks().forEach((track) => track.stop())
      stream = source
      video.srcObject = source
      await video.play()
      if (stopped) return
      if (context) {
        try {
          worker = new Worker(new URL("../../../../lib/company-seal/decoder.worker.ts", import.meta.url), { type: "module" })
          worker.onmessage = ({ data }: MessageEvent<string[]>) => {
            readingSeal = false
            if (!stopped && data.length === 1 && data[0]) onScanned(data[0])
          }
          worker.onerror = () => {
            if (stopped) return
            worker?.terminate()
            worker = undefined
            if (!detector) {
              stop()
              setCamera("unsupported")
            }
          }
        } catch {
          // Le lecteur natif reste disponible si les workers sont interdits.
        }
      }
      if (!worker && !detector) {
        stop()
        setCamera("unsupported")
        return
      }
      setCamera("on")
      timer = setInterval(capture, 250)
    }).catch((error: unknown) => {
      if (stopped) return
      stop()
      const name = (error as { name?: string })?.name
      setCamera(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable")
    })
    return stop
  }, [enabled, onScanned, videoRef])

  return camera
}
