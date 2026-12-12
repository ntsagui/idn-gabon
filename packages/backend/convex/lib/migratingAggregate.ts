/**
 * Regroupement des agrégats dans un seul composant (@convex-dev/aggregate 0.4).
 *
 * Avant la 0.4, il fallait un composant par agrégat. Chaque agrégat a désormais
 * un `name` et tous partagent `components.aggregate`. Renommer un agrégat le
 * fait repartir de zéro : le passage se fait donc agrégat par agrégat, sans
 * interruption des compteurs, selon sa phase (`AGGREGATE_PHASES`) :
 *
 * - `legacy` : seul l'ancien composant est lu et écrit 
 * - `copy`   : lectures sur l'ancien, écritures dans les deux. C'est la phase
 *   pendant laquelle on lance la recopie (`aggregateMigration:copyAll`), puis
 *   la comparaison (`aggregateMigration:verifyAll`) 
 * - `shared` : lectures sur le composant partagé, l'ancien reste tenu à jour,
 *   ce qui permet de revenir à `copy` sans rien perdre.
 *
 * Ne passer un agrégat en `shared` qu'après une comparaison sans écart sur LE
 * déploiement visé. Une fois tout en `shared` et stable : remplacer
 * `MigratingTableAggregate` par `TableAggregate` sur `components.aggregate`
 * (en gardant `name`), puis retirer les anciens `app.use(aggregate, { name })`.
 *
 * Invariant : tant que les écritures passent par cette classe, le miroir ne
 * contient que des entrées présentes dans l'agrégat principal. Un aller-retour
 * par `legacy` le rompt : vider alors le miroir (`aggregateMigration:resetMirror`)
 * avant de recopier.
 */
import { TableAggregate } from "@convex-dev/aggregate"
import type { ComponentApi } from "@convex-dev/aggregate/_generated/component.js"
import type {
  DocumentByName,
  GenericDataModel,
  TableNamesInDataModel,
} from "convex/server"
import type { GenericId, Value } from "convex/values"
import { components } from "../_generated/api"

export type AggregatePhase = "legacy" | "copy" | "shared"

/** Phase d'un agrégat absent de `AGGREGATE_PHASES`. */
const DEFAULT_PHASE: AggregatePhase = "shared"

/** Phase par agrégat (clé = `name`), quand elle diffère de `DEFAULT_PHASE`. */
const AGGREGATE_PHASES: Record<string, AggregatePhase> = {}

type AggregateType = {
  Key: Value
  DataModel: GenericDataModel
  TableName: TableNamesInDataModel<GenericDataModel>
  Namespace?: Value | undefined
}
type Doc<T extends AggregateType> = DocumentByName<T["DataModel"], T["TableName"]>
type NamespaceOf<T extends AggregateType> = "Namespace" extends keyof T
  ? T["Namespace"]
  : undefined
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type WriteCtx = Parameters<TableAggregate<any>["_insert"]>[0]

type Options<T extends AggregateType> = {
  name: string
  sortKey: (doc: Doc<T>) => T["Key"]
  sumValue?: (doc: Doc<T>) => number
} & (undefined extends NamespaceOf<T>
  ? { namespace?: (doc: Doc<T>) => NamespaceOf<T> }
  : { namespace: (doc: Doc<T>) => NamespaceOf<T> })

/** Vue non typée d'un agrégat, pour la recopie et la comparaison. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyMigratingAggregate = MigratingTableAggregate<any>

/** Tous les agrégats déclarés, par `name` (rempli à l'import de leurs modules). */
export const migratingAggregates = new Map<string, AnyMigratingAggregate>()

export class MigratingTableAggregate<
  T extends AggregateType,
> extends TableAggregate<T> {
  readonly phase: AggregatePhase
  /** L'autre copie, tenue à jour à chaque écriture. Absente en phase `legacy`. */
  readonly mirror: TableAggregate<T> | null

  constructor(
    legacyComponent: ComponentApi,
    options: Options<T>,
    phase: AggregatePhase = AGGREGATE_PHASES[options.name] ?? DEFAULT_PHASE,
  ) {
    // L'agrégat d'un composant d'avant la 0.4 n'a pas de nom.
    const legacy = [legacyComponent, { ...options, name: undefined }] as const
    const shared = [components.aggregate, options] as const
    const [primary, secondary] =
      phase === "shared" ? [shared, legacy] : [legacy, shared]
    super(primary[0], primary[1] as never)
    this.phase = phase
    this.mirror =
      phase === "legacy"
        ? null
        : new TableAggregate<T>(secondary[0], secondary[1] as never)
    migratingAggregates.set(options.name, this)
  }

  // Toutes les écritures publiques (insert, replace, triggers…) passent par les
  // méthodes ci-dessous. Le miroir reçoit la variante tolérante : pendant la
  // recopie, une entrée peut ne pas encore y être. Les écritures en file
  // d'attente (`{ async: true }`) ne sont pas prises en charge : l'option est
  // ignorée et l'écriture reste transactionnelle.

  override async _insert(
    ctx: WriteCtx,
    namespace: NamespaceOf<T>,
    key: T["Key"],
    id: GenericId<T["TableName"]>,
    summand?: number,
  ): Promise<void> {
    await super._insert(ctx, namespace, key, id, summand)
    await this.mirror?._insertIfDoesNotExist(ctx, namespace, key, id, summand)
  }

  override async _delete(
    ctx: WriteCtx,
    namespace: NamespaceOf<T>,
    key: T["Key"],
    id: GenericId<T["TableName"]>,
  ): Promise<void> {
    await super._delete(ctx, namespace, key, id)
    await this.mirror?._deleteIfExists(ctx, namespace, key, id)
  }

  override async _deleteIfExists(
    ctx: WriteCtx,
    namespace: NamespaceOf<T>,
    key: T["Key"],
    id: GenericId<T["TableName"]>,
  ): Promise<void> {
    await super._deleteIfExists(ctx, namespace, key, id)
    await this.mirror?._deleteIfExists(ctx, namespace, key, id)
  }

  override async _replace(
    ctx: WriteCtx,
    currentNamespace: NamespaceOf<T>,
    currentKey: T["Key"],
    newNamespace: NamespaceOf<T>,
    newKey: T["Key"],
    id: GenericId<T["TableName"]>,
    summand?: number,
  ): Promise<void> {
    await super._replace(ctx, currentNamespace, currentKey, newNamespace, newKey, id, summand)
    await this.mirror?._replaceOrInsert(
      ctx, currentNamespace, currentKey, newNamespace, newKey, id, summand,
    )
  }

  // `_insertIfDoesNotExist` délègue à cette méthode dans la classe de base.
  override async _replaceOrInsert(
    ctx: WriteCtx,
    currentNamespace: NamespaceOf<T>,
    currentKey: T["Key"],
    newNamespace: NamespaceOf<T>,
    newKey: T["Key"],
    id: GenericId<T["TableName"]>,
    summand?: number,
  ): Promise<void> {
    await super._replaceOrInsert(
      ctx, currentNamespace, currentKey, newNamespace, newKey, id, summand,
    )
    await this.mirror?._replaceOrInsert(
      ctx, currentNamespace, currentKey, newNamespace, newKey, id, summand,
    )
  }

  override async clear(
    ctx: WriteCtx,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ...opts: any
  ): Promise<void> {
    await super.clear(ctx, ...opts)
    await this.mirror?.clear(ctx, ...opts)
  }
}
