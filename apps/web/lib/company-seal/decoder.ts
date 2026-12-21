// Lecteur V3 issu de GABON_DIPLOMATIE, packages/shared/src/seal-qr (a5070d438).
/**
 * Lecteur du Code Anneaux dans une image (photo, capture caméra, scan).
 *
 * 1. Centre : chaque contour vote le long de sa normale ; les anneaux
 *    concentriques se croisent au centre.
 * 2. Échelle : profil radial comparé au gabarit des 9 anneaux ; puis, par
 *    secteur, ajustement d'une ellipse (prise de vue en biais).
 * 3. Orientation : corrélation avec le motif de l'anneau de synchronisation
 *    (image éventuellement en miroir).
 * 4. Lecture des 631 cases, seuil propre à chaque anneau (les anneaux gris
 *    sont plus clairs), puis Reed-Solomon.
 *
 * Accepte encre foncée sur fond clair et l'inverse. Tout reste sur l'appareil.
 */
import { ANNEAUX_SPECS, type AnneauxSpec, decodeSealCodeBits } from "./anneaux";

const TAU = Math.PI * 2;
const MAX_SIDE = 720;
/** Gabarit de lecture d'une version du code. */
interface Layout {
	spec: AnneauxSpec;
	/** Rayons de tous les anneaux (données puis synchronisation), en u. */
	radii: number[];
	/** Demi-pas entre anneaux : le blanc qui les sépare. */
	halfPitch: number;
	sync: number[];
	/** Écart radial des échantillons d'une case, en u. */
	probe: number;
	/** Secteurs de l'ajustement d'ellipse : assez larges pour plusieurs cases par anneau. */
	sectors: number;
}

const LAYOUTS: Layout[] = ANNEAUX_SPECS.map((spec) => ({
	spec,
	radii: spec.syncCells ? [...spec.dataRadii, spec.syncRadius] : [...spec.dataRadii],
	halfPitch: spec.syncCells
		? (spec.syncRadius - spec.dataRadii[0]!) / spec.dataRadii.length / 2
		: (spec.dataRadii[spec.dataRadii.length - 1]! - spec.dataRadii[0]!) / (spec.dataRadii.length - 1) / 2,
	sync: Array.from(spec.syncPattern, (c) => (c === "1" ? 1 : -1)),
	probe: spec.stroke * 0.25,
	sectors:
		spec.layout === "cuts"
			? 24
			: Math.max(12, Math.min(36, Math.round(spec.dataCells[0]! * 0.62) - (spec.stroke > 1 ? 13 : 0))),
}));

interface Gray {
	width: number;
	height: number;
	data: Float32Array;
}

/** Niveaux de gris, réduits à MAX_SIDE pixels de côté au plus. */
function toGray(pixels: ArrayLike<number>, width: number, height: number, channels: number): Gray {
	const factor = Math.max(1, Math.ceil(Math.max(width, height) / MAX_SIDE));
	const w = Math.floor(width / factor);
	const h = Math.floor(height / factor);
	const data = new Float32Array(w * h);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			let sum = 0;
			for (let dy = 0; dy < factor; dy++) {
				let index = ((y * factor + dy) * width + x * factor) * channels;
				for (let dx = 0; dx < factor; dx++, index += channels) {
					sum +=
						channels >= 3
							? 0.299 * pixels[index]! + 0.587 * pixels[index + 1]! + 0.114 * pixels[index + 2]!
							: pixels[index]!;
				}
			}
			data[y * w + x] = sum / (factor * factor);
		}
	}
	return { width: w, height: h, data };
}

function boxBlur(src: Gray, radius: number): Float32Array {
	const { width: w, height: h, data } = src;
	const integral = new Float64Array((w + 1) * (h + 1));
	for (let y = 0; y < h; y++) {
		let row = 0;
		for (let x = 0; x < w; x++) {
			row += data[y * w + x]!;
			integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1]! + row;
		}
	}
	const out = new Float32Array(w * h);
	for (let y = 0; y < h; y++) {
		const y0 = Math.max(0, y - radius);
		const y1 = Math.min(h, y + radius + 1);
		for (let x = 0; x < w; x++) {
			const x0 = Math.max(0, x - radius);
			const x1 = Math.min(w, x + radius + 1);
			const sum =
				integral[y1 * (w + 1) + x1]! -
				integral[y0 * (w + 1) + x1]! -
				integral[y1 * (w + 1) + x0]! +
				integral[y0 * (w + 1) + x0]!;
			out[y * w + x] = sum / ((y1 - y0) * (x1 - x0));
		}
	}
	return out;
}

