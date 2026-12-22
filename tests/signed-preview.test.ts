import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { matchesSignedPdf } from "../apps/web/lib/company-seal/compare"

const source = "%PDF-1.7\nEssai de comparaison\n%%EOF"
const expected = createHash("sha256").update(source).digest("hex")
const pdf = (body: string) => new File([body], "document.pdf", { type: "application/pdf" })

test("autorise un aperçu uniquement si le fichier correspond au registre", async () => {
  expect(await matchesSignedPdf(pdf(source), expected)).toBe("same")
  expect(await matchesSignedPdf(pdf(source + " "), expected)).toBe("different")
  expect(await matchesSignedPdf(pdf(source), "0".repeat(64))).toBe("different")
})
test("refuse les faux PDF et les fichiers vides", async () => {
  expect(await matchesSignedPdf(pdf(""), expected)).toBe("invalid")
  expect(await matchesSignedPdf(pdf("image"), expected)).toBe("invalid")
  expect(await matchesSignedPdf(new File([source], "image.jpg", {type:"image/jpeg"}), expected)).toBe("invalid")
})
