/**
 * Recopie des anciens composants d'agrégats vers le composant partagé
 * (voir `lib/migratingAggregate.ts` pour les phases).
 *
 *   npx convex run aggregateMigration:copyAll     # lance la recopie en lots
 *   npx convex run aggregateMigration:verifyAll   # compare les deux copies
 *
 * La recopie part de l'ancien arbre et non des tables : chaque agrégat garde
 * exactement ses entrées, y compris ceux qui ne suivent qu'une partie d'une
 * table. Elle peut être relancée sans risque.
 */
import { v } from "convex/values"
import { internal } from "./_generated/api"
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server"
import {
  migratingAggregates,
  type AnyMigratingAggregate,
} from "./lib/migratingAggregate"
// Les agrégats s'inscrivent dans `migratingAggregates` à l'import.
import "./aggregates"

/** Entrées recopiées par transaction. */
const COPY_BATCH_SIZE = 100
/** Espaces de noms ouverts par transaction (beaucoup n'ont qu'une entrée). */
const COPY_NAMESPACES_PER_BATCH = 25
/** Espaces de noms comparés par requête. */
const VERIFY_PAGE_SIZE = 50

function getAggregate(name: string): AnyMigratingAggregate {
  const aggregate = migratingAggregates.get(name)
  if (!aggregate) throw new Error(`Agrégat inconnu : ${name}`)
  return aggregate
}

/** Lance la recopie des agrégats en phase `copy` (ou seulement de `names`). */
export const copyAll = internalMutation({
  args: { names: v.optional(v.array(v.string())) },
  returns: v.array(v.string()),
  handler: async (ctx, { names }) => {
    const selected =
      names ??
      [...migratingAggregates].flatMap(([name, { phase }]) =>
        phase === "copy" ? [name] : [],
      )
    for (const name of selected) {
      if (getAggregate(name).phase !== "copy") {
        throw new Error(`${name} n'est pas en phase « copy »`)
      }
      await ctx.scheduler.runAfter(0, internal.aggregateMigration.copyBatch, {
        name,
      })
    }
    return selected
  },
})

/** Recopie un lot, puis planifie le suivant. */
export const copyBatch = internalMutation({
  args: {
    name: v.string(),
    namespaceCursor: v.optional(v.string()),
    // Espace de noms en cours ; `namespace` absent = arbre sans espace de noms.
    current: v.optional(
      v.object({ namespace: v.optional(v.any()), cursor: v.string() }),
    ),
    copied: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const aggregate = getAggregate(args.name)
    const { mirror } = aggregate
    if (aggregate.phase !== "copy" || !mirror) {
      throw new Error(`${args.name} n'est pas en phase « copy »`)
    }
    let { namespaceCursor, current } = args
    let budget = COPY_BATCH_SIZE
    let opened = 0
    let done = false

    while (budget > 0) {
      let namespace = current?.namespace
      if (!current) {
        if (opened >= COPY_NAMESPACES_PER_BATCH) break
        const next = await aggregate.paginateNamespaces(ctx, namespaceCursor, 1)
        if (next.page.length === 0) {
          done = true
          break
        }
        // L'arbre sans espace de noms est rendu `null`, mais s'adresse `undefined`.
        namespace = next.page[0] ?? undefined
        namespaceCursor = next.cursor
        opened += 1
      }
      const items = await aggregate.paginate(ctx, {
        namespace,
        cursor: current?.cursor,
        pageSize: budget,
      })
      for (const { key, id, sumValue } of items.page) {
        await mirror._insertIfDoesNotExist(ctx, namespace, key, id, sumValue)
      }
      budget -= items.page.length
      current = items.isDone ? undefined : { namespace, cursor: items.cursor }
    }

    const copied = (args.copied ?? 0) + COPY_BATCH_SIZE - budget
    if (done) {
      console.log(`[aggregateMigration] ${args.name} : ${copied} entrées recopiées`)
      return null
    }
    await ctx.scheduler.runAfter(0, internal.aggregateMigration.copyBatch, {
      name: args.name,
      namespaceCursor,
      current,
      copied,
    })
    return null
  },
})