/**
 * « Encre » de chaque pixel : écart au niveau du papier. Ce niveau est relevé
 * par blocs (centile haut, ou bas si l'image est inversée) puis interpolé :
 * une moyenne locale serait faussée par des anneaux très encrés, et un tiret
 * gris passerait pour du blanc. L'éclairage inégal reste compensé.
 */
function inkMap(gray: Gray, inverted: boolean): Gray {
	const { width: w, height: h, data: source } = gray;
	const cell = Math.max(16, Math.round(Math.max(w, h) / 14));
	const columns = Math.ceil(w / cell);
	const rows = Math.ceil(h / cell);
	const levels = new Float32Array((columns + 1) * (rows + 1));
	const blockLevel = (col: number, row: number) => {
		const values: number[] = [];
		const x0 = Math.max(0, Math.round((col - 0.75) * cell));
		const x1 = Math.min(w, Math.round((col + 0.75) * cell));
		const y0 = Math.max(0, Math.round((row - 0.75) * cell));
		const y1 = Math.min(h, Math.round((row + 0.75) * cell));
		for (let y = y0; y < y1; y += 2) {
			for (let x = x0; x < x1; x += 2) values.push(source[y * w + x]!);
		}
		if (values.length === 0) return inverted ? 0 : 255;
		values.sort((a, b) => a - b);
		return values[Math.floor(values.length * (inverted ? 0.08 : 0.92))]!;
	};
	for (let row = 0; row <= rows; row++) {
		for (let col = 0; col <= columns; col++) levels[row * (columns + 1) + col] = blockLevel(col, row);
	}
	const data = new Float32Array(source.length);
	for (let y = 0; y < h; y++) {
		const fy = y / cell;
		const row = Math.min(rows - 1, Math.floor(fy));
		const ty = fy - row;
		for (let x = 0; x < w; x++) {
			const fx = x / cell;
			const col = Math.min(columns - 1, Math.floor(fx));
			const tx = fx - col;
			const i = row * (columns + 1) + col;
			const level =
				levels[i]! * (1 - tx) * (1 - ty) +
				levels[i + 1]! * tx * (1 - ty) +
				levels[i + columns + 1]! * (1 - tx) * ty +
				levels[i + columns + 2]! * tx * ty;
			const delta = inverted ? source[y * w + x]! - level : level - source[y * w + x]!;
			data[y * w + x] = delta > 0 ? delta : 0;
		}
	}
	return { width: w, height: h, data };
}

function sample(map: Gray, x: number, y: number): number {
	const { width: w, height: h, data } = map;
	if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 0;
	const x0 = Math.floor(x);
	const y0 = Math.floor(y);
	const fx = x - x0;
	const fy = y - y0;
	const i = y0 * w + x0;
	return (
		data[i]! * (1 - fx) * (1 - fy) +
		data[i + 1]! * fx * (1 - fy) +
		data[i + w]! * (1 - fx) * fy +
		data[i + w + 1]! * fx * fy
	);
}

