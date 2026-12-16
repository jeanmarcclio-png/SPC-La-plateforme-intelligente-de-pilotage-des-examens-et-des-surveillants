// Pont Session terrain → modèle Opérations (Affectation) pour une journée.
// Permet au Dashboard et au Cockpit opérationnel d'afficher la journée réelle
// d'une session terrain sans dupliquer les données en base (source unique :
// version validée + présences + volant).

import type { Affectation, Creneau, Presence as PresenceOps } from "../types";
import type { CreneauVolant, Epreuve, Presence } from "./types";

export interface JourneeOps {
  affectations: Affectation[];
  /** Personnes attendues ce jour-là : surveillants en titre + postes à pourvoir + volant. */
  requis: number;
  /** Salles occupées ce jour-là. */
  salles: number;
}

export function affectationsDuJour(input: {
  missionId: number;
  jour: string;
  epreuves: Epreuve[];
  presences: Presence[];
  volant: CreneauVolant[];
  coordinateurId?: number;
}): JourneeOps {
  const { missionId, jour, epreuves, presences, volant, coordinateurId } = input;
  const presenceDe = new Map(presences.map((p) => [`${p.cleEpreuve}#${p.rang}`, p]));

  type Acc = { salles: Set<string>; matin: Creneau[]; apm: Creneau[]; statuts: (Presence["statut"] | undefined)[]; volant: boolean };
  const parPersonne = new Map<number, Acc>();
  const acc = (id: number): Acc => {
    let a = parPersonne.get(id);
    if (!a) { a = { salles: new Set(), matin: [], apm: [], statuts: [], volant: false }; parPersonne.set(id, a); }
    return a;
  };
  const versOps = (st?: Presence["statut"]): Creneau["presence"] =>
    st === "absent" || st === "remplace" ? "Absent" : st === "present" || st === "retard" ? "Présent" : "En attente";
  const ranger = (a: Acc, debut: string, fin: string, salle?: string, st?: Presence["statut"]) =>
    (debut < "12:00" ? a.matin : a.apm).push({ debut, fin, salle, presence: versOps(st), jour });

  let aPourvoir = 0;
  const sallesDuJour = new Set<string>();
  for (const e of epreuves.filter((x) => x.jour === jour)) {
    if (e.salle) sallesDuJour.add(e.salle);
    for (const p of e.postes) {
      if (p.nature === "a_pourvoir") { aPourvoir++; continue; }
      if (p.surveillantId == null || p.nature === "secretariat") continue;
      if (p.surveillantId === coordinateurId && p.nature !== "titulaire") continue; // renforts / remplacements du volant
      if (p.nature === "renfort") continue;
      const a = acc(p.surveillantId);
      if (e.salle) a.salles.add(e.salle);
      const st = presenceDe.get(`${e.cle}#${p.rang}`)?.statut;
      ranger(a, p.debut ?? e.debut, p.fin ?? e.fin, e.salle, st); // horaire réel du poste en cas de relais
      a.statuts.push(st);
    }
  }
  const joursEmarges = presences.length > 0 && epreuves.some((e) => e.jour === jour && e.postes.some((p) => presenceDe.has(`${e.cle}#${p.rang}`)));
  for (const v of volant.filter((x) => x.jour === jour)) {
    const id = v.surveillantId ?? coordinateurId;
    if (id == null) continue;
    const a = acc(id);
    a.volant = true;
    a.salles.add("Volant");
    ranger(a, v.debut, v.fin, undefined, joursEmarges ? "present" : undefined);
    a.statuts.push(joursEmarges ? "present" : undefined);
  }

  const presenceOps = (statuts: Acc["statuts"]): PresenceOps => {
    if (statuts.some((s) => s === "absent" || s === "remplace")) return "Absent";
    if (statuts.length && statuts.every((s) => s === "present" || s === "retard")) return "Présent";
    return "En attente";
  };

  let n = 0;
  const affectations: Affectation[] = [...parPersonne.entries()].map(([surveillantId, a]) => {
    const tri = (l: Creneau[]) => [...l].sort((x, y) => (x.debut < y.debut ? -1 : 1));
    const matin = tri(a.matin);
    const apm = tri(a.apm);
    return {
      id: -(++n), // identifiant virtuel (pas d'écriture en base)
      missionId,
      surveillantId,
      roleMission: a.volant ? "Surveillant volant" : "Surveillant salle",
      statut: "Confirmé",
      salle: [...a.salles].join(", "),
      matin: matin.length > 0,
      matinDebut: matin[0]?.debut,
      matinFin: matin[matin.length - 1]?.fin,
      apm: apm.length > 0,
      apmDebut: apm[0]?.debut,
      apmFin: apm[apm.length - 1]?.fin,
      matinCreneaux: matin.length ? matin : undefined,
      apmCreneaux: apm.length ? apm : undefined,
      presence: presenceOps(a.statuts),
    };
  });

  return { affectations, requis: parPersonne.size + aPourvoir, salles: sallesDuJour.size };
}

/**
 * Vue « mission » d'une session terrain entière : une affectation par personne,
 * tous jours confondus (créneaux cumulés, salles réunies, volant à part).
 * Sert aux écrans qui raisonnent par mission (Missions, Surveillants), pas par jour.
 */
export function affectationsDeSession(input: Omit<Parameters<typeof affectationsDuJour>[0], "jour">): {
  affectations: Affectation[];
  salles: number;
  personnes: number;
} {
  const jours = [...new Set(input.epreuves.map((e) => e.jour))].sort();
  const parPersonne = new Map<number, Affectation>();
  const toutesSalles = new Set<string>();
  for (const jour of jours) {
    for (const a of affectationsDuJour({ ...input, jour }).affectations) {
      for (const c of [...(a.matinCreneaux ?? []), ...(a.apmCreneaux ?? [])]) if (c.salle) toutesSalles.add(c.salle);
      const prec = parPersonne.get(a.surveillantId);
      if (!prec) { parPersonne.set(a.surveillantId, { ...a }); continue; }
      const salles = new Set([...(prec.salle ?? "").split(", "), ...(a.salle ?? "").split(", ")].filter(Boolean));
      parPersonne.set(a.surveillantId, {
        ...prec,
        salle: [...salles].join(", "),
        matin: prec.matin || a.matin,
        apm: prec.apm || a.apm,
        matinCreneaux: [...(prec.matinCreneaux ?? []), ...(a.matinCreneaux ?? [])],
        apmCreneaux: [...(prec.apmCreneaux ?? []), ...(a.apmCreneaux ?? [])],
        presence: prec.presence === "Absent" || a.presence === "Absent" ? "Absent"
          : prec.presence === "Présent" && a.presence === "Présent" ? "Présent" : "En attente",
      });
    }
  }
  let n = 0;
  const affectations = [...parPersonne.values()].map((a) => ({ ...a, id: -(++n) }));
  return { affectations, salles: toutesSalles.size, personnes: affectations.length };
}
