import { describe, expect, it } from 'vitest';
import { classifyScan, documentReaderUrl, embeddedReaderUrl } from './scan-target';

describe('classifyScan', () => {
  it('reconnaît un acte officiel par son URL de vérification ou son code', () => {
    expect(classifyScan('https://identite.ga/verifier/ABCD-EFGH-JKMN')).toEqual({ kind: 'act', code: 'ABCDEFGHJKMN' });
    expect(classifyScan('abcdefghjkmn')).toEqual({ kind: 'act', code: 'ABCDEFGHJKMN' });
  });

  it('reconnaît une demande de connexion d’un autre appareil', () => {
    expect(classifyScan('idn:cross-device:Ab_cd-EF12345678')).toEqual({ kind: 'cross-device', code: 'Ab_cd-EF12345678' });
  });

  it('n’approuve pas une connexion dont le code est mal formé', () => {
    expect(classifyScan('idn:cross-device:court')).toEqual({ kind: 'unknown' });
  });

  it('signale la carte IDN d’un tiers sans tenter de la lire', () => {
    expect(classifyScan('idn:p1:eyJ2IjoxfQ.sig')).toEqual({ kind: 'presentation' });
  });

  it('ignore toute autre URL (aucune ouverture de lien arbitraire)', () => {
    expect(classifyScan('https://phishing.example/login')).toEqual({ kind: 'unknown' });
  });
});

describe('Sceaux de documents signés', () => {
  const token = '01020304-0506-8008-800a-0b0c08f40da3';
  const official = '0f8a2c7e-3b1d-4c55-9a0e-6d2f1b7c8e90';
  it.each([token, official])('dirige la référence %s vers le registre', (id) => {
    for (const raw of [id, 'CONSULAT:DOC:1:' + id, '/verify/' + id, 'https://consulat.ga/verify/' + id, 'https://identite.ga/verify/' + id]) {
      expect(classifyScan(raw)).toEqual({ kind: 'document', token: id });
    }
    expect(documentReaderUrl(id)).toBe('https://identite.ga/verify/' + id);
  });
  it('conserve le registre des anciens documents Démarche.ga', () => {
    const url = 'https://demarche.ga/verify/' + official;
    expect(classifyScan(url)).toEqual({ kind: 'document', token: official, demarche: true });
    expect(documentReaderUrl(official, true)).toBe(url);
    expect(classifyScan(url + '?redirect=x')).toEqual({ kind: 'unknown' });
  });
  it('conserve les anciens liens consulaires', () => {
    expect(classifyScan('https://www.diplomate.ga/verify/abc123XYZ')).toEqual({ kind: 'document', token: 'abc123XYZ' });
    expect(documentReaderUrl('abc123XYZ')).toBe('https://consulat.ga/verify/abc123XYZ');
  });
  it('refuse les liens détournés et les charges incomplètes', () => {
    for (const prefix of ['https://evil.fr/verify/', 'https://identite.ga@evil.fr/verify/', 'CONSULAT:DOC:2:', 'http://consulat.ga/verify/']) {
      expect(classifyScan(prefix + token)).toEqual({ kind: 'unknown' });
    }
    expect(classifyScan('https://identite.ga/verify/' + token + '?redirect=x')).toEqual({ kind: 'unknown' });
    expect(documentReaderUrl('../redirect')).toBe('https://identite.ga/verify');
    expect(documentReaderUrl()).toBe('https://identite.ga/verify');
  });
});

it('ouvre le lecteur des anneaux par défaut et conserve les registres externes', () => {
  const url = 'https://identite.ga/lecteur-mobile';
  const token = '01020304-0506-8008-800a-0b0c08f40da3';
  expect(embeddedReaderUrl()).toBe(url);
  expect(embeddedReaderUrl(token.toUpperCase())).toBe(url + '?reference=' + token);
  expect(embeddedReaderUrl(token, true)).toBeNull();
  expect(embeddedReaderUrl(token + '?redirect=x')).toBeNull();
  expect(embeddedReaderUrl('0f8a2c7e-3b1d-4c55-9a0e-6d2f1b7c8e90')).toBeNull();
});