/** Centres probables : intersections des normales aux contours. */
function centerCandidates(gray: Gray, limit: number): Array<[number, number]> {
	const { width: w, height: h } = gray;
	const smooth = boxBlur(gray, 1);
	const magnitudes = new Float32Array(w * h);
	const gxs = new Float32Array(w * h);
	const gys = new Float32Array(w * h);
	let total = 0;
	for (let y = 1; y < h - 1; y++) {
		for (let x = 1; x < w - 1; x++) {
			const i = y * w + x;
			const gx =
				smooth[i - w + 1]! + 2 * smooth[i + 1]! + smooth[i + w + 1]! - smooth[i - w - 1]! - 2 * smooth[i - 1]! - smooth[i + w - 1]!;
			const gy =
				smooth[i + w - 1]! + 2 * smooth[i + w]! + smooth[i + w + 1]! - smooth[i - w - 1]! - 2 * smooth[i - w]! - smooth[i - w + 1]!;
			const m = Math.sqrt(gx * gx + gy * gy);
			magnitudes[i] = m;
			gxs[i] = gx;
			gys[i] = gy;
			total += m;
		}
	}
	const threshold = (2.5 * total) / (w * h);
	const reach = Math.min(w, h) * 0.6;
	const votes = new Float32Array(w * h);
	const stride = w * h > 250_000 ? 2 : 1;
	for (let y = 1; y < h - 1; y += stride) {
		for (let x = 1; x < w - 1; x += stride) {
			const i = y * w + x;
			const m = magnitudes[i]!;
			if (m < threshold) continue;
			const ux = gxs[i]! / m;
			const uy = gys[i]! / m;
			for (const sign of [1, -1]) {
				for (let d = 4; d < reach; d += 1) {
					const vx = Math.round(x + sign * ux * d);
					const vy = Math.round(y + sign * uy * d);
					if (vx < 0 || vy < 0 || vx >= w || vy >= h) break;
					votes[vy * w + vx]! += 1;
				}
			}
		}
	}
	const blurred = boxBlur({ width: w, height: h, data: votes }, 2);
	const peaks: Array<[number, number, number]> = [];
	const spacing = Math.max(8, Math.min(w, h) / 12);
	for (let y = 2; y < h - 2; y++) {
		for (let x = 2; x < w - 2; x++) {
			const v = blurred[y * w + x]!;
			if (v <= 0) continue;
			if (peaks.length === limit && v <= peaks[peaks.length - 1]![2]) continue;
			if (peaks.some(([px, py]) => Math.abs(px - x) < spacing && Math.abs(py - y) < spacing && blurred[py * w + px]! >= v)) continue;
			for (let k = peaks.length - 1; k >= 0; k--) {
				if (Math.abs(peaks[k]![0] - x) < spacing && Math.abs(peaks[k]![1] - y) < spacing) peaks.splice(k, 1);
			}
			peaks.push([x, y, v]);
			peaks.sort((a, b) => b[2] - a[2]);
			if (peaks.length > limit) peaks.pop();
		}
	}
	return peaks.map(([x, y]) => [x, y]);
}

/** Profil radial moyen (pas de 0,5 px) sur un ensemble d'angles. */
function radialProfile(map: Gray, cx: number, cy: number, angles: number[], maxRadius: number): Float32Array {
	const steps = Math.ceil(maxRadius * 2);
	const profile = new Float32Array(steps);
	const dirs = angles.map((a) => [Math.sin(a), -Math.cos(a)] as const);
	for (let s = 0; s < steps; s++) {
		const r = s / 2;
		let sum = 0;
		for (const [dx, dy] of dirs) sum += sample(map, cx + dx * r, cy + dy * r);
		profile[s] = sum / dirs.length;
	}
	return profile;
}

function profileAt(profile: Float32Array, radius: number): number {
	const s = radius * 2;
	const i = Math.floor(s);
	if (i < 0 || i >= profile.length - 1) return 0;
	return profile[i]! * (1 - (s - i)) + profile[i + 1]! * (s - i);
}

/** Adéquation du profil au gabarit des anneaux pour une échelle (px par u). */
function ringScore(profile: Float32Array, scale: number, layout: Layout): number {
	let score = 0;
	for (const radius of layout.radii) {
		const on = profileAt(profile, radius * scale);
		const off =
			(profileAt(profile, (radius - layout.halfPitch) * scale) + profileAt(profile, (radius + layout.halfPitch) * scale)) / 2;
		score += on - off;
	}
	return score;
}

function bestScale(profile: Float32Array, from: number, to: number, layout: Layout): { scale: number; score: number } {
	let best = { scale: from, score: -Infinity };
	for (let scale = from; scale <= to; scale *= 1.004) {
		const score = ringScore(profile, scale, layout);
		if (score > best.score) best = { scale, score };
	}
	return best;
}

