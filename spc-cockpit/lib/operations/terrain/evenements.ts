// Journal d'événements terrain (§34) — domaine pur, aucune I/O.
//
// Règle non négociable : les événements NE MODIFIENT PAS les heures. Les
// heures restent calculées uniquement par heures.ts (calculerHeures) depuis
// postes + présences + volant. Ce module ne fait aucun calcul d'heures ; les
// seules durées affichées (le cas échéant) viennent de temps.ts.

import { dateCourte } from "./temps";
import type { AlerteTerrain } from "./regles";
import type { Epreuve, EvenementTerrain, Presence, TypeEvenement } from "./types";

/** Libellé FR par type d'événement (UI, exports). */
export const LIBELLES_EVENEMENT: Record<TypeEvenement, string> = {
  absence: "Absence",
  retard: "Retard",
  remplacement: "Remplacement",
  renfort: "Renfort",
  relais: "Relais",
  prolongation: "Prolongation",
  candidat_absent: "Candidat absent",
  incident: "Incident",
  signalement_client: "Signalement client",
};

/** Ton (palette Pastille / badges SPC) par type d'événement, pour l'UI. */
export const TONS_EVENEMENT: Record<TypeEvenement, "neutre" | "info" | "succes" | "attention" | "critique" | "accent"> = {
  absence: "critique",
  retard: "attention",
  remplacement: "info",
  renfort: "accent",
  relais: "accent",
  prolongation: "neutre",
  candidat_absent: "neutre",
  incident: "critique",
  signalement_client: "attention",
};

export const TYPES_EVENEMENT: TypeEvenement[] = [
  "absence", "retard", "remplacement", "renfort", "relais",
  "prolongation", "candidat_absent", "incident", "signalement_client",
];

export interface SyntheseEvenements {
  parType: Record<TypeEvenement, number>;
  absences: number;
  absencesCouvertes: number;
  absencesNonCouvertes: number;
  retards: number;
  remplacements: number;
  incidents: number;
  signalements: number;
}

/**
 * Compte par type, et détaille les absences couvertes / non couvertes.
 * Une absence est couverte si elle porte un remplaçant (remplacant_id), ou si
 * un événement « remplacement » ou « relais » existe sur la même épreuve
 * (cle_epreuve) le même jour.
 */
export function syntheseEvenements(evts: EvenementTerrain[]): SyntheseEvenements {
  const parType = Object.fromEntries(TYPES_EVENEMENT.map((t) => [t, 0])) as Record<TypeEvenement, number>;
  for (const e of evts) parType[e.type]++;

  const couvrantes = new Set(
    evts
      .filter((e) => (e.type === "remplacement" || e.type === "relais") && e.cleEpreuve)
      .map((e) => `${e.jour}|${e.cleEpreuve}`),
  );
  const absences = evts.filter((e) => e.type === "absence");
  const estCouverte = (e: EvenementTerrain) => e.remplacantId != null || (!!e.cleEpreuve && couvrantes.has(`${e.jour}|${e.cleEpreuve}`));
  const absencesCouvertes = absences.filter(estCouverte).length;

  return {
    parType,
    absences: absences.length,
    absencesCouvertes,
    absencesNonCouvertes: absences.length - absencesCouvertes,
    retards: parType.retard,
    remplacements: parType.remplacement,
    incidents: parType.incident,
    signalements: parType.signalement_client,
  };
}

/**
 * Alertes de cohérence « attention » entre le journal d'événements, les
 * épreuves de la version de référence et les présences saisies. N'empêche
 * jamais rien (le coordinateur arbitre) : sert à repérer les oublis.
 */
