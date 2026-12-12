/// <reference types="vite/client" />
import { register } from "@convex-dev/aggregate/test"
import { convexTest } from "convex-test"
import { expect, test } from "vitest"
import { internal } from "./_generated/api"
import type { Doc } from "./_generated/dataModel"
import { usersByLoa } from "./aggregates"
import schema from "./schema"

const modules = import.meta.glob("/convex/**/*.ts")

// En phase « shared », l'ancien composant doit rester tenu à jour : c'est ce
// qui permet de revenir à la phase « copy ».
test("chaque écriture va dans les deux copies", async () => {
  const t = convexTest(schema, modules)
  register(t, "aggregate")
  register(t, "usersByLoa")
  const doc = (i: number, loa = 1) =>
    ({ _id: `p${i}`, loa }) as unknown as Doc<"userProfile">
  await t.run(async (ctx) => {
    for (let i = 0; i < 40; i++) {
      await usersByLoa.insertIfDoesNotExist(ctx, doc(i))
    }
    for (let i = 0; i < 10; i++) await usersByLoa.deleteIfExists(ctx, doc(i))
    await usersByLoa.replaceOrInsert(ctx, doc(20), doc(20, 3))
    expect(await usersByLoa.count(ctx)).toBe(30)
  })
  expect(
    await t.action(internal.aggregateMigration.verifyAll, { names: ["usersByLoa"] }),
  ).toEqual({
    ok: true,
    aggregates: [
      { name: "usersByLoa", entries: 30, mismatchCount: 0, examples: [] },
    ],
  })
})