/** Compare nombre et somme d'une page d'espaces de noms, dans les deux copies. */
export const verifyPage = internalQuery({
  args: {
    name: v.string(),
    // Copie dont on parcourt les espaces de noms.
    from: v.union(v.literal("primary"), v.literal("mirror")),
    cursor: v.optional(v.string()),
  },
  returns: v.object({
    entries: v.number(),
    mismatches: v.array(v.any()),
    cursor: v.string(),
    isDone: v.boolean(),
  }),
  handler: async (ctx, { name, from, cursor }) => {
    const aggregate = getAggregate(name)
    const { mirror } = aggregate
    if (!mirror) throw new Error(`${name} est encore en phase « legacy »`)
    const source = from === "primary" ? aggregate : mirror
    const page = await source.paginateNamespaces(ctx, cursor, VERIFY_PAGE_SIZE)
    const queries = page.page.map((namespace) => ({
      namespace: namespace ?? undefined,
      bounds: {},
    }))
    const read = async (copy: Pick<AnyMigratingAggregate, "countBatch" | "sumBatch">) =>
      queries.length === 0
        ? [[], []]
        : await Promise.all([copy.countBatch(ctx, queries), copy.sumBatch(ctx, queries)])
    const [[counts, sums], [mirrorCounts, mirrorSums]] = await Promise.all([
      read(aggregate),
      read(mirror),
    ])
    const mismatches = page.page.flatMap((namespace, i) => {
      const a = { count: counts![i]!, sum: sums![i]! }
      const b = { count: mirrorCounts![i]!, sum: mirrorSums![i]! }
      // Deux arbres de formes différentes n'arrondissent pas pareil une somme
      // de flottants.
      const sameSum =
        Math.abs(a.sum - b.sum) <= 1e-9 * Math.max(1, Math.abs(a.sum), Math.abs(b.sum))
      return a.count === b.count && sameSum
        ? []
        : [{ namespace: namespace ?? null, primary: a, mirror: b }]
    })
    return {
      entries: counts!.reduce((total, n) => total + n, 0),
      mismatches,
      cursor: page.cursor,
      isDone: page.isDone,
    }
  },
})

/**
 * Compare tous les agrégats doublés. `ok: true` est la condition pour passer
 * un agrégat en phase `shared`.
 */
export const verifyAll = internalAction({
  args: { names: v.optional(v.array(v.string())) },
  returns: v.object({ ok: v.boolean(), aggregates: v.array(v.any()) }),
  handler: async (ctx, { names }): Promise<{ ok: boolean; aggregates: VerifyResult[] }> => {
    const selected =
      names ??
      [...migratingAggregates].flatMap(([name, { mirror }]) => (mirror ? [name] : []))
    const aggregates: VerifyResult[] = []
    for (const name of selected) {
      const result: VerifyResult = { name, entries: 0, mismatchCount: 0, examples: [] }
      for (const from of ["primary", "mirror"] as const) {
        let cursor: string | undefined
        let isDone = false
        while (!isDone) {
          const page: {
            entries: number
            mismatches: unknown[]
            cursor: string
            isDone: boolean
          } = await ctx.runQuery(internal.aggregateMigration.verifyPage, {
            name,
            from,
            cursor,
          })
          if (from === "primary") result.entries += page.entries
          result.mismatchCount += page.mismatches.length
          result.examples.push(...page.mismatches.slice(0, 5 - result.examples.length))
          cursor = page.cursor
          isDone = page.isDone
        }
      }
      aggregates.push(result)
    }
    return { ok: aggregates.every((a) => a.mismatchCount === 0), aggregates }
  },
})

type VerifyResult = {
  name: string
  entries: number
  mismatchCount: number
  examples: unknown[]
}

/** Vide la copie partagée d'un agrégat, avant de reprendre sa recopie. */
export const resetMirror = internalMutation({
  args: { name: v.string() },
  returns: v.null(),
  handler: async (ctx, { name }) => {
    const { phase, mirror } = getAggregate(name)
    if (phase !== "copy" || !mirror) {
      throw new Error(`${name} n'est pas en phase « copy »`)
    }
    await mirror.clearAll(ctx)
    return null
  },
})
