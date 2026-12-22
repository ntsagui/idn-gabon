import { useEffect, useRef, useState } from "react"
import { AppState } from "react-native"
import * as Updates from "expo-updates"
import { startupDecision } from "./app-updates"

export function useStartupUpdate() {
  const state = Updates.useUpdates()
  const [ready, setReady] = useState(!Updates.isEnabled || __DEV__)
  const finished = useRef(false)
  const deadline = useRef(Date.now() + 5000)

  useEffect(() => {
    if (ready) return
    const timeout = setTimeout(() => {
      finished.current = true
      setReady(true)
    }, Math.max(0, deadline.current - Date.now()))
    return () => clearTimeout(timeout)
  }, [ready])

  useEffect(() => {
    // Une fois l'interface ouverte, ne jamais interrompre un scan ou une saisie.
    if (ready || finished.current) return
    const decision = startupDecision(state, Date.now() >= deadline.current)
    if (decision === "wait") return
    finished.current = true
    if (decision === "reload" && AppState.currentState !== "background") {
      void Updates.reloadAsync().catch(() => setReady(true))
    } else {
      setReady(true)
    }
  }, [ready, state])
  return ready
}
