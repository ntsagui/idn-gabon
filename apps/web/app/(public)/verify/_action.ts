"use server"

import { verifyCompanyLetter } from "../../../lib/company-seal/registry"

// Le scan reste sur /verify, sans exposer de référence dans l'historique du navigateur.
export async function verifySeal(token: string) {
  return verifyCompanyLetter(token)
}
