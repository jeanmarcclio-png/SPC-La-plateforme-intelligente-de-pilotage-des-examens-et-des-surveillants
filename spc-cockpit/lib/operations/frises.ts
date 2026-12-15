// Données des trois vues de la frise horaire (Cockpit, Supervision live) :
// « Jour » (amplitude matin / après-midi), « Semaine » (une ligne par jour ouvré),
// « Vue salle » (une ligne par salle, un bloc par créneau). Fonctions pures.

import { buildCockpitView, type CockpitTimeline } from "./cockpit";
import { dateCourte, lundiDe, joursEntre } from "./terrain/temps";
import type { Affectation, Mission, Salle, Surveillant } from "./types";

export interface FriseJourSemaine {
  jour: string; // ISO
  label: string; // « mar. 15/12 »
  aujourdhui: boolean;
  timeline: CockpitTimeline | null; // null : aucune épreuve connue ce jour-là
}

export interface FriseCreneauSalle { debut: string; fin: string; nom: string; periode: "matin" | "apm" }
export interface FriseSalle { salle: string; creneaux: FriseCreneauSalle[] }

export interface FrisesData {
  jourLabel: string;
  jour: CockpitTimeline | null;
  semaine: FriseJourSemaine[];
  salles: FriseSalle[];
}

/** Lundi → vendredi de la semaine de `jour`. */
export function joursOuvresSemaine(jour: string): string[] {
  const lundi = lundiDe(jour);
  return joursEntre(lundi, addJours(lundi, 4));
}
function addJours(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function construireFrises(input: {
  aujourdhui: string;
  jourLabel?: string;
  /** Journées connues (surcharge terrain appliquée) ; un jour absent n'a pas d'épreuve connue. */
  journees: Map<string, { missions: Mission[]; affectations: Affectation[]; connu: boolean }>;
  surveillants: Surveillant[];
  salles: Salle[];
  now?: Date;
}): FrisesData {
  const { aujourdhui, journees, surveillants, salles } = input;
  const vue = (j: string, now?: Date) => {
    const d = journees.get(j);
    if (!d || !d.connu) return null;
    const v = buildCockpitView({ missions: d.missions, affectations: d.affectations, surveillants, salles, now });
    if (v.demo) return null;
    if (!v.timeline.matin && !v.timeline.apm) return null;
    return v.timeline;
  };

  const jourTl = vue(aujourdhui, input.now);
  const semaine = joursOuvresSemaine(aujourdhui).map((j) => {
    const tl = vue(j, input.now);
    return { jour: j, label: dateCourte(j), aujourdhui: j === aujourdhui, timeline: tl && j !== aujourdhui ? { ...tl, nowPct: null } : tl };
  });

  // Vue salle : les créneaux du jour, salle par salle (volant exclu).
  const nomDe = new Map(surveillants.map((s) => [s.id, s.nom]));
  const d = journees.get(aujourdhui);
  const parSalle = new Map<string, FriseCreneauSalle[]>();
  if (d?.connu) {
    const active = d.missions.find((m) => m.statut === "En cours") ?? d.missions.find((m) => m.statut === "Validée") ?? d.missions.find((m) => m.statut === "Planifiée");
    for (const a of d.affectations.filter((x) => active && x.missionId === active.id)) {
      const nom = nomDe.get(a.surveillantId) ?? `#${a.surveillantId}`;
      for (const [periode, list] of [["matin", a.matinCreneaux], ["apm", a.apmCreneaux]] as const) {
        const cr = list?.length ? list : (periode === "matin" ? (a.matin && a.matinDebut ? [{ debut: a.matinDebut, fin: a.matinFin ?? a.matinDebut, salle: a.salle }] : [])
          : (a.apm && a.apmDebut ? [{ debut: a.apmDebut, fin: a.apmFin ?? a.apmDebut, salle: a.salle }] : []));
        for (const c of cr) {
          const salle = c.salle?.trim();
          if (!salle || /volant/i.test(salle) || salle.includes(",")) continue;
          const l = parSalle.get(salle) ?? [];
          l.push({ debut: c.debut, fin: c.fin, nom, periode });
          parSalle.set(salle, l);
        }
      }
    }
  }
  const sallesVue = [...parSalle.entries()]
    .map(([salle, creneaux]) => ({ salle, creneaux: creneaux.sort((x, y) => (x.debut < y.debut ? -1 : 1)) }))
    .sort((a, b) => a.salle.localeCompare(b.salle));

  return { jourLabel: input.jourLabel ?? dateCourte(aujourdhui), jour: jourTl, semaine, salles: sallesVue };
}