function anglesBetween(from: number, to: number, count: number): number[] {
	return Array.from({ length: count }, (_, i) => from + ((to - from) * (i + 0.5)) / count);
}

/**
 * Pose du code dans l'image : centre et matrice 2×2 (symétrique) qui envoie
 * le plan du code (u) vers l'image (px) — échelle et ellipse d'une vue en
 * biais. La rotation du code est trouvée ensuite par la synchronisation.
 */
interface Pose {
	cx: number;
	cy: number;
	t: [number, number, number, number];
}

function project(pose: Pose, radius: number, angle: number): [number, number] {
	const u = radius * Math.sin(angle);
	const v = -radius * Math.cos(angle);
	const [a, b, c, d] = pose.t;
	return [pose.cx + a * u + b * v, pose.cy + c * u + d * v];
}

/** Netteté des anneaux pour une pose (encre sur les anneaux moins entre eux). */
function poseScore(map: Gray, pose: Pose, angles: number[], layout: Layout): number {
	let score = 0;
	for (const radius of layout.radii) {
		for (const angle of angles) {
			const [x, y] = project(pose, radius, angle);
			const [xi, yi] = project(pose, radius - layout.halfPitch, angle);
			const [xo, yo] = project(pose, radius + layout.halfPitch, angle);
			score += sample(map, x, y) - (sample(map, xi, yi) + sample(map, xo, yo)) / 2;
		}
	}
	return score;
}

/** Moindres carrés par élimination de Gauss. */
function solve(rows: number[][], values: number[]): number[] | null {
	const n = rows[0]!.length;
	const a = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
	rows.forEach((row, k) => {
		for (let i = 0; i < n; i++) {
			for (let j = 0; j < n; j++) a[i]![j]! += row[i]! * row[j]!;
			a[i]![n]! += row[i]! * values[k]!;
		}
	});
	for (let col = 0; col < n; col++) {
		let pivot = col;
		for (let r = col + 1; r < n; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) pivot = r;
		if (Math.abs(a[pivot]![col]!) < 1e-12) return null;
		[a[col], a[pivot]] = [a[pivot]!, a[col]!];
		for (let r = 0; r < n; r++) {
			if (r === col) continue;
			const f = a[r]![col]! / a[col]![col]!;
			for (let c = col; c <= n; c++) a[r]![c]! -= f * a[col]![c]!;
		}
	}
	return a.map((row, i) => row[n]! / row[i]!);
}

/**
 * Centre et ellipse d'un coup : dans chaque secteur, position des 9 anneaux
 * le long du rayon (gabarit ρ = s·R + o), puis ajustement de
 * (p − C)ᵀ Q (p − C) = R² (moindres carrés linéaires en Q, QC et CᵀQC).
 */
