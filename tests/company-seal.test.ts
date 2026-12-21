import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test"
import { readFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"

import { companyLetter } from "../apps/web/app/(public)/_content/fr"
import { decodeSealCodes } from "../apps/web/lib/company-seal/decoder"
import { companyToken, readCompanyPayload } from "../apps/web/lib/company-seal/read"
import { verifyCompanyLetter } from "../apps/web/lib/company-seal/registry"

// Référence synthétique, sans émission ni appel au registre réel.
const token = "01020304-0506-8008-800a-0b0c08f40da3"
const verified = {
  status: "valid",
  company: true,
  issuer: { name: "NTSAGUI Digital" },
  document: {
    type: "company_letter", issuedAt: 1797858000000, stamped: true,
    pdfSha256: "a".repeat(64), pdfRestricted: true, pdfUrl: null,
  },
}

describe("Lecture locale d’un courrier", () => {
  test("relit les anneaux seuls émis par rasterizeSealCode de Diplomate.ga", () => {
    // Image V3 256×256 en gris, centre blanc, générateur partagé a5070d438.
    const image = gunzipSync(readFileSync(new URL("./fixtures/company-seal.gray.gz", import.meta.url)))
    const codes = decodeSealCodes(image, 256, 256, 1)
    expect(codes).toEqual(["CONSULAT:DOC:1:" + token])
    expect(readCompanyPayload(codes[0]!)).toBe(token)
    expect(decodeSealCodes(new Uint8Array(256 * 256), 256, 256, 1)).toEqual([])
  })

  test("rejette les autres formats et les références incohérentes", () => {
    expect(companyToken(token.toUpperCase())).toBe(token)
    expect(companyToken(token.slice(0, -1) + "0")).toBeNull()
    expect(companyToken("ABCDEFGHJKMN")).toBeNull()
    expect(companyToken(token.replace("-8008", "-4008"))).toBeNull()
    expect(readCompanyPayload("CONSULAT:DOC:2:" + token)).toBeNull()
    expect(readCompanyPayload("https://identite.ga/verify/" + token)).toBeNull()
  })
})

describe("Registre public sans données personnelles", () => {
  const mock = spyOn(globalThis, "fetch")
  afterEach(() => mock.mockClear())
  afterAll(() => mock.mockRestore())

  test("n’envoie jamais une référence illisible", async () => {
    expect(await verifyCompanyLetter("xyz")).toEqual({ kind: "unreadable" })
    expect(mock).not.toHaveBeenCalled()
  })

  test("ne renvoie que le résultat public d’un courrier d’entreprise signé", async () => {
    mock.mockResolvedValueOnce(Response.json({ status: "success", value: { ...verified, private: "secret" } }))
    expect(await verifyCompanyLetter(token)).toEqual({
      kind: "registered", issuedAt: verified.document.issuedAt, stamped: true, pdfSha256: "a".repeat(64),
    })
    const [url, init] = mock.mock.calls[0]!
    expect(url).toBe("https://realtime.diplomate.ga/api/query")
    expect(init?.credentials).toBe("omit")
    expect(init?.cache).toBe("no-store")
    expect(new Headers(init?.headers).has("Authorization")).toBe(false)
    expect(JSON.parse(String(init?.body))).toMatchObject({
      path: "modules/documents/documentVerifications:verifyDocument", args: [{ token }],
    })
  })

  test("associe la pagination au document entier sans la supposer sur les anciennes signatures", async () => {
    for (const pageCount of [1, 2, 125]) {
      const value = { ...verified, document: { ...verified.document, pageCount } }
      mock.mockResolvedValueOnce(Response.json({ status: "success", value }))
      expect(await verifyCompanyLetter(token)).toEqual({
        kind: "registered", issuedAt: verified.document.issuedAt, stamped: true, pdfSha256: "a".repeat(64), pageCount,
      })
    }
    expect(companyLetter.pageCount(1)).toBe("1 page")
    expect(companyLetter.pageCount(125)).toBe("125 pages")
    mock.mockResolvedValueOnce(Response.json({ status: "success", value: verified }))
    expect(await verifyCompanyLetter(token)).not.toHaveProperty("pageCount")
  })

  test("refuse un nombre de pages invalide fourni par le registre", async () => {
    for (const pageCount of [0, -1, 1.5, "12", null, Number.MAX_SAFE_INTEGER + 1]) {
      const value = { ...verified, document: { ...verified.document, pageCount } }
      mock.mockResolvedValueOnce(Response.json({ status: "success", value }))
      expect(await verifyCompanyLetter(token)).toEqual({ kind: "unavailable" })
    }
  })

  test("distingue un code inconnu d’une indisponibilité, sans conclure à l’authenticité", async () => {
    mock.mockResolvedValueOnce(Response.json({ status: "success", value: { status: "not_found" } }))
    expect(await verifyCompanyLetter(token)).toEqual({ kind: "unknown" })
    for (const value of [
      null, { status: "valid" }, { ...verified, company: false }, { ...verified, status: "revoked" },
      { ...verified, document: { ...verified.document, pdfSha256: "" } },
      { ...verified, issuer: { name: "Autre" } },
    ]) {
      mock.mockResolvedValueOnce(Response.json({ status: "success", value }))
      expect(await verifyCompanyLetter(token)).toEqual({ kind: "unavailable" })
    }
    mock.mockRejectedValueOnce(new Error("Réseau inaccessible"))
    expect(await verifyCompanyLetter(token)).toEqual({ kind: "unavailable" })
  })
})
