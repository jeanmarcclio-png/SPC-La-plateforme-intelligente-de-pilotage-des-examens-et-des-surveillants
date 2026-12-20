// Contrôles de cohérence d'une version de planning (avant validation).
// Bloquant = la version ne peut pas être validée tel quel ;
// attention = à arbitrer par le coordinateur (il peut valider quand même).

import { dureeMin, heureFR, dateCourte, parseHeure } from "./temps";
import type { Epreuve, ExceptionPause, MembreEquipe } from "./types";

export type NiveauAlerte = "bloquant" | "attention";

export interface AlerteTerrain {
  niveau: NiveauAlerte;
  code:
    | "horaire_invalide"
    | "chevauchement"
    | "pause_insuffisante"
    | "a_pourvoir"
    | "besoin_non_couvert"
    | "indisponible"
    | "covoiturage_jours"
    | "covoiturage_salle"
    | "poste_pourvu_modifie"
    | "date_hors_session"
    // Journal d'événements terrain (§34) — cohérence entre présences et événements.
    | "presence_sans_evenement"
    | "evenement_sans_presence"
    | "evenement_hors_session";
  message: string;
  cle?: string;
  surveillantId?: number;
  jour?: string;
}

export const PAUSE_MIN = 60;

interface Occupation {
  cle: string;
  jour: string;
  debut: number;
  fin: number;
  salle?: string;
}

function occupationsParPersonne(epreuves: Epreuve[], coordinateurId?: number): Map<number, Occupation[]> {
  const m = new Map<number, Occupation[]>();
  for (const e of epreuves) {
    const d = parseHeure(e.debut);
    const f = parseHeure(e.fin);
    if (d == null || f == null || f <= d) continue;
    for (const p of e.postes) {
      if (p.surveillantId == null || p.surveillantId === coordinateurId) continue;
      if (p.nature === "a_pourvoir" || p.nature === "secretariat") continue;
      const liste = m.get(p.surveillantId) ?? [];
      liste.push({ cle: e.cle, jour: e.jour, debut: d, fin: f, salle: e.salle });
      m.set(p.surveillantId, liste);
    }
  }
  for (const l of m.values()) l.sort((a, b) => (a.jour === b.jour ? a.debut - b.debut : a.jour < b.jour ? -1 : 1));
  return m;
}

