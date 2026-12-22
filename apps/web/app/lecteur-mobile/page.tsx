import { CompanyReader } from "../(public)/verify/_reader"
import { companyToken } from "../../lib/company-seal/read"
import { verifyCompanyLetter } from "../../lib/company-seal/registry"

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" } as const

export default async function MobileReader({ searchParams }: {
  searchParams: Promise<{ reference?: string; import?: string }>
}) {
  const params = await searchParams
  const token = companyToken(params.reference)
  const initial = params.reference !== undefined ? await verifyCompanyLetter(token) : null
  return (
    <main className="mx-auto max-w-xl p-3" data-reader="mobile">
      <CompanyReader initial={initial} reference={token ?? undefined} embedded autoStart={!initial && !params.import} />
    </main>
  )
}
