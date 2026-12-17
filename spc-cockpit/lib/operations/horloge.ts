// Heure de Paris et demi-journée à afficher sur la Supervision live. Fonctions pures.

/** « 08:39:05 », heure de Paris quel que soit le fuseau du serveur ou du poste. */
export function heureParis(d: Date): string {
  return d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export type Periode = "matin" | "apm";

/** Bascule du plan des salles : 12h30, début des épreuves de l'après-midi. */
export const BASCULE_APM_MIN = 12 * 60 + 30;

/**
 * Demi-journée du plan des salles : celle en cours, ou l'autre si aucune salle
 * n'est tenue sur celle en cours (journée d'épreuves le matin seulement, par
 * exemple). `etat` précise alors que la demi-journée affichée est passée ou à venir.
 */
export function periodeAffichee(nowMin: number, sallesMatin: number, sallesApm: number): { periode: Periode; etat?: "terminé" | "à venir" } {
  if (nowMin < BASCULE_APM_MIN) {
    return sallesMatin === 0 && sallesApm > 0 ? { periode: "apm", etat: "à venir" } : { periode: "matin" };
  }
  return sallesApm === 0 && sallesMatin > 0 ? { periode: "matin", etat: "terminé" } : { periode: "apm" };
}