export function controlerVersion(
  epreuves: Epreuve[],
  options: {
    coordinateurId?: number;
    equipe?: MembreEquipe[];
    exceptions?: ExceptionPause[];
    nomDe?: (id: number) => string;
    /** Bornes de la session (ISO) : signale toute épreuve datée hors de cette période. */
    dateDebut?: string;
    dateFin?: string;
  } = {},
): AlerteTerrain[] {
  const { coordinateurId, equipe = [], exceptions = [], nomDe = (id) => `#${id}`, dateDebut, dateFin } = options;
  const alertes: AlerteTerrain[] = [];
  // « JJ/MM » depuis une date ISO, en réutilisant le format de temps.ts (pas de calcul local).
  const jj = (iso: string) => dateCourte(iso).split(" ")[1];

  for (const e of epreuves) {
    const ou = `${dateCourte(e.jour)} ${e.salle ?? ""}`.trim();
    if (dureeMin(e.debut, e.fin) <= 0) {
      alertes.push({ niveau: "bloquant", code: "horaire_invalide", cle: e.cle, jour: e.jour, message: `${ou} : fin (${heureFR(e.fin)}) avant ou égale au début (${heureFR(e.debut)}).` });
    }
    if (dateDebut && dateFin && (e.jour < dateDebut || e.jour > dateFin)) {
      alertes.push({
        niveau: "bloquant",
        code: "date_hors_session",
        cle: e.cle,
        jour: e.jour,
        message: `Épreuve du ${jj(e.jour)} en ${e.salle ?? "salle inconnue"} hors de la période de la session (${jj(dateDebut)} – ${jj(dateFin)}).`,
      });
    }
    for (const p of e.postes) {
      if (p.nature === "a_pourvoir") {
        alertes.push({ niveau: "attention", code: "a_pourvoir", cle: e.cle, jour: e.jour, message: `${ou} ${heureFR(e.debut)}-${heureFR(e.fin)} : poste ${p.rang} à pourvoir.` });
      }
    }
    const occupes = e.postes.filter((p) => p.surveillantId != null || p.nature === "renfort").length;
    if (e.nbSurveillants != null && occupes < e.nbSurveillants) {
      alertes.push({ niveau: "attention", code: "besoin_non_couvert", cle: e.cle, jour: e.jour, message: `${ou} : ${occupes} surveillant(s) pour ${e.nbSurveillants} demandé(s).` });
    }
  }

  const exceptionsSet = new Set(exceptions.map((x) => `${x.surveillantId}|${x.jour}`));
  for (const [id, occ] of occupationsParPersonne(epreuves, coordinateurId)) {
    for (let i = 1; i < occ.length; i++) {
      const a = occ[i - 1];
      const b = occ[i];
      if (a.jour !== b.jour) continue;
      const ecart = b.debut - a.fin;
      // Exception accordée par le coordinateur pour cette personne ce jour-là
      // (ex. déplacement d'une salle à l'autre sur absence) : ni pause ni chevauchement.
      if (exceptionsSet.has(`${id}|${b.jour}`)) continue;
      if (ecart < 0) {
        alertes.push({ niveau: "bloquant", code: "chevauchement", surveillantId: id, jour: b.jour, cle: b.cle, message: `${nomDe(id)} est placé(e) sur deux salles en même temps le ${dateCourte(b.jour)} (${a.salle} et ${b.salle}).` });
      } else if (ecart < PAUSE_MIN) {
        alertes.push({ niveau: "bloquant", code: "pause_insuffisante", surveillantId: id, jour: b.jour, cle: b.cle, message: `${nomDe(id)} : ${ecart} min entre ${a.salle} et ${b.salle} le ${dateCourte(b.jour)} (1h minimum, sauf exception accordée).` });
      }
    }
  }

  const occ = occupationsParPersonne(epreuves, coordinateurId);
  for (const m of equipe) {
    const jours = new Set((occ.get(m.surveillantId) ?? []).map((o) => o.jour));
    for (const j of m.indisponibilites) {
      if (jours.has(j)) {
        alertes.push({ niveau: "bloquant", code: "indisponible", surveillantId: m.surveillantId, jour: j, message: `${nomDe(m.surveillantId)} est indisponible le ${dateCourte(j)} mais a un créneau ce jour-là.` });
      }
    }
  }

  const groupes = new Map<string, number[]>();
  for (const m of equipe) {
    if (!m.covoiturage) continue;
    groupes.set(m.covoiturage, [...(groupes.get(m.covoiturage) ?? []), m.surveillantId]);
  }
  for (const ids of groupes.values()) {
    if (ids.length < 2) continue;
    const joursDe = ids.map((id) => new Set((occ.get(id) ?? []).map((o) => o.jour)));
    const tous = new Set(joursDe.flatMap((s) => [...s]));
    for (const j of [...tous].sort()) {
      const presents = ids.filter((_, i) => joursDe[i].has(j));
      if (presents.length !== ids.length) {
        alertes.push({ niveau: "attention", code: "covoiturage_jours", jour: j, message: `Covoiturage ${ids.map(nomDe).join(" + ")} : seul(e) ${presents.map(nomDe).join(", ")} travaille le ${dateCourte(j)}.` });
      }
    }
    for (const e of epreuves) {
      const ensemble = e.postes.filter((p) => p.surveillantId != null && ids.includes(p.surveillantId));
      if (ensemble.length >= 2) {
        alertes.push({ niveau: "attention", code: "covoiturage_salle", cle: e.cle, jour: e.jour, message: `${ensemble.map((p) => nomDe(p.surveillantId!)).join(" et ")} sont dans la même salle (${e.salle}, ${dateCourte(e.jour)}) : à éviter pour un covoiturage.` });
      }
    }
  }

  return alertes;
}
