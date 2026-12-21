import { ConvexHttpClient } from "convex/browser"
import { makeFunctionReference } from "convex/server"
import { z } from "zod"

import { companyToken } from "./read"

// Requête publique du registre d'origine. Ne jamais lui transmettre de session Identité.
const verifyDocument = makeFunctionReference<"query", { token: string }, unknown>(
  "modules/documents/documentVerifications:verifyDocument",
)

const entry = z.object({
  status: z.literal("valid"),
  company: z.literal(true),
  issuer: z.object({ name: z.literal("NTSAGUI Digital") }),
  document: z.object({
    type: z.literal("company_letter"),
    issuedAt: z.number().int().positive().max(8_640_000_000_000_000),
    stamped: z.boolean(),
    pageCount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    pdfSha256: z.string().regex(/^[a-f0-9]{64}$/),
    pdfRestricted: z.literal(true),
    pdfUrl: z.null(),
  }),
})

export type LetterResult =
  | { kind: "registered"; issuedAt: number; stamped: boolean; pageCount?: number; pdfSha256: string }
  | { kind: "unknown" | "unavailable" | "unreadable" }

export async function verifyCompanyLetter(input: unknown): Promise<LetterResult> {
  const token = companyToken(input)
  if (!token) return { kind: "unreadable" }
  try {
    const client = new ConvexHttpClient("https://realtime.diplomate.ga", {
      logger: false,
      fetch: (url, init) => fetch(url, {
        ...init, signal: AbortSignal.timeout(8000), cache: "no-store",
        credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      }),
    })
    const response = await client.query(verifyDocument, { token })
    if (z.object({ status: z.literal("not_found") }).safeParse(response).success) {
      return { kind: "unknown" }
    }
    const result = entry.safeParse(response)
    if (!result.success) return { kind: "unavailable" }
    const { issuedAt, stamped, pageCount, pdfSha256 } = result.data.document
    return { kind: "registered", issuedAt, stamped, pdfSha256, ...(pageCount === undefined ? {} : { pageCount }) }
  } catch {
    return { kind: "unavailable" }
  }
}
