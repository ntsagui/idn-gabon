import { defineApp } from "convex/server"
import betterAuth from "./betterAuth/convex.config"
import rateLimiter from "@convex-dev/rate-limiter/convex.config"
import aggregate from "@convex-dev/aggregate/convex.config"
import workflow from "@convex-dev/workflow/convex.config"
import workpool from "@convex-dev/workpool/convex.config"

const app = defineApp()

// Auth (Better Auth) — owns user/account/session/oauth/jwks/passkey tables in
// its component namespace. Installé localement (cf. betterAuth/schema.ts) pour
// porter la table `passkey` que le composant npm n'a pas.
app.use(betterAuth)

// Rate limiting — transactional, per IP / user / client.
app.use(rateLimiter)

// Aggregates — KPIs dashboard admin (O(log N) count/sum/min/max).
// Plusieurs instances, chacune indexée différemment selon l'usage métier.
// Composant partagé par tous les agrégats (un `name` chacun). Les instances
// nommées ci-dessous sont les anciennes : elles disparaîtront une fois leurs
// agrégats en phase « shared » (voir lib/migratingAggregate.ts).
app.use(aggregate)
app.use(aggregate, { name: "usersByLoa" })
app.use(aggregate, { name: "usersByProfile" })
app.use(aggregate, { name: "kycByStatus" })
app.use(aggregate, { name: "auditByCategory" })

// Workflow — durable execution pour pipelines KYC L2 multi-étapes.
app.use(workflow)

// Workpool — exécution à concurrence bornée des jobs IA iCV (lisse les pics
// d'appels provider, retry/backoff au niveau pool). Cf. cv/ai.ts.
app.use(workpool, { name: "aiWorkpool" })

export default app
