import { normalizeVerificationCode } from "../official-act-verification"
import { companyToken } from "./read"

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

/** Reconstruit une route connue. La lecture seule ne certifie jamais la signature. */
export function documentPath(raw: string): string | null {
  const text = raw.trim()
  if (!text || text.length > 512) return null
  const link = /^https:\/\/(?:www\.)?(identite|demarche|consulat|diplomate)\.ga\/(verify|verifier)\/([a-z0-9_-]{4,128})\/?$/i.exec(text)
  const host = link?.[1]?.toLowerCase()
  if (link && link[2] === "verifier") {
    if (host !== "identite" && host !== "demarche") return null
    const code = normalizeVerificationCode(link[3]!)
    return code ? "/verifier/" + code : null
  }
  if (!link && /^[a-z0-9-]{12,14}$/i.test(text)) {
    const code = normalizeVerificationCode(text)
    if (code) return "/verifier/" + code
  }
  const token = link?.[3] ?? text.replace(/^(?:CONSULAT:DOC:1:|\/verify\/)/, "")
  if (host === "demarche") return uuid.test(token) ? "https://demarche.ga/verify/" + token : null
  const company = companyToken(token)
  if (company) return "/verify/" + company
  if (token[14] === "8" && uuid.test(token)) return null
  if (!uuid.test(token) && host !== "consulat" && host !== "diplomate") return null
  return "https://consulat.ga/verify/" + token
}

export function uniqueDocumentPath(codes: string[]): string | null {
  const paths = new Set(codes.map(documentPath).filter((path) => path !== null))
  return paths.size === 1 ? [...paths][0]! : null
}