function fitConic(map: Gray, cx0: number, cy0: number, scale: number, layout: Layout): Pose | null {
	const sectors = layout.sectors;
	const points: Array<{ x: number; y: number; r2: number; sector: number }> = [];
	for (let sct = 0; sct < sectors; sct++) {
		const angles = anglesBetween((sct * TAU) / sectors, ((sct + 1) * TAU) / sectors, 8);
		const profile = radialProfile(map, cx0, cy0, angles, 30 * scale * 1.5);
		const templateScore = (s: number, o: number) => {
			let score = 0;
			for (const radius of layout.radii) {
				const rho = s * radius + o;
				const gap = layout.halfPitch * s;
				score += profileAt(profile, rho) - (profileAt(profile, rho - gap) + profileAt(profile, rho + gap)) / 2;
			}
			return score;
		};
		// Grossier puis fin autour du meilleur.
		let best = { s: scale, o: 0, score: -Infinity };
		const oStep = Math.max(0.5, scale * 0.15);
		for (let s = scale * 0.6; s <= scale * 1.4; s *= 1.012) {
			for (let o = -5 * scale; o <= 5 * scale; o += oStep) {
				const score = templateScore(s, o);
				if (score > best.score) best = { s, o, score };
			}
		}
		const coarseBest = best;
		for (let i = -6; i <= 6; i++) {
			for (let j = -6; j <= 6; j++) {
				const s = coarseBest.s * (1 + i * 0.002);
				const o = coarseBest.o + (j * oStep) / 6;
				const score = templateScore(s, o);
				if (score > best.score) best = { s, o, score };
			}
		}
		const psi = ((sct + 0.5) * TAU) / sectors;
		const dx = Math.sin(psi);
		const dy = -Math.cos(psi);
		for (const radius of layout.radii) {
			const rho = best.s * radius + best.o;
			points.push({ x: dx * rho, y: dy * rho, r2: radius * radius, sector: sct });
		}
	}
	const fit = (subset: typeof points) =>
		solve(
			subset.map((p) => [p.x * p.x, 2 * p.x * p.y, p.y * p.y, -2 * p.x, -2 * p.y, 1]),
			subset.map((p) => p.r2),
		);
	let coefficients = fit(points);
	if (!coefficients) return null;
	// Une passe robuste : secteurs aberrants (reflet, masque, bord) écartés.
	const sectorError = new Array<number>(sectors).fill(0);
	for (const p of points) {
		const [q11, q12, q22, g1, g2, h] = coefficients;
		const value = q11! * p.x * p.x + 2 * q12! * p.x * p.y + q22! * p.y * p.y - 2 * g1! * p.x - 2 * g2! * p.y + h!;
		sectorError[p.sector]! += Math.abs(value - p.r2) / p.r2;
	}
	const sorted = [...sectorError].sort((a, b) => a - b);
	const limit = sorted[Math.floor(sectors / 2)]! * 2.5 + 1e-9;
	const kept = points.filter((p) => sectorError[p.sector]! <= limit);
	if (kept.length >= 12 * layout.radii.length) coefficients = fit(kept) ?? coefficients;
	const [q11, q12, q22, g1, g2] = coefficients;
	const det = q11! * q22! - q12! * q12!;
	if (!(det > 0) || !(q11! > 0)) return null;
	const cx = cx0 + (q22! * g1! - q12! * g2!) / det;
	const cy = cy0 + (q11! * g2! - q12! * g1!) / det;
	const trace = q11! + q22!;
	const disc = Math.sqrt(Math.max(0, (trace * trace) / 4 - det));
	const l1 = trace / 2 + disc;
	const l2 = trace / 2 - disc;
	if (!(l2 > 0)) return null;
	let ex = q12!;
	let ey = l1 - q11!;
	if (Math.abs(ex) + Math.abs(ey) < 1e-12) {
		ex = 1;
		ey = 0;
	}
	const norm = Math.hypot(ex, ey);
	ex /= norm;
	ey /= norm;
	const s1 = 1 / Math.sqrt(l1);
	const s2 = 1 / Math.sqrt(l2);
	return {
		cx,
		cy,
		t: [s1 * ex * ex + s2 * ey * ey, (s1 - s2) * ex * ey, (s1 - s2) * ex * ey, s1 * ey * ey + s2 * ex * ex],
	};
}

function refineCenter(map: Gray, pose: Pose, step: number, angles: number[], layout: Layout, reach = 2): Pose {
	let best = { pose, score: poseScore(map, pose, angles, layout) };
	for (let dy = -reach; dy <= reach; dy++) {
		for (let dx = -reach; dx <= reach; dx++) {
			if (!dx && !dy) continue;
			const candidate = { ...pose, cx: pose.cx + dx * step, cy: pose.cy + dy * step };
			const score = poseScore(map, candidate, angles, layout);
			if (score > best.score) best = { pose: candidate, score };
		}
	}
	return best.pose;
}

/** Échelle d'ensemble affinée (± 6 %) sur la netteté des anneaux. */
function refineScale(map: Gray, pose: Pose, angles: number[], layout: Layout): Pose {
	let best = { pose, score: poseScore(map, pose, angles, layout) };
	for (let factor = 0.94; factor <= 1.0601; factor += 0.004) {
		if (Math.abs(factor - 1) < 1e-9) continue;
		const candidate: Pose = { ...pose, t: pose.t.map((v) => v * factor) as Pose["t"] };
		const score = poseScore(map, candidate, angles, layout);
		if (score > best.score) best = { pose: candidate, score };
	}
	return best.pose;
}

