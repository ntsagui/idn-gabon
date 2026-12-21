// Lecteur V3 issu de GABON_DIPLOMATIE, packages/shared/src/seal-qr (a5070d438).
import { rsDecode } from "./reed-solomon"
import { compactTokenFromBytes } from "./token"
/** Géométrie et format d'une version du code (longueurs en u, rayon extérieur 26,6 u). */
export interface AnneauxSpec {
	version: number;
	outerRadius: number;
	sealRadius: number;
	/** Rayons des anneaux de données, de l'intérieur vers l'extérieur. */
	dataRadii: readonly number[];
	syncRadius: number;
	stroke: number;
	/** Retrait de chaque bout de tiret dans sa case (arc), bout rond compris. */
	inset: number;
	dataCells: readonly number[];
	syncCells: number;
	/** Anneaux de données gris (tiers central). */
	trimRings: readonly number[];
	/** Décalage de la case 0 de chaque anneau, en fraction de case (décor). */
	phases: readonly number[];
	/** Motif fixe de l'anneau de synchronisation, case 0 en haut. */
	syncPattern: string;
	parityBytes: number;
	/** Octets utiles au plus. */
	capacity: number;
	/**
	 * `cuts` : toutes les cases sont encrées, l'information est dans les
	 * coupures entre cases (une par frontière). Absent : cases pleines ou vides.
	 */
	layout?: "cuts";
	/** Retrait propre à chaque anneau (écarts progressifs) ; sinon `inset`. */
	ringInsets?: readonly number[];
}

/**
 * Version 3 — anneaux réguliers entièrement tracés, tirets de 1 à n cases,
 * noir et gris mélangés (modèle fourni par le propriétaire le 8/11/2026),
 * avec une signature propre : les blancs s'ouvrent du sceau vers
 * l'extérieur, entre anneaux (0,98 → 1,58 u) comme entre tirets
 * (0,80 → 1,28 u). Sceau et diamètre inchangés. 163 frontières de cases
 * portent 20 octets : 13 de données et 7 de correction (3 octets abîmés
 * corrigés), rangés par angle pour qu'une zone masquée reste groupée.
 */
export const ANNEAUX_V3: AnneauxSpec = {
	version: 3,
	layout: "cuts",
	outerRadius: 26.6,
	sealRadius: 12.98,
	dataRadii: [14.462, 16.966, 19.65, 22.534, 25.638],
	syncRadius: 0,
	stroke: 1.524,
	inset: 1.2,
	// Demi-trait + demi-blanc : blancs entre tirets de 0,80 à 1,28 u.
	ringInsets: [1.162, 1.222, 1.282, 1.342, 1.402],
	dataCells: [24, 28, 32, 37, 42],
	syncCells: 0,
	trimRings: [],
	phases: [0, 0.618, 0.236, 0.854, 0.472],
	syncPattern: "",
	parityBytes: 7,
	capacity: 12,
};

export const ANNEAUX_SPECS: readonly AnneauxSpec[] = [ANNEAUX_V3]
const MODE_DOCUMENT = 1;
function dataCellCount(spec: AnneauxSpec): number {
	return spec.dataCells.reduce((sum, value) => sum + value, 0);
}
/** Suite de blanchiment PN9 (x⁹ + x⁵ + 1), identique à l'encodage et à la lecture. */
function whitening(length: number): Uint8Array {
	const out = new Uint8Array(length);
	let state = 0x1ff;
	for (let i = 0; i < length; i++) {
		out[i] = state & 1;
		const bit = (state ^ (state >> 5)) & 1;
		state = (state >> 1) | (bit << 8);
	}
	return out;
}

function decodeCompact(block: Uint8Array): string | null {
	const mode = block[0]! >> 5;
	const length = block[0]! & 31;
	if (mode === MODE_DOCUMENT) {
		return length === 12 ? `CONSULAT:DOC:1:${compactTokenFromBytes(block.subarray(1, 13))}` : null;
	}
  return null
}
/** Frontières [anneau, indice] rangées par angle : un secteur masqué reste groupé. */
function cutOrder(spec: AnneauxSpec): Array<[number, number]> {
	const entries: Array<{ ring: number; index: number; angle: number }> = [];
	spec.dataCells.forEach((cells, ring) => {
		for (let index = 0; index < cells; index++) {
			const turn = (index + spec.phases[ring]!) / cells;
			entries.push({ ring, index, angle: turn - Math.floor(turn) });
		}
	});
	entries.sort((a, b) => a.angle - b.angle || a.ring - b.ring);
	return entries.map(({ ring, index }) => [ring, index]);
}

export function decodeSealCodeBits(rings: ArrayLike<number>[], spec: AnneauxSpec): string | null {
	const total = dataCellCount(spec);
	const mask = whitening(total);
	const codeword = new Uint8Array(13 + spec.parityBytes);
	for (let k = 0; k < spec.dataCells.length; k++) {
		if (rings[k]?.length !== spec.dataCells[k]) return null;
	}
	cutOrder(spec).forEach(([ring, index], i) => {
		const byte = i >> 3;
		if (byte >= codeword.length) return;
		codeword[byte]! |= (((rings[ring]![index] ? 1 : 0) ^ mask[i]!) & 1) << (7 - (i & 7));
	});
	const data = rsDecode(codeword, spec.parityBytes);
	return data ? decodeCompact(data) : null;
}
