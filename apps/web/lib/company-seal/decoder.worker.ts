import { decodePage } from "./decode-page"

// Les anneaux et le QR classique sont analysés localement, y compris sous Safari.
globalThis.onmessage = ({ data }: MessageEvent<ImageData>) => {
  globalThis.postMessage(decodePage(data))
}
