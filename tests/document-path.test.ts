import { expect, test } from "bun:test"
import { documentPath, uniqueDocumentPath } from "../apps/web/lib/company-seal/document-path"

const company = "01020304-0506-8008-800a-0b0c08f40da3"
const administration = "af6b8c12-379a-4f51-8b95-345b01a84bad"
const prefix = "CONSULAT:DOC:1:"

test("chaque référence mène au registre prévu", () => {
  expect(documentPath(prefix + company)).toBe("/verify/" + company)
  expect(documentPath(prefix + administration)).toBe("https://consulat.ga/verify/" + administration)
  expect(documentPath("https://demarche.ga/verify/" + administration)).toBe("https://demarche.ga/verify/" + administration)
  expect(documentPath("https://www.diplomate.ga/verify/abcd_123/")).toBe("https://consulat.ga/verify/abcd_123")
  expect(documentPath("https://identite.ga/verifier/ABCDEFGHJKMN")).toBe("/verifier/ABCDEFGHJKMN")
  expect(uniqueDocumentPath([prefix + company, "https://identite.ga/verify/" + company])).toBe("/verify/" + company)
})

test("aucune navigation sur un code ambigu, altéré ou non reconnu", () => {
  expect(uniqueDocumentPath([prefix + administration, prefix + company])).toBeNull()
  for (const raw of ["CONSULAT:DOC:2:" + company, prefix + company.slice(0,-1) + "0",
    "https://consulat.ga.example/verify/" + company, "https://consulat.ga/verify/abcd?redirect=test",
    "javascript:alert(1)", "idn:p1:abcd", ""]) expect(documentPath(raw)).toBeNull()
})