/** Centre affiné, échelle, puis ellipse. */
function estimatePose(map: Gray, cx0: number, cy0: number, layout: Layout): Pose | null {
	const maxRadius = Math.max(map.width, map.height) * 0.75;
	const coarse = anglesBetween(0, TAU, 72);
	const { scale } = bestScale(radialProfile(map, cx0, cy0, coarse, maxRadius), 3, maxRadius / 26.6, layout);
	const isotropic: Pose = { cx: cx0, cy: cy0, t: [scale, 0, 0, scale] };
	// Le vote peut tomber à quelques u du centre (en biais, les normales d'une
	// ellipse ne passent pas par son centre) : deux ajustements de conique.
	let conic: Pose | null = isotropic;
	for (let pass = 0; pass < 2 && conic; pass++) {
		const size = Math.sqrt(Math.abs(conic.t[0] * conic.t[3] - conic.t[1] * conic.t[2]));
		conic = fitConic(map, conic.cx, conic.cy, size, layout);
	}
	// Avec peu d'anneaux, une conique peut confondre deux anneaux voisins :
	// on affine aussi depuis le cercle autour du centre voté et on garde la
	// pose la plus nette.
	let best: { pose: Pose; score: number } | null = null;
	for (const start of conic ? [conic, isotropic] : [isotropic]) {
		const size = Math.sqrt(Math.abs(start.t[0] * start.t[3] - start.t[1] * start.t[2]));
		let pose = refineCenter(map, start, Math.max(0.3, size * 0.15), coarse, layout);
		pose = refineScale(map, pose, coarse, layout);
		pose = refineCenter(map, pose, Math.max(0.25, size * 0.06), coarse, layout);
		const score = poseScore(map, pose, coarse, layout);
		if (!best || score > best.score) best = { pose, score };
	}
	return best?.pose ?? null;
}

/** Encre moyenne d'une case (petite grille autour de son centre, plan du code). */
function cellInk(map: Gray, pose: Pose, radius: number, angle: number, angularHalf: number, probe: number): number {
	let sum = 0;
	for (const da of [-angularHalf, 0, angularHalf]) {
		for (const dr of [-probe, 0, probe]) {
			const [x, y] = project(pose, radius + dr, angle + da);
			sum += sample(map, x, y);
		}
	}
	return sum / 9;
}

/** Seuil d'Otsu sur des valeurs réelles. */
function otsu(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const n = sorted.length;
	const prefix = [0];
	for (const v of sorted) prefix.push(prefix[prefix.length - 1]! + v);
	let best = { t: (sorted[0]! + sorted[n - 1]!) / 2, score: -1 };
	for (let i = 1; i < n; i++) {
		const w0 = i / n;
		const w1 = 1 - w0;
		const m0 = prefix[i]! / i;
		const m1 = (prefix[n]! - prefix[i]!) / (n - i);
		const score = w0 * w1 * (m0 - m1) * (m0 - m1);
		if (score > best.score) best = { t: (sorted[i - 1]! + sorted[i]!) / 2, score };
	}
	return best.t;
}

/** Orientation : décalage angulaire et sens (miroir) qui collent au motif de synchronisation. */
function findRotation(map: Gray, pose: Pose, layout: Layout): Array<{ offset: number; direction: number; score: number }> {
	const cells = layout.spec.syncCells;
	const radius = layout.spec.syncRadius;
	const oversample = 20;
	const step = TAU / cells;
	const profile = new Float32Array(cells * oversample);
	for (let i = 0; i < profile.length; i++) {
		profile[i] = cellInk(map, pose, radius, (i * TAU) / profile.length, step * 0.15, layout.probe);
	}
	const mean = profile.reduce((s, v) => s + v, 0) / profile.length;
	const results: Array<{ offset: number; direction: number; score: number }> = [];
	for (const direction of [1, -1]) {
		for (let shift = 0; shift < profile.length; shift++) {
			let score = 0;
			for (let c = 0; c < cells; c++) {
				const position = direction * (c * oversample + oversample / 2) + shift;
				const index = ((position % profile.length) + profile.length) % profile.length;
				score += layout.sync[c]! * (profile[index]! - mean);
			}
			results.push({ offset: (shift * TAU) / profile.length, direction, score });
		}
	}
	results.sort((a, b) => b.score - a.score);
	// Trois pics distincts (au moins une demi-case d'écart).
	const peaks: typeof results = [];
	for (const result of results) {
		if (peaks.length === 3) break;
		const distinct = peaks.every((peak) => {
			if (peak.direction !== result.direction) return true;
			const gap = Math.abs(peak.offset - result.offset) % TAU;
			return Math.min(gap, TAU - gap) > step / 2;
		});
		if (distinct) peaks.push(result);
	}
	return peaks;
}

