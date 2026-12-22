import { isCompanyVerificationToken } from "./token"

export function companyToken(input: unknown): string | null {
  if (
    typeof input !== "string" ||
    !/^[\da-f]{8}-[\da-f]{4}-8[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(input)
  ) return null
  return isCompanyVerificationToken(input) ? input.toLowerCase() : null
}

export function readCompanyPayload(payload: string): string | null {
  const prefix = "CONSULAT:DOC:1:"
  return payload.startsWith(prefix) ? companyToken(payload.slice(prefix.length)) : null
}
