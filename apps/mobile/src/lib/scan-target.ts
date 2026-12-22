import { actCodeFromScan } from './official-act';

/**
 * Ce que contient un QR lu par le scanner de l'app :
 * - `act`          : acte officiel de l'administration (URL `…/verifier/<code>` ou code seul) ;
 * - `document`     : référence d’un sceau à contrôler sur le registre public ;
 * - `cross-device` : connexion d'un autre appareil à approuver (`idn:cross-device:<code>`) ;
 * - `presentation` : carte d'identité IDN d'un tiers (`idn:p1:…`), vérifiable par un agent seulement ;
 * - `unknown`      : tout le reste, jamais ouvert ni suivi.
 */
export type ScanTarget =
  | { kind: 'act'; code: string }
  | { kind: 'cross-device'; code: string }
  | { kind: 'document'; token: string; demarche?: true }
  | { kind: 'presentation' }
  | { kind: 'unknown' };

const CROSS_DEVICE_PREFIX = 'idn:cross-device:';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const DOCUMENT_URL = /^(?:https:\/\/(?:www\.)?(?:identite|consulat|diplomate)\.ga)?\/verify\/([a-z0-9_-]{4,128})\/?$/i;

export function documentReaderUrl(token?: string, demarche = false): string {
  // Reconstruire l’adresse depuis la référence, sans suivre le lien scanné.
  const base = 'https://identite.ga/verify';
  if (!token || !/^[a-zA-Z0-9_-]{4,128}$/.test(token)) return base;
  if (demarche && UUID.test(token)) return `https://demarche.ga/verify/${token}`;
  if (!UUID.test(token)) return `https://consulat.ga/verify/${token}`;
  return `${base}/${token.toLowerCase()}`;
}

export function classifyScan(raw: string): ScanTarget {
  const text = raw.trim();
  if (text.startsWith(CROSS_DEVICE_PREFIX)) {
    const code = text.slice(CROSS_DEVICE_PREFIX.length);
    return /^[A-Za-z0-9_-]{12,32}$/.test(code) ? { kind: 'cross-device', code } : { kind: 'unknown' };
  }
  if (text.startsWith('idn:p1:')) return { kind: 'presentation' };
  const token = text.startsWith('CONSULAT:DOC:1:') ? text.slice('CONSULAT:DOC:1:'.length) : text;
  if (UUID.test(token)) return { kind: 'document', token };
  const legacy = /^https:\/\/(?:www\.)?demarche\.ga\/verify\/([a-f0-9-]{36})\/?$/i.exec(text);
  if (legacy?.[1] && UUID.test(legacy[1])) return { kind: 'document', token: legacy[1], demarche: true };
  const link = DOCUMENT_URL.exec(text);
  if (link?.[1]) return { kind: 'document', token: link[1] };
  const act = actCodeFromScan(text);
  if (act) return { kind: 'act', code: act };
  return { kind: 'unknown' };
}

// Seuls les sceaux d’entreprise v8 sont traités directement par le lecteur IDN.
// Le registre valide la référence et la signature avant tout affichage.
export function embeddedReaderUrl(token?: string, demarche = false): string | null {
  const base = 'https://identite.ga/lecteur-mobile';
  if (!token) return base;
  if (demarche || !UUID.test(token) || token[14] !== '8') return null;
  return base + '?reference=' + token.toLowerCase();
}