function readRings(map: Gray, pose: Pose, offset: number, direction: number, layout: Layout): number[][] {
	const { spec } = layout;
	return spec.dataCells.map((cells, k) => {
		const radius = spec.dataRadii[k]!;
		const step = TAU / cells;
		const values = Array.from({ length: cells }, (_, i) =>
			cellInk(map, pose, radius, offset + direction * (i + 0.5 + spec.phases[k]!) * step, step * 0.18, layout.probe),
		);
		const threshold = otsu(values);
		return values.map((v) => (v > threshold ? 1 : 0));
	});
}

/**
 * Orientation d'un code à coupures : le milieu de chaque case est toujours
 * encré et les blancs ne tombent que sur les frontières. Ce double critère
 * n'est vrai qu'au bon angle, les anneaux ayant des nombres de cases différents.
 */
function findCutRotation(map: Gray, pose: Pose, layout: Layout): Array<{ offset: number; direction: number; score: number }> {
	const { spec } = layout;
	const bins = 1440;
	const profiles = spec.dataRadii.map((radius) => {
		const values = new Float32Array(bins);
		for (let i = 0; i < bins; i++) values[i] = cellInk(map, pose, radius, (i * TAU) / bins, 0, layout.probe);
		const sorted = [...values].sort((a, b) => a - b);
		const top = sorted[Math.floor(bins * 0.95)]! || 1;
		return values.map((v) => Math.min(1, v / top));
	});
	const wrap = (value: number) => ((Math.round(value) % bins) + bins) % bins;
	const results: Array<{ shift: number; direction: number; score: number }> = [];
	for (const direction of [1, -1]) {
		const raw = new Float32Array(bins);
		for (let shift = 0; shift < bins; shift++) {
			let score = 0;
			spec.dataCells.forEach((cells, k) => {
				const step = bins / cells;
				const profile = profiles[k]!;
				const phase = spec.phases[k]!;
				for (let i = 0; i < cells; i++) {
					score += profile[wrap(shift + direction * (i + 0.5 + phase) * step)]!;
					score -= profile[wrap(shift + direction * (i + phase) * step)]!;
				}
			});
			raw[shift] = score;
		}
		// Les blancs ont un fond plat : le score forme un plateau. Le lissage
		// vise son centre, sinon on lit les frontières au ras de l'encre.
		const half = 6;
		let sum = 0;
		for (let i = -half; i <= half; i++) sum += raw[(i + bins) % bins]!;
		for (let shift = 0; shift < bins; shift++) {
			results.push({ shift, direction, score: sum / (2 * half + 1) });
			sum += raw[(shift + half + 1) % bins]! - raw[(shift - half + bins) % bins]!;
		}
	}
	results.sort((a, b) => b.score - a.score);
	const peaks: typeof results = [];
	for (const result of results) {
		if (peaks.length === 5) break;
		const distinct = peaks.every((peak) => {
			if (peak.direction !== result.direction) return true;
			const gap = Math.abs(peak.shift - result.shift);
			return Math.min(gap, bins - gap) >= 10;
		});
		if (distinct) peaks.push(result);
	}
	return peaks.map(({ shift, direction, score }) => ({ offset: (shift * TAU) / bins, direction, score }));
}