export function controlerEvenements(evts: EvenementTerrain[], epreuves: Epreuve[], presences: Presence[]): AlerteTerrain[] {
  const alertes: AlerteTerrain[] = [];
  const clesValides = new Set(epreuves.map((e) => e.cle));
  const epreuveDe = new Map(epreuves.map((e) => [e.cle, e]));
  const presenceDe = new Map(presences.map((p) => [`${p.cleEpreuve}#${p.rang}`, p]));

  const evenementSurCle = new Set(
    evts
      .filter((e) => (e.type === "absence" || e.type === "remplacement" || e.type === "relais") && e.cleEpreuve)
      .map((e) => e.cleEpreuve!),
  );

  // 1. Présence « absent »/« remplacé » sans événement correspondant au journal.
  for (const e of epreuves) {
    for (const p of e.postes) {
      if (p.surveillantId == null) continue;
      const pr = presenceDe.get(`${e.cle}#${p.rang}`);
      if (!pr || (pr.statut !== "absent" && pr.statut !== "remplace")) continue;
      if (evenementSurCle.has(e.cle)) continue;
      alertes.push({
        niveau: "attention",
        code: "presence_sans_evenement",
        cle: e.cle,
        jour: e.jour,
        surveillantId: p.surveillantId,
        message: `${dateCourte(e.jour)} ${e.salle ?? ""} : absence pointée en présence mais absente du journal d'événements.`.trim(),
      });
    }
  }

  // 2. Événement « absence » dont la présence du surveillant est « present » : incohérence.
  // 3. Événement dont la clé d'épreuve n'existe pas dans la version de référence.
  for (const ev of evts) {
    if (ev.cleEpreuve && !clesValides.has(ev.cleEpreuve)) {
      alertes.push({
        niveau: "attention",
        code: "evenement_hors_session",
        cle: ev.cleEpreuve,
        jour: ev.jour,
        message: `Événement du ${dateCourte(ev.jour)} (${LIBELLES_EVENEMENT[ev.type]}) : l'épreuve référencée n'existe pas dans la version de référence.`,
      });
      continue;
    }
    if (ev.type !== "absence" || !ev.cleEpreuve || ev.surveillantId == null) continue;
    const epreuve = epreuveDe.get(ev.cleEpreuve);
    const poste = epreuve?.postes.find((p) => p.surveillantId === ev.surveillantId);
    const pr = poste ? presenceDe.get(`${ev.cleEpreuve}#${poste.rang}`) : undefined;
    if (pr?.statut === "present") {
      alertes.push({
        niveau: "attention",
        code: "evenement_sans_presence",
        cle: ev.cleEpreuve,
        jour: ev.jour,
        surveillantId: ev.surveillantId,
        message: `${dateCourte(ev.jour)} : événement « absence » au journal mais présence pointée « présent ».`,
      });
    }
  }

  return alertes;
}

export interface EvenementSuggere {
  type: Extract<TypeEvenement, "absence" | "retard" | "remplacement">;
  jour: string;
  cleEpreuve: string;
  surveillantId: number;
  remplacantId?: number;
  description: string;
}

/**
 * Événements absence/retard/remplacement déductibles des présences, proposés
 * (sans rien créer) pour un bouton « Ajouter au journal ». `dejaAuJournal`
 * (optionnel) écarte les suggestions déjà couvertes par un événement existant
 * (même épreuve, même type, même surveillant concerné).
 */
export function evenementsSuggeres(epreuves: Epreuve[], presences: Presence[], dejaAuJournal: EvenementTerrain[] = []): EvenementSuggere[] {
  const presenceDe = new Map(presences.map((p) => [`${p.cleEpreuve}#${p.rang}`, p]));
  const dejaClefs = new Set(dejaAuJournal.map((e) => `${e.cleEpreuve ?? ""}|${e.type}|${e.surveillantId ?? ""}`));
  const suggestions: EvenementSuggere[] = [];

  for (const e of epreuves) {
    for (const p of e.postes) {
      if (p.surveillantId == null) continue;
      const pr = presenceDe.get(`${e.cle}#${p.rang}`);
      if (!pr) continue;
      const salle = e.salle ? ` en salle ${e.salle}` : "";
      if (pr.statut === "absent") {
        const clef = `${e.cle}|absence|${p.surveillantId}`;
        if (dejaClefs.has(clef)) continue;
        suggestions.push({ type: "absence", jour: e.jour, cleEpreuve: e.cle, surveillantId: p.surveillantId, description: `Absence${salle}` });
      } else if (pr.statut === "retard") {
        const clef = `${e.cle}|retard|${p.surveillantId}`;
        if (dejaClefs.has(clef)) continue;
        suggestions.push({ type: "retard", jour: e.jour, cleEpreuve: e.cle, surveillantId: p.surveillantId, description: `Retard${salle}` });
      } else if (pr.statut === "remplace") {
        const clef = `${e.cle}|remplacement|${p.surveillantId}`;
        if (dejaClefs.has(clef)) continue;
        suggestions.push({
          type: "remplacement", jour: e.jour, cleEpreuve: e.cle, surveillantId: p.surveillantId,
          remplacantId: pr.remplaceParId ?? undefined, description: `Remplacement${salle}`,
        });
      }
    }
  }
  return suggestions;
}
