/// <reference types="vite/client" />
import { DirectAggregate } from "@convex-dev/aggregate"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { components, internal } from "./_generated/api"
import { register } from "@convex-dev/aggregate/test"
import { convexTest } from "convex-test"
import schema from "./schema"

const modules = import.meta.glob("/convex/**/*.ts")

function makeT() {
  const t = convexTest(schema, modules)
  for (const name of ["aggregate", "usersByLoa", "usersByProfile"]) register(t, name)
  return t
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

// [agrégat, réparti par espace de noms]
test.each([
  ["usersByLoa", true],
  ["usersByProfile", false],
] as const)("recopie %s dans le composant partagé", async (name, namespaced) => {
  const t = makeT()
  const legacy = new DirectAggregate<{
    Key: number
    Id: string
    Namespace: string | undefined
  }>(components[name], { name: undefined })
  await t.run(async (ctx) => {
    // Plus d'un lot dans un arbre, et plus d'arbres que par transaction.
    for (let i = 0; i < 130; i++) {
      const namespace = namespaced ? "grand" : undefined
      await legacy.insert(ctx, { namespace, key: i, id: `a${i}`, sumValue: i })
    }
    for (let i = 0; namespaced && i < 30; i++) {
      await legacy.insert(ctx, { namespace: `petit${i}`, key: i, id: `b${i}` })
    }
  })
  const names = [name]
  const entries = namespaced ? 160 : 130

  const before = await t.action(internal.aggregateMigration.verifyAll, { names })
  expect(before.ok).toBe(false)

  // Deux passages : la recopie doit pouvoir être relancée.
  for (let i = 0; i < 2; i++) {
    await t.mutation(internal.aggregateMigration.copyAll, { names })
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    const after = await t.action(internal.aggregateMigration.verifyAll, { names })
    expect(after).toEqual({
      ok: true,
      aggregates: [{ name, entries, mismatchCount: 0, examples: [] }],
    })
  }
})
