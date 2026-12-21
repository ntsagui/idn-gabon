// Lecteur V3 issu de GABON_DIPLOMATIE, packages/shared/src/seal-qr (a5070d438).
/**
 * Reed-Solomon sur GF(256) (polynôme 0x11D, racines α^0 … α^(n-1)) pour le
 * Code Anneaux : 32 octets de correction, soit 16 octets abîmés corrigés.
 * Encodage systématique ; décodage Berlekamp-Massey + Chien + Forney.
 */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
	let x = 1;
	for (let i = 0; i < 255; i++) {
		EXP[i] = x;
		LOG[x] = i;
		x <<= 1;
		if (x & 0x100) x ^= 0x11d;
	}
	for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
}

function mul(a: number, b: number): number {
	return a === 0 || b === 0 ? 0 : EXP[LOG[a]! + LOG[b]!]!;
}

function div(a: number, b: number): number {
	if (b === 0) throw new Error("Reed-Solomon : division par zéro");
	return a === 0 ? 0 : EXP[(LOG[a]! + 255 - LOG[b]!) % 255]!;
}

/** Polynômes : coefficient de plus haut degré en premier. */
function polyMul(p: number[], q: number[]): number[] {
	const out = new Array<number>(p.length + q.length - 1).fill(0);
	for (let i = 0; i < p.length; i++) {
		for (let j = 0; j < q.length; j++) out[i + j]! ^= mul(p[i]!, q[j]!);
	}
	return out;
}

function polyEval(p: number[], x: number): number {
	let y = p[0]!;
	for (let i = 1; i < p.length; i++) y = mul(y, x) ^ p[i]!;
	return y;
}

const generators = new Map<number, number[]>();
function generator(parity: number): number[] {
	let g = generators.get(parity);
	if (!g) {
		g = [1];
		for (let i = 0; i < parity; i++) g = polyMul(g, [1, EXP[i]!]);
		generators.set(parity, g);
	}
	return g;
}

/** Ajoute `parity` octets de correction aux données. */
export function rsEncode(data: Uint8Array, parity: number): Uint8Array {
	const g = generator(parity);
	const remainder = new Array<number>(parity).fill(0);
	for (const byte of data) {
		const factor = byte ^ remainder[0]!;
		remainder.shift();
		remainder.push(0);
		if (factor !== 0) {
			for (let j = 0; j < parity; j++) remainder[j]! ^= mul(g[j + 1]!, factor);
		}
	}
	const out = new Uint8Array(data.length + parity);
	out.set(data);
	out.set(remainder, data.length);
	return out;
}

/**
 * Corrige le mot de code (données + `parity` octets). Renvoie les données
 * corrigées, ou `null` au-delà de la capacité (parity / 2 octets).
 */
export function rsDecode(received: Uint8Array, parity: number): Uint8Array | null {
	const n = received.length;
	const codeword = Array.from(received);
	const syndromes = new Array<number>(parity);
	let clean = true;
	for (let i = 0; i < parity; i++) {
		syndromes[i] = polyEval(codeword, EXP[i]!);
		if (syndromes[i] !== 0) clean = false;
	}
	if (clean) return received.slice(0, n - parity);

	// Berlekamp-Massey : polynôme localisateur (coefficient de degré 0 en tête).
	let sigma = [1];
	let previous = [1];
	let errors = 0;
	let shift = 1;
	let lastDiscrepancy = 1;
	for (let k = 0; k < parity; k++) {
		let discrepancy = syndromes[k]!;
		for (let i = 1; i <= errors; i++) discrepancy ^= mul(sigma[i] ?? 0, syndromes[k - i]!);
		if (discrepancy === 0) {
			shift++;
			continue;
		}
		const scale = div(discrepancy, lastDiscrepancy);
		const candidate = sigma.slice();
		const needed = previous.length + shift;
		while (candidate.length < needed) candidate.push(0);
		for (let i = 0; i < previous.length; i++) candidate[i + shift]! ^= mul(scale, previous[i]!);
		if (2 * errors <= k) {
			previous = sigma;
			errors = k + 1 - errors;
			lastDiscrepancy = discrepancy;
			shift = 1;
		} else {
			shift++;
		}
		sigma = candidate;
	}
	while (sigma.length > 1 && sigma[sigma.length - 1] === 0) sigma.pop();
	const degree = sigma.length - 1;
	if (degree === 0 || degree * 2 > parity) return null;

	// Chien : positions dont l'inverse annule sigma.
	const positions: number[] = [];
	for (let i = 0; i < n; i++) {
		const xInv = EXP[(255 - (n - 1 - i)) % 255]!;
		let value = 0;
		for (let j = degree; j >= 0; j--) value = mul(value, xInv) ^ sigma[j]!;
		if (value === 0) positions.push(i);
	}
	if (positions.length !== degree) return null;

	// Forney : omega = S(x)·sigma(x) mod x^parity.
	const omega = new Array<number>(parity).fill(0);
	for (let i = 0; i < parity; i++) {
		for (let j = 0; j <= Math.min(i, degree); j++) omega[i]! ^= mul(sigma[j]!, syndromes[i - j]!);
	}
	for (const position of positions) {
		const power = n - 1 - position;
		const x = EXP[power]!;
		const xInv = EXP[(255 - power) % 255]!;
		let numerator = 0;
		for (let i = parity - 1; i >= 0; i--) numerator = mul(numerator, xInv) ^ omega[i]!;
		let denominator = 0;
		for (let j = 1; j <= degree; j += 2) {
			denominator ^= mul(sigma[j]!, EXP[((255 - power) * (j - 1)) % 255]!);
		}
		if (denominator === 0) return null;
		codeword[position]! ^= mul(x, div(numerator, denominator));
	}
	const corrected = Uint8Array.from(codeword);
	for (let i = 0; i < parity; i++) if (polyEval(codeword, EXP[i]!) !== 0) return null;
	return corrected.slice(0, n - parity);
}
