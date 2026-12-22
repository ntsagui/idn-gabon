import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import { decodePage } from "../apps/web/lib/company-seal/decode-page"
import { uniqueDocumentPath } from "../apps/web/lib/company-seal/document-path"

test("retrouve le sceau de 24 mm sur une page A4 complète avec texte", () => {
  // PDF synthétique rendu par PDF.js. Sceau d’entreprise à 169 mm du bord gauche.
  const pixels = gunzipSync(readFileSync(new URL("./fixtures/signed-page.rgba.gz", import.meta.url)))
  const data = new Uint8ClampedArray(pixels)
  const codes = decodePage({ data, width: 1556, height: 2200 })
  expect(uniqueDocumentPath(codes)).toBe("/verify/01020304-0506-8008-800a-0b0c08f40da3")
}, 30000)
