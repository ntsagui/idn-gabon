"use server"

import { verifyCompanyLetter } from "../../../lib/company-seal/registry"

// Le scan reste sur /verify, sans exposer de référence dans l'historique du navigateur.
export async function verifySeal(token: string) {
  return verifyCompanyLetter(token)
}

import { ConvexHttpClient } from "convex/browser"
import { makeFunctionReference } from "convex/server"
import { companyToken } from "../../../lib/company-seal/read"

const previewPage = makeFunctionReference<"action", { token: string; hash: string; page: number }, unknown>(
  "modules/documents/generatedDocuments:verificationPreview",
)

export async function readSignedPage(reference: string, hash: string, page: number) {
  const token = companyToken(reference)
  if (!token || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(page) || page < 1) return null
  const client = new ConvexHttpClient("https://realtime.diplomate.ga", {
    logger: false,
    fetch: (url, init) => fetch(url, { ...init, credentials: "omit", cache: "no-store",
      redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(25000) }),
  })
  const value = await client.action(previewPage, { token, hash, page })
  if (!value || typeof value !== "object" || !("image" in value) || !("pages" in value) ||
      typeof value.pages !== "number" || !Number.isSafeInteger(value.pages) || value.pages < page ||
      typeof value.image !== "string" || value.image.length > 3000000 ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value.image)) return null
  return { image: value.image, pages: value.pages }
}
