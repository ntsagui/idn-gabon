// Lecteur V3 issu de GABON_DIPLOMATIE, packages/shared/src/seal-qr (a5070d438).
/** FNV-1a 32 bits des octets donnés. */
function fnv1a(bytes: ArrayLike<number>, length: number): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < length; i++) {
		hash ^= bytes[i]!;
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

function toHex(bytes: ArrayLike<number>, from: number, to: number): string {
	let out = "";
	for (let i = from; i < to; i++) out += bytes[i]!.toString(16).padStart(2, "0");
	return out;
}

/** UUID complet à partir de ses 12 premiers octets. */
export function compactTokenFromBytes(head: ArrayLike<number>): string {
	const bytes = new Uint8Array(16);
	for (let i = 0; i < 12; i++) bytes[i] = head[i]!;
	const tail = fnv1a(bytes, 12);
	bytes[12] = tail >>> 24;
	bytes[13] = (tail >>> 16) & 255;
	bytes[14] = (tail >>> 8) & 255;
	bytes[15] = tail & 255;
	return `${toHex(bytes, 0, 4)}-${toHex(bytes, 4, 6)}-${toHex(bytes, 6, 8)}-${toHex(bytes, 8, 10)}-${toHex(bytes, 10, 16)}`;
}

/** Les 12 premiers octets d'un jeton compact, ou `null` s'il ne l'est pas. */
export function compactTokenHead(token: string): Uint8Array | null {
	const hex = token.replaceAll("-", "").toLowerCase();
	if (!/^[0-9a-f]{32}$/.test(hex)) return null;
	const head = new Uint8Array(12);
	for (let i = 0; i < 12; i++) head[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
	return compactTokenFromBytes(head) === token.toLowerCase() ? head : null;
}

/**
 * Les références d'entreprise emploient le format UUID personnalisé (v8).
 * Leur version ne donne aucun droit et ne vaut jamais preuve de signature.
 * Le lecteur historique reconstitue exactement les mêmes douze octets.
 */
export function isCompanyVerificationToken(token: string): boolean {
	return token[14] === "8" && compactTokenHead(token) !== null;
}
