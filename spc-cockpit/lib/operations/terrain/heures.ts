// Moteur d'heures du module Session terrain — source unique, testée.
//
// Règles (validées sur la session ICP Reims de décembre 2026) :
//  1. Un poste « titulaire » compte pour son surveillant.
//  2. Un « renfort » ne compte jamais (présence d'appoint, pas une prestation).
//  3. Un « remplacement » compte pour le remplaçant, SAUF s'il s'agit du
//     coordinateur (surveillant volant) : ses remplacements sont inclus dans
//     ses heures volant.
//  4. Le coordinateur compte : ses créneaux volant + les salles qu'il tient en titre.
//  5. Présence : « absent » → 0 ; « remplacé » → les heures vont au remplaçant
//     (sauf coordinateur) ; une durée réelle saisie remplace la durée prévue.
//  6. Les heures « effectuées » ne concernent que les épreuves émargées ;
//     un créneau volant est effectué dès qu'un émargement existe ce jour-là.
//  7. Un créneau « remplacé » est retiré des heures prévues du titulaire et
//     compté en absence (il n'a plus d'heures à effectuer sur ce créneau).

import { dureeMin } from "./temps";
import type { CreneauVolant, Epreuve, Poste, Presence } from "./types";

export interface BilanSurveillant {
  surveillantId: number;
  prevuesMin: number;
  effectueesMin: number;
  creneaux: number;
  absences: number;
  retards: number;
  remplacementsAssures: number;
}

export interface BilanHeures {
  parSurveillant: BilanSurveillant[];
  prevuesMin: number;
  effectueesMin: number;
  /** Heures prévues hors coordinateur (base de facturation surveillants). */
  prevuesHorsCoordinateurMin: number;
  effectueesHorsCoordinateurMin: number;
  absences: number;
  retards: number;
  postesAPourvoir: number;
}

/** Le poste génère-t-il des heures pour la personne qui l'occupe ? */
export function posteCompte(p: Poste, coordinateurId?: number): boolean {
  if (p.surveillantId == null) return false;
  if (p.nature === "titulaire") return true;
  if (p.nature === "remplacement") return p.surveillantId !== coordinateurId;
  return false; // renfort, à pourvoir, secrétariat
}

export function calculerHeures(
  epreuves: Epreuve[],
  presences: Presence[],
  volant: CreneauVolant[],
  coordinateurId?: number,
): BilanHeures {
  const bilans = new Map<number, BilanSurveillant>();
  const get = (id: number) => {
    let b = bilans.get(id);
    if (!b) {
      b = { surveillantId: id, prevuesMin: 0, effectueesMin: 0, creneaux: 0, absences: 0, retards: 0, remplacementsAssures: 0 };
      bilans.set(id, b);
    }
    return b;
  };
  const presenceDe = new Map(presences.map((p) => [`${p.cleEpreuve}#${p.rang}`, p]));
  const joursEmarges = new Set<string>();
  let postesAPourvoir = 0;

  for (const e of epreuves) {
    const dureeEpreuve = dureeMin(e.debut, e.fin);
    for (const p of e.postes) {
      // Relais : l'horaire réel du poste prime sur celui de l'épreuve.
      const duree = p.debut && p.fin ? dureeMin(p.debut, p.fin) : dureeEpreuve;
      if (p.nature === "a_pourvoir") postesAPourvoir++;
      const pr = presenceDe.get(`${e.cle}#${p.rang}`);
      if (pr) joursEmarges.add(e.jour);
      if (!posteCompte(p, coordinateurId)) continue;

      const titulaire = get(p.surveillantId!);
      titulaire.prevuesMin += duree;
      titulaire.creneaux++;
      if (!pr) continue;

      const reelle = pr.dureeReelleMin ?? duree;
      if (pr.statut === "present" || pr.statut === "retard") {
        titulaire.effectueesMin += reelle;
        if (pr.statut === "retard") titulaire.retards++;
      } else {
        titulaire.absences++;
        if (pr.statut === "remplace") titulaire.prevuesMin -= duree; // règle 7
        if (pr.statut === "remplace" && pr.remplaceParId != null && pr.remplaceParId !== coordinateurId) {
          const r = get(pr.remplaceParId);
          r.effectueesMin += reelle;
          r.remplacementsAssures++;
        }
      }
    }
  }

  for (const v of volant) {
    const id = v.surveillantId ?? coordinateurId;
    if (id == null) continue;
    const b = get(id);
    const d = dureeMin(v.debut, v.fin);
    b.prevuesMin += d;
    b.creneaux++;
    if (joursEmarges.has(v.jour)) b.effectueesMin += d;
  }

  const parSurveillant = [...bilans.values()].sort((a, b) => b.prevuesMin - a.prevuesMin);
  const somme = (f: (b: BilanSurveillant) => number, horsCoord = false) =>
    parSurveillant.filter((b) => !horsCoord || b.surveillantId !== coordinateurId).reduce((s, b) => s + f(b), 0);

  return {
    parSurveillant,
    prevuesMin: somme((b) => b.prevuesMin),
    effectueesMin: somme((b) => b.effectueesMin),
    prevuesHorsCoordinateurMin: somme((b) => b.prevuesMin, true),
    effectueesHorsCoordinateurMin: somme((b) => b.effectueesMin, true),
    absences: somme((b) => b.absences),
    retards: somme((b) => b.retards),
    postesAPourvoir,
  };
}
