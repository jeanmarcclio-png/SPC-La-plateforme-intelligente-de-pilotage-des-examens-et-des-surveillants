// Rapprochement des noms du planning client avec l'annuaire `surveillants`,
// et lecture des libellés de poste (« JMC en renfort », « À POURVOIR »…).

import type { NaturePoste, Personne } from "./types";

export function normaliserNom(s: string): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function jetons(s: string): string[] {
  return normaliserNom(s).split(" ").filter((t) => t.length > 1);
}

/**
 * Retrouve une personne de l'annuaire à partir d'un nom écrit librement
 * (« ROUX Grace » ↔ « Grâce Roux »). Ordre des mots, accents et casse
 * ignorés. Un rapprochement partiel n'est retenu que s'il est unique.
 */
export function trouverPersonne<T extends Personne>(nom: string, annuaire: T[], alias: Record<string, number> = {}): T | undefined {
  const cible = jetons(nom);
  if (cible.length === 0) return undefined;
  const cleAlias = normaliserNom(nom);
  if (alias[cleAlias] != null) return annuaire.find((p) => p.id === alias[cleAlias]);

  const cibleTriee = [...cible].sort().join(" ");
  const exact = annuaire.filter((p) => [...jetons(p.nom)].sort().join(" ") === cibleTriee);
  if (exact.length === 1) return exact[0];

  const partiels = annuaire.filter((p) => {
    const j = jetons(p.nom);
    const [petit, grand] = j.length <= cible.length ? [j, cible] : [cible, j];
    return petit.length > 0 && petit.every((t) => grand.includes(t));
  });
  return partiels.length === 1 ? partiels[0] : undefined;
}

export interface LibelleLu {
  nature: NaturePoste;
  /** Nom de personne extrait du libellé (vide pour « À POURVOIR » / secrétariat). */
  nom: string;
  /** Le libellé désigne le coordinateur (« JMC », « JM CLIO »…). */
  coordinateur: boolean;
}

/**
 * Lit un libellé de case « Surveillant 1/2 ».
 * `aliasCoordinateur` : écritures courtes du coordinateur (ex. ["jmc", "jm clio"]).
 */
export function lireLibelle(libelle: string | null | undefined, aliasCoordinateur: string[] = []): LibelleLu | null {
  const brut = (libelle ?? "").trim();
  if (!brut || brut === "—" || brut === "-") return null;
  const n = normaliserNom(brut);

  if (/\ba pourvoir\b/.test(n)) return { nature: "a_pourvoir", nom: "", coordinateur: false };
  if (/\bsecretaire\b/.test(n)) return { nature: "secretariat", nom: "", coordinateur: false };

  let nature: NaturePoste = "titulaire";
  if (/\brenfort\b/.test(n)) nature = "renfort";
  else if (/\bremplacement\b/.test(n)) nature = "remplacement";
  // Nom d'origine (casse et accents conservés), sans les mots-clés de nature.
  const nom = brut
    .replace(/[()]/g, " ")
    .replace(/\b(en\s+)?(renfort|remplacement)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const reste = normaliserNom(nom);
  const coordinateur = aliasCoordinateur.some((a) => {
    const an = normaliserNom(a);
    return an.length > 0 && reste === an;
  });
  return { nature, nom, coordinateur };
}

/** Initiales + nom court pour les listes compactes : « MARTIN Alice » → « Alice M. ». */
export function nomCourt(nom: string): string {
  const mots = nom.trim().split(/\s+/);
  const majuscules = mots.filter((m) => m === m.toUpperCase() && /[A-ZÀ-Ý]/.test(m));
  const prenoms = mots.filter((m) => !majuscules.includes(m));
  if (majuscules.length && prenoms.length) return `${prenoms.join(" ")} ${majuscules[0].charAt(0)}.`;
  return nom;
}

/** « MARTIN Alice » → « Alice » (pour tutoyer/saluer dans un SMS). */
export function prenom(nom: string): string {
  const mots = nom.trim().split(/\s+/);
  const prenoms = mots.filter((m) => !(m === m.toUpperCase() && /[A-ZÀ-Ý]/.test(m)));
  return prenoms.join(" ") || mots[mots.length - 1] || nom;
}
