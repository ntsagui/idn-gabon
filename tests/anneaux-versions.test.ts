import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import { decodeSealCodes } from "../apps/web/lib/company-seal/decoder"

// Échantillons synthétiques produits par GABON_DIPLOMATIE 332efb3c0, sans registre.
// rasterizeSealCode(createSealCode("CONSULAT:DOC:1:" + token, spec), 256)
// avec le sceau central, premier canal RVB compressé en gzip.
for (const version of [1, 2, 3]) {
  const token = version === 3
    ? "01020304-0506-4008-800a-0b0c75ad1963"
    : "af6b8c12-379a-4f51-8b95-345b01a84bad"

  test(`relit une signature administrative au format Anneaux V${version}`, () => {
    const file = new URL(`./fixtures/document-v${version}.gray.gz`, import.meta.url)
    const image = gunzipSync(readFileSync(file))
    expect(decodeSealCodes(image, 256, 256, 1)).toEqual(["CONSULAT:DOC:1:" + token])
  })
}
