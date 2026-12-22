export async function matchesSignedPdf(file: File, expected: string) {
  if (file.type !== "application/pdf" || file.size > 50_000_000 || file.size === 0) return "invalid"
  const bytes = await file.arrayBuffer()
  if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes("%PDF-")) return "invalid"
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  return Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") === expected ? "same" : "different"
}
