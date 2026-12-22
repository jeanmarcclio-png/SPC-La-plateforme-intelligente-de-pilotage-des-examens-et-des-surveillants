import { describe, it, expect } from "vitest";
import { buildCockpitView, DEMO_COCKPIT, etatCreneau } from "../cockpit";
import type { Affectation, Mission, Salle, Surveillant } from "../types";

const mission: Mission = {
  id: 1, reference: "EX-2026-041", client: "ICP Paris", dateMission: "2026-07-08",
  type: "Examen", nbSalles: 4, nbSurveillants: 4, montantHT: 1000, statut: "En cours",
};
const surveillants: Surveillant[] = [
  { id: 10, nom: "Marie Laroche", role: "Coordinatrice", statut: "Disponible", nbExamens: 3, heures: 20, note: 4.5, tauxHoraire: 30 },
  { id: 11, nom: "Karim Haddad", role: "Surveillant salle", statut: "Disponible", nbExamens: 2, heures: 15, note: 4, tauxHoraire: 30 },
];
const salles: Salle[] = [
  { id: 1, nom: "A21", capacite: 30, etudiants: 25, nbSurveillants: 1, pmr: false, tiersTemps: false },
];
const affectations: Affectation[] = [
  { id: 1, missionId: 1, surveillantId: 10, statut: "Confirmée", salle: "A21", matin: true, matinDebut: "08:30", matinFin: "14:30", apm: false, presence: "Présent" },
  { id: 2, missionId: 1, surveillantId: 11, statut: "Confirmée", salle: "A22", matin: true, matinDebut: "08:30", matinFin: "13:30", apm: false, presence: "Absent" },
];

describe("buildCockpitView", () => {
  it("retombe sur le jeu de démonstration seulement sans aucune mission", () => {
    const v = buildCockpitView({ missions: [], affectations: [], surveillants: [], salles: [] });
    expect(v.demo).toBe(true);
    expect(v).toBe(DEMO_COCKPIT);
  });

  it("journée sans épreuve : écran réel vide à la date du jour, jamais la démo", () => {
    const janvier = { ...mission, id: 24, client: "ICP Reims", dateMission: "2027-01-04", statut: "Planifiée" } as Mission;
    const v = buildCockpitView({ missions: [janvier], affectations: [], surveillants, salles, aujourdhui: "2026-12-23", now: new Date("2026-12-22T23:05:00Z") });
    expect(v.demo).toBe(false);
    expect(v.sansActivite).toBe(true);
    expect(v.dateLabel).toBe("Mercredi 23 décembre");
    expect(v.missionLabel).toBe("ICP Reims — 4 janvier 2027");
    expect(v.sessions).toEqual([]);
    expect(v.alerts).toEqual([]);
  });

  it("dérive couverture, sessions et statuts depuis les données réelles", () => {
    const v = buildCockpitView({ missions: [mission], affectations, surveillants, salles });
    expect(v.demo).toBe(false);
    // 2 surveillants affectés sur 4 requis → 50 %
    expect(v.kpis.couverturePct).toBe(50);
    expect(v.kpis.postesCouverts).toBe(2);
    expect(v.kpis.postesTotal).toBe(4);
    // 1 présent sur 2 → 50 %
    expect(v.kpis.confirmationsPct).toBe(50);
    // Karim est « Absent » → statut En retard
    const karim = v.sessions.find((s) => s.nom === "Karim Haddad");
    expect(karim?.statut).toBe("En retard");
    // Marie est coordinatrice, présente → conforme
    const marie = v.sessions.find((s) => s.nom === "Marie Laroche");
    expect(marie?.coord).toBe(true);
    expect(marie?.statut).toBe("Conforme");
    // score borné 0–10
    expect(v.kpis.scoreIA).toBeGreaterThanOrEqual(0);
    expect(v.kpis.scoreIA).toBeLessThanOrEqual(10);
  });

  it("compte les salles par demi-journée à partir des créneaux (session terrain), sans le volant", () => {
    const affs: Affectation[] = [
      { id: -1, missionId: 1, surveillantId: 10, statut: "Confirmé", salle: "A21, A16", matin: true, apm: true, presence: "Présent",
        matinCreneaux: [{ debut: "08:30", fin: "11:15", salle: "A21" }], apmCreneaux: [{ debut: "12:30", fin: "15:15", salle: "A16" }] },
      { id: -2, missionId: 1, surveillantId: 11, statut: "Confirmé", salle: "A22, E31", matin: true, apm: true, presence: "Présent",
        matinCreneaux: [{ debut: "08:30", fin: "11:15", salle: "A22" }], apmCreneaux: [{ debut: "12:30", fin: "16:15", salle: "E31" }] },
      { id: -3, missionId: 1, surveillantId: 12, roleMission: "Surveillant volant", statut: "Confirmé", salle: "Volant", matin: true, apm: true, presence: "Présent",
        matinCreneaux: [{ debut: "07:30", fin: "13:20" }], apmCreneaux: [{ debut: "13:20", fin: "17:15" }] },
    ];
    const v = buildCockpitView({ missions: [mission], affectations: affs, surveillants, salles });
    expect(v.timeline.apm?.salles).toBe(2);
    expect(v.timeline.matin?.salles).toBe(2);
    expect(v.sallesRatio.startsWith("4 /")).toBe(true);
  });

  it("passe un créneau à « Terminé » une fois l'heure de fin dépassée (heure de Paris)", () => {
    // 15/12 à 15h59 heure de Paris = 14h59 UTC.
    const now = new Date("2026-12-15T14:59:00Z");
    const affs: Affectation[] = [
      { id: -1, missionId: 1, surveillantId: 10, statut: "Confirmé", salle: "A21, A16", matin: true, apm: true, presence: "Présent",
        matinCreneaux: [{ debut: "08:30", fin: "11:15", salle: "A21" }], apmCreneaux: [{ debut: "13:30", fin: "16:15", salle: "A16" }] },
    ];
    const v = buildCockpitView({ missions: [mission], affectations: affs, surveillants, salles, now });
    const s = v.sessions[0];
    expect(s.matin).toMatchObject({ etat: "Terminé", etatClass: "fin" });
    expect(s.apm).toMatchObject({ etat: "En cours", etatClass: "enc" });
  });

  it("distingue à venir / en cours / terminé", () => {
    expect(etatCreneau("13:30", "16:15", 12 * 60)).toEqual({ etat: "À venir", etatClass: "pre" });
    expect(etatCreneau("13:30", "16:15", 13 * 60 + 30)).toEqual({ etat: "En cours", etatClass: "enc" });
    expect(etatCreneau("13:30", "16:15", 16 * 60 + 15)).toEqual({ etat: "Terminé", etatClass: "fin" });
  });
});
