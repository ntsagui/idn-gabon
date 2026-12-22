import { redirect } from "next/navigation"
import { documentPath } from "../../../../lib/company-seal/document-path"
import type { Metadata } from "next"
import Link from "next/link"

import { Card } from "@repo/ui/components/card"

import { verifyCompanyLetter } from "../../../../lib/company-seal/registry"
import { pageMetadata } from "../../../../lib/seo"
import { PageHero } from "../../_components/page-hero"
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
  if (mobile === "1" || mobile === "import") {
    return (
      <div className="mx-auto max-w-xl p-3" data-reader="mobile">
        <CompanyReader initial={result} reference={code?.[0]} embedded autoStart={!result && mobile === "1"} />
      </div>
    )
  }
  return (
    <>
      <PageHero eyebrow={content.eyebrow} title={content.title} sub={content.help} />
      <section className="mx-auto w-full max-w-[1180px] px-4 pb-15 md:px-7">
        <Card className="max-w-[620px] p-6">
          <CompanyReader initial={result} reference={code?.[0]} />
        </Card>
        <Link href="/verifier" className="mt-6 inline-block text-sm font-medium underline underline-offset-4">
          {content.official}
        </Link>
      </section>
    </>
  )
}
