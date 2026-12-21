import { decodeSealCodes } from "./decoder"

// L'analyse d'une photo en pleine résolution ne doit pas bloquer l'interface.
globalThis.onmessage = ({ data: { data, width, height } }: MessageEvent<ImageData>) => {
  globalThis.postMessage(decodeSealCodes(data, width, height))
}
