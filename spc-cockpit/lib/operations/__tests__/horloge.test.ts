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
