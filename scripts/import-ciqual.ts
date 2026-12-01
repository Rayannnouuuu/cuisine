// Usage : npm run donnees:ciqual -- data/sources/ciqual
// Lit alim_*.xml, compo_*.xml, const_*.xml (Ciqual) et écrit data/ciqual-extrait.json.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { lireTeneur } from '../packages/core/src/donnees.ts';
import type { ExtraitCiqual } from '../packages/core/src/donnees.ts';

const CONSTITUANTS = [
  { champ: 'kcal', libelle: 'Energie, Règlement UE N° 1169/2011 (kcal/100 g)', attendu: 328 },
  { champ: 'proteines', libelle: 'Protéines, N x facteur de Jones (g/100 g)', attendu: 25000 },
  { champ: 'glucides', libelle: 'Glucides (g/100 g)', attendu: 31000 },
  { champ: 'lipides', libelle: 'Lipides (g/100 g)', attendu: 40000 },
  { champ: 'sucres', libelle: 'Sucres (g/100 g)', attendu: 32000 },
  { champ: 'fibres', libelle: 'Fibres alimentaires (g/100 g)', attendu: 34100 },
] as const;

const dossier = process.argv[2];
if (!dossier) {
  console.error('usage : import-ciqual.ts <dossier contenant alim_*.xml, compo_*.xml, const_*.xml>');
  process.exit(1);
}

function trouver(prefixe: string): string {
  const f = readdirSync(dossier!)
    .filter((n) => n.startsWith(`${prefixe}_`) && n.endsWith('.xml'))
    .sort()
    .at(-1);
  if (!f) throw new Error(`aucun fichier ${prefixe}_*.xml dans ${dossier}`);
  return join(dossier!, f);
}

function lireXml(chemin: string): string {
  const buf = readFileSync(chemin);
  const entete = buf.subarray(0, 200).toString('latin1');
  const m = /<\?xml[^>]*encoding=["']([^"']+)["']/i.exec(entete);
  const enc = (m?.[1] ?? 'utf-8').toLowerCase();
  const texte = new TextDecoder(enc).decode(buf);
  if (!texte.includes('<TABLE')) throw new Error(`${chemin} n'est pas un fichier XML Ciqual`);
  return texte;
}

const parser = new XMLParser({ parseTagValue: false, trimValues: true });
function lignes(chemin: string, balise: string): Record<string, unknown>[] {
  const doc = parser.parse(lireXml(chemin)) as { TABLE: Record<string, unknown> };
  const l = doc.TABLE[balise];
  return (Array.isArray(l) ? l : l ? [l] : []) as Record<string, unknown>[];
}
const txt = (v: unknown): string => (typeof v === 'string' ? v : '');

// Constituants, repérés par libellé.
const codes = new Map<string, string>(); // const_code -> champ
for (const c of lignes(trouver('const'), 'CONST')) {
  const nom = txt(c.const_nom_fr);
  const def = CONSTITUANTS.find((d) => d.libelle === nom);
  if (!def) continue;
  const code = txt(c.const_code);
  if (Number(code) !== def.attendu) console.warn(`avertissement : ${def.champ} a le code ${code}, attendu ${def.attendu}`);
  codes.set(code, def.champ);
  console.log(`constituant ${def.champ} : ${code} « ${nom} »`);
}
for (const d of CONSTITUANTS) {
  if (![...codes.values()].includes(d.champ)) throw new Error(`constituant introuvable : ${d.libelle}`);
}

const extrait: ExtraitCiqual = {};
for (const a of lignes(trouver('alim'), 'ALIM')) {
  extrait[txt(a.alim_code)] = {
    nom: txt(a.alim_nom_fr),
    pour100g: { kcal: 0, proteines: 0, glucides: 0, lipides: 0, sucres: 0, fibres: 0 },
  };
}

let manquantes = 0;
let illisibles = 0;
const vus = new Set<string>();
for (const c of lignes(trouver('compo'), 'COMPO')) {
  const champ = codes.get(txt(c.const_code));
  if (!champ) continue;
  const code = txt(c.alim_code);
  const entree = extrait[code];
  if (!entree) continue;
  vus.add(`${code}/${champ}`);
  const brut = txt(c.teneur);
  const v = lireTeneur(brut);
  if (v === null) {
    manquantes++;
    if (brut.trim() !== '' && brut.trim() !== '-') illisibles++;
    continue;
  }
  (entree.pour100g as unknown as Record<string, number>)[champ] = Math.round(v * 100) / 100;
}
const absentes = Object.keys(extrait).length * CONSTITUANTS.length - vus.size;
manquantes += absentes;

const trie: ExtraitCiqual = {};
for (const k of Object.keys(extrait).sort((a, b) => Number(a) - Number(b))) trie[k] = extrait[k]!;
const sortie = 'data/ciqual-extrait.json';
writeFileSync(sortie, JSON.stringify(trie));
console.log(`${Object.keys(trie).length} aliments écrits dans ${sortie} (${statSync(sortie).size} octets)`);
console.log(`valeurs manquantes (« - », vides ou absentes) mises à 0 : ${manquantes} dont ${illisibles} illisibles et ${absentes} lignes absentes`);