/** Coupures lues sur chaque anneau (1 = blanc à la frontière). */
function readCuts(map: Gray, pose: Pose, offset: number, direction: number, layout: Layout, fixedShare: number | null): number[][] {
	const { spec } = layout;
	return spec.dataCells.map((cells, k) => {
		const radius = spec.dataRadii[k]!;
		const step = TAU / cells;
		const values = Array.from({ length: cells }, (_, j) =>
			cellInk(map, pose, radius, offset + direction * (j + spec.phases[k]!) * step, 0.15 / radius, layout.probe),
		);
		const sorted = [...values].sort((a, b) => a - b);
		const threshold = fixedShare === null ? otsu(values) : sorted[Math.floor(cells * 0.9)]! * fixedShare;
		return values.map((v) => (v < threshold ? 1 : 0));
	});
}

function attempt(map: Gray, cx: number, cy: number): string | null {
	// Version imprimée d'abord, puis les plus anciennes.
	for (const layout of LAYOUTS) {
		const pose = estimatePose(map, cx, cy, layout);
		if (!pose || Math.abs(pose.t[0] * pose.t[3] - pose.t[1] * pose.t[2]) < 4) continue;
		if (layout.spec.layout === "cuts") {
			for (const rotation of findCutRotation(map, pose, layout)) {
				for (const share of [null, 0.4]) {
					const rings = readCuts(map, pose, rotation.offset, rotation.direction, layout, share);
					const text = decodeSealCodeBits(rings, layout.spec);
					if (text) return text;
				}
			}
			continue;
		}
		for (const rotation of findRotation(map, pose, layout)) {
			const text = decodeSealCodeBits(readRings(map, pose, rotation.offset, rotation.direction, layout), layout.spec);
			if (text) return text;
		}
	}
	return null;
}

/** Lit les codes d'une image déjà réduite ; renvoie aussi les centres essayés. */
function decodeGray(gray: Gray, limit: number): { texts: string[]; centers: Array<[number, number]> } {
	const centers = centerCandidates(gray, limit);
	const texts: string[] = [];
	for (const inverted of [false, true]) {
		const map = inkMap(gray, inverted);
		for (const [cx, cy] of centers) {
			const text = attempt(map, cx, cy);
			if (text && !texts.includes(text)) texts.push(text);
		}
		if (texts.length > 0) break;
	}
	return { texts, centers };
}

/** Recadrage (copie RVBA) d'une région de l'image d'origine. */
function crop(pixels: ArrayLike<number>, width: number, height: number, channels: number, x0: number, y0: number, side: number) {
	const left = Math.max(0, Math.min(width - side, Math.round(x0)));
	const top = Math.max(0, Math.min(height - side, Math.round(y0)));
	const w = Math.min(side, width);
	const h = Math.min(side, height);
	const out = new Uint8ClampedArray(w * h * channels);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w * channels; x++) out[y * w * channels + x] = pixels[((top + y) * width + left) * channels + x]!;
	}
	return { data: out, width: w, height: h };
}

/**
 * Cherche et lit tous les Codes Anneaux d'une image (une attestation porte
 * son code et ceux des cartes). `pixels` : RVBA (`ImageData`), RVB ou niveaux
 * de gris selon `channels`. Un petit code dans une grande photo est relu à
 * pleine résolution autour de chaque centre probable.
 */
export function decodeSealCodes(pixels: ArrayLike<number>, width: number, height: number, channels = 4): string[] {
	if (width < 32 || height < 32) return [];
	const gray = toGray(pixels, width, height, channels);
	const { texts, centers } = decodeGray(gray, 6);
	const factor = width / gray.width;
	if (factor > 1.5) {
		// Recadrage à pleine résolution (pas de nouvelle réduction) : un code
		// de 24 mm sur une page photographiée y retrouve assez de pixels.
		const side = Math.min(MAX_SIDE, width, height);
		for (const [cx, cy] of centers) {
			const region = crop(pixels, width, height, channels, cx * factor - side / 2, cy * factor - side / 2, side);
			for (const text of decodeGray(toGray(region.data, region.width, region.height, channels), 2).texts) {
				if (!texts.includes(text)) texts.push(text);
			}
		}
	}
	return texts;
}

/** Premier Code Anneaux lu dans l'image, ou `null`. */
export function decodeSealCode(pixels: ArrayLike<number>, width: number, height: number, channels = 4): string | null {
	return decodeSealCodes(pixels, width, height, channels)[0] ?? null;
}
