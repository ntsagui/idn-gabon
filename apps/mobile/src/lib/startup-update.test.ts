import { expect, it } from "vitest"
import { startupDecision } from "./app-updates"

const base = {
  currentlyRunning: { isEmergencyLaunch: false, updateId: "old" },
  isUpdatePending: false, isChecking: false, isDownloading: false,
  isUpdateAvailable: false, isStartupProcedureRunning: false,
}
const pending = { ...base, isUpdatePending: true, downloadedUpdate: { updateId: "new" } }
it.each(["isChecking", "isDownloading", "isUpdateAvailable", "isStartupProcedureRunning"])("attend pendant %s", key => {
  expect(startupDecision({ ...base, [key]: true }, false)).toBe("wait")
})
it("applique une nouvelle version au lancement", () => {
  expect(startupDecision(pending, false)).toBe("reload")
})
it("ne redémarre jamais après expiration", () => {
  expect(startupDecision(pending, true)).toBe("open")
})
it("évite les boucles et laisse passer les démarrages de secours", () => {
  expect(startupDecision({ ...pending, downloadedUpdate: { updateId: "old" } }, false)).toBe("open")
  expect(startupDecision({ ...pending, currentlyRunning: { isEmergencyLaunch: true } }, false)).toBe("open")
})
it("ouvre immédiatement sans mise à jour ou hors connexion", () => {
  expect(startupDecision(base, false)).toBe("open")
  expect(startupDecision({ ...base, isChecking: true, checkError: Error() }, false)).toBe("open")
})
