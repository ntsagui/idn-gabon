import { redirect } from "next/navigation"
import { documentPath } from "../../../../lib/company-seal/document-path"
import type { Metadata } from "next"

import { verifyCompanyLetter } from "../../../../lib/company-seal/registry"
import { pageMetadata } from "../../../../lib/seo"
import { companyLetter as content } from "../../_content/fr"
import { CompanyReader } from "../_reader"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  ...pageMetadata({ title: content.title, description: content.help, path: "/verify" }),
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default async function CompanyLetterPage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ mobile?: string }>
  params: Promise<{ code?: string[] }>
}) {
  const { code } = await params
  const { mobile } = await searchParams
  const path = code?.length === 1 ? documentPath(code[0]!) : null
  if (path && !path.startsWith("/verify/")) redirect(path)
  const result = code ? await verifyCompanyLetter(code.length === 1 ? code[0] : null) : null
  const embedded = mobile === "1" || mobile === "import"
  return <CompanyReader initial={result} reference={code?.[0]} embedded={embedded} autoStart={!result && mobile === "1"} />
}
