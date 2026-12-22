import { describe, it, expect } from "vitest";
import { heureParis, periodeAffichee } from "../horloge";

describe("horloge — heure de Paris", () => {
  it("convertit l'heure UTC du serveur, hiver et été", () => {
    expect(heureParis(new Date("2026-12-17T07:39:05Z"))).toBe("08:39:05");
    expect(heureParis(new Date("2026-06-17T07:39:05Z"))).toBe("09:39:05");
  });
});

describe("plan des salles — demi-journée affichée", () => {
  const h = (x: number, m = 0) => x * 60 + m;
  it("suit la demi-journée en cours", () => {
    expect(periodeAffichee(h(8, 39), 10, 9)).toEqual({ periode: "matin" });
    expect(periodeAffichee(h(12, 29), 10, 9)).toEqual({ periode: "matin" });
    expect(periodeAffichee(h(12, 30), 10, 9)).toEqual({ periode: "apm" });
  });
  it("garde les salles du matin quand il n'y a rien l'après-midi", () => {
    expect(periodeAffichee(h(14), 4, 0)).toEqual({ periode: "matin", etat: "terminé" });
  });
  it("annonce les salles de l'après-midi quand il n'y a rien le matin", () => {
    expect(periodeAffichee(h(9), 0, 1)).toEqual({ periode: "apm", etat: "à venir" });
  });
  it("reste sur la demi-journée en cours sans aucune salle", () => {
    expect(periodeAffichee(h(9), 0, 0)).toEqual({ periode: "matin" });
    expect(periodeAffichee(h(15), 0, 0)).toEqual({ periode: "apm" });
  });
});

import { buildCockpitView } from "../cockpit";
import type { Affectation, Mission } from "../types";

describe("cockpit — date affichée", () => {
  const mission = { id: 23, client: "ICP Reims", statut: "En cours", nbSurveillants: 1, nbSalles: 1, dateMission: "2026-12-07" } as unknown as Mission;
  const aff = { id: 1, missionId: 23, surveillantId: 1, statut: "Confirmé", salle: "A04", presence: "En attente", matin: true, matinDebut: "08:30", matinFin: "12:15", apm: false } as unknown as Affectation;
  it("affiche aujourd'hui, pas la date de création de la mission, hors session terrain", () => {
    const v = buildCockpitView({ missions: [mission], affectations: [aff], surveillants: [], salles: [], aujourdhui: "2026-12-22", now: new Date("2026-12-22T11:47:00Z") });
    expect(v.dateLabel).toBe("Mardi 22 décembre");
    expect(v.missionLabel).toBe("ICP Reims — 7 décembre 2026");
  });
  it("affiche la journée de la session terrain quand il y en a une", () => {
    const v = buildCockpitView({ missions: [mission], affectations: [aff], surveillants: [], salles: [], jourLabel: "jeudi 17 décembre", aujourdhui: "2026-12-17" });
    expect(v.dateLabel).toBe("Jeudi 17 décembre");
  });
});
