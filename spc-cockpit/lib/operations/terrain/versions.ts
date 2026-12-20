// Versions de planning : comparaison, cellules modifiées (surlignage jaune),
// protection des postes déjà pourvus, numérotation.

import { dateCourte, heureFR } from "./temps";
import type { AlerteTerrain } from "./regles";
import type { Epreuve, Poste } from "./types";

// `noteInterne` est volontairement absente de ce type et de `valeurs()` ci-dessous :
// c'est une note SPC, jamais montrée au client, donc un changement de note interne
// ne doit ni surligner la cellule en jaune (cellulesModifiees) ni compter comme un
// changement de poste pourvu (postesPourvusModifies, qui ne regarde que fin/debut/
// surveillantId et ignore déjà infos pour la même raison).
export type ChampEpreuve = "fin" | "formation" | "etudiants" | "nbSurveillants" | "infos" | "poste1" | "poste2";

export interface Changement {
  cle: string;
  type: "ajout" | "suppression" | "modification";
  champ?: ChampEpreuve;
  avant?: string;
  apres?: string;
  libelle: string; // « mer. 09/12 · A04 · 8h30 »
}

const LIBELLE_CHAMP: Record<ChampEpreuve, string> = {
  fin: "Fin", formation: "Formation", etudiants: "Étudiants", nbSurveillants: "Nb surveillants",
  infos: "Informations", poste1: "Surveillant 1", poste2: "Surveillant 2",
};
export const libelleChamp = (c: ChampEpreuve) => LIBELLE_CHAMP[c];

export function libelleEpreuve(e: Pick<Epreuve, "jour" | "salle" | "debut">): string {
  return `${dateCourte(e.jour)} · ${e.salle ?? "—"} · ${heureFR(e.debut)}`;
}

/** Représentation textuelle d'un poste, avec le nom résolu si fourni. */
export function textePoste(p: Poste | undefined, nomDe: (id: number) => string = (id) => `#${id}`): string {
  if (!p) return "";
  if (p.nature === "a_pourvoir") return "À POURVOIR";
  const qui = p.surveillantId != null ? nomDe(p.surveillantId) : (p.libelle ?? "");
  if (p.nature === "renfort") return `${qui} (renfort)`.trim();
  if (p.nature === "remplacement") return `${qui} (remplacement)`.trim();
  return qui;
}

function valeurs(e: Epreuve, nomDe?: (id: number) => string): Record<ChampEpreuve, string> {
  const p = (r: 1 | 2) => textePoste(e.postes.find((x) => x.rang === r), nomDe);
  return {
    fin: heureFR(e.fin),
    formation: e.formation ?? "",
    etudiants: e.etudiants ?? "",
    nbSurveillants: e.nbSurveillants == null ? "" : String(e.nbSurveillants),
    infos: (e.infos ?? "").trim(),
    poste1: p(1),
    poste2: p(2),
  };
}

export function diffVersions(base: Epreuve[], nouvelle: Epreuve[], nomDe?: (id: number) => string): Changement[] {
  const avant = new Map(base.map((e) => [e.cle, e]));
  const apres = new Map(nouvelle.map((e) => [e.cle, e]));
  const out: Changement[] = [];
  for (const e of nouvelle) {
    const a = avant.get(e.cle);
    if (!a) {
      out.push({ cle: e.cle, type: "ajout", libelle: libelleEpreuve(e) });
      continue;
    }
    const va = valeurs(a, nomDe);
    const vn = valeurs(e, nomDe);
    for (const champ of Object.keys(vn) as ChampEpreuve[]) {
      if (va[champ] !== vn[champ]) {
        out.push({ cle: e.cle, type: "modification", champ, avant: va[champ], apres: vn[champ], libelle: libelleEpreuve(e) });
      }
    }
  }
  for (const a of base) {
    if (!apres.has(a.cle)) out.push({ cle: a.cle, type: "suppression", libelle: libelleEpreuve(a) });
  }
  return out;
}

/** Ensemble « cle|champ » des cellules à surligner en jaune. */
export function cellulesModifiees(changements: Changement[]): Set<string> {
  const s = new Set<string>();
  for (const c of changements) {
    if (c.type === "modification" && c.champ) s.add(`${c.cle}|${c.champ}`);
    if (c.type === "ajout") s.add(`${c.cle}|*`);
  }
  return s;
}

/**
 * Règle « ne pas toucher aux heures déjà pourvues » : un poste titulaire
 * occupé dans la version de référence et changé dans la nouvelle doit être
 * confirmé explicitement (cas légitime : absence constatée).
 */
export function postesPourvusModifies(base: Epreuve[], nouvelle: Epreuve[], nomDe: (id: number) => string = (id) => `#${id}`): AlerteTerrain[] {
  const apres = new Map(nouvelle.map((e) => [e.cle, e]));
  const out: AlerteTerrain[] = [];
  for (const a of base) {
    const n = apres.get(a.cle);
    for (const p of a.postes) {
      if (p.nature !== "titulaire" || p.surveillantId == null) continue;
      const q = n?.postes.find((x) => x.rang === p.rang);
      const horaireChange = n && (n.fin !== a.fin || n.debut !== a.debut);
      if (!n || q?.surveillantId !== p.surveillantId || horaireChange) {
        out.push({
          niveau: "attention",
          code: "poste_pourvu_modifie",
          cle: a.cle,
          jour: a.jour,
          surveillantId: p.surveillantId,
          message: `${libelleEpreuve(a)} : poste déjà pourvu par ${nomDe(p.surveillantId)} modifié${!n ? " (épreuve supprimée)" : horaireChange ? " (horaire)" : ` → ${textePoste(q, nomDe) || "vide"}`}.`,
        });
      }
    }
  }
  return out;
}

/** « V17_V3 » → « V17_V4 » ; « V4 » → « V5 » ; sinon suffixe « _V2 ». */
export function codeSuivant(code: string, existants: string[] = []): string {
  const propre = code.replace(/\s*provisoire\s*/i, "").trim();
  const m = propre.match(/^(.*?)(\d+)$/);
  let candidat = m ? `${m[1]}${Number(m[2]) + 1}` : `${propre}_V2`;
  while (existants.includes(candidat)) {
    const k = candidat.match(/^(.*?)(\d+)$/)!;
    candidat = `${k[1]}${Number(k[2]) + 1}`;
  }
  return candidat;
}

/** Copie profonde d'épreuves (base d'une nouvelle version provisoire). `noteInterne` suit l'épreuve (spread). */
export function clonerEpreuves(epreuves: Epreuve[]): Epreuve[] {
  return epreuves.map((e) => ({ ...e, postes: e.postes.map((p) => ({ ...p, modifie: false })) }));
}
