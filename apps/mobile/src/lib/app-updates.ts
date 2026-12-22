type UpdateClient = {
  checkForUpdateAsync(): Promise<{
    isAvailable: boolean
    isRollBackToEmbedded: boolean
  }>
  fetchUpdateAsync(): Promise<{
    isNew: boolean
    isRollBackToEmbedded: boolean
  }>
}

export async function prepareAppUpdate(
  client: UpdateClient,
  onDownload: () => void,
): Promise<"current" | "ready"> {
  const result = await client.checkForUpdateAsync()
  if (!result.isAvailable && !result.isRollBackToEmbedded) return "current"
  onDownload()
  const downloaded = await client.fetchUpdateAsync()
  if (!downloaded.isNew && !downloaded.isRollBackToEmbedded) {
    throw new Error("Update was not downloaded")
  }
  return "ready"
}

// Expo effectue déjà le contrôle et le téléchargement natifs en mode ON_LOAD.
export function startupDecision(state: {
  currentlyRunning: { isEmergencyLaunch: boolean; updateId?: string }
  downloadedUpdate?: { updateId?: string }
  isUpdatePending: boolean
  isStartupProcedureRunning: boolean
  isChecking: boolean
  isDownloading: boolean
  isUpdateAvailable: boolean
  checkError?: Error
  downloadError?: Error
}, expired: boolean) {
  if (expired || state.currentlyRunning.isEmergencyLaunch) return "open"
  if (state.isUpdatePending) {
    const id = state.downloadedUpdate?.updateId
    return id && id !== state.currentlyRunning.updateId ? "reload" : "open"
  }
  if (state.checkError || state.downloadError) return "open"
  return state.isStartupProcedureRunning || state.isChecking || state.isDownloading ||
    state.isUpdateAvailable ? "wait" : "open"
}
