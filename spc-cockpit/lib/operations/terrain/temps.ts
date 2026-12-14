// Heures et dates « à la française » — fonctions pures.
// Les plannings clients mélangent « 8h30 », « 08H30 », « 08:30 », « 9h », « 12H15 ».

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const JOURS_COURTS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

/** « 8h30 » | « 08H30 » | « 8:30 » | « 9h » → minutes depuis minuit ; null si illisible. */
export function parseHeure(v: string | null | undefined): number | null {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase().replace(/\s+/g, "");
  const m = s.match(/^(\d{1,2})(?:[h:](\d{2})?)?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mn = m[2] ? Number(m[2]) : 0;
  if (h > 23 || mn > 59) return null;
  return h * 60 + mn;
}

/** Minutes → « HH:MM » (format de stockage). */
export function versHHMM(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Normalise n'importe quelle écriture d'heure en « HH:MM » ; null si illisible. */
export function normaliserHeure(v: string | null | undefined): string | null {
  const m = parseHeure(v);
  return m == null ? null : versHHMM(m);
}

/** « 08:30 » → « 8h30 » (affichage, SMS). */
export function heureFR(v: string): string {
  const m = parseHeure(v);
  if (m == null) return v;
  const h = Math.floor(m / 60);
  const mn = m % 60;
  return `${h}h${String(mn).padStart(2, "0")}`;
}

/** Durée en minutes entre deux heures (0 si incohérent). */
export function dureeMin(debut: string, fin: string): number {
  const d = parseHeure(debut);
  const f = parseHeure(fin);
  if (d == null || f == null || f <= d) return 0;
  return f - d;
}

/** 225 → « 3h45 » ; 0 → « 0h00 ». */
export function formatDuree(min: number): string {
  const signe = min < 0 ? "-" : "";
  const a = Math.abs(Math.round(min));
  return `${signe}${Math.floor(a / 60)}h${String(a % 60).padStart(2, "0")}`;
}

function dateUTC(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function jourSemaine(iso: string): string {
  return JOURS[dateUTC(iso).getUTCDay()];
}

/** « 2026-12-09 » → « mer. 09/12 » */
export function dateCourte(iso: string): string {
  const d = dateUTC(iso);
  return `${JOURS_COURTS[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** « 2026-12-09 » → « mercredi 9 décembre » */
export function dateLongue(iso: string): string {
  const d = dateUTC(iso);
  const mois = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  return `${JOURS[d.getUTCDay()]} ${d.getUTCDate()} ${mois[d.getUTCMonth()]}`;
}

/** Toutes les dates ISO de [debut, fin]. */
export function joursEntre(debut: string, fin: string): string[] {
  const out: string[] = [];
  const d = dateUTC(debut);
  const f = dateUTC(fin);
  while (d <= f) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Lundi (ISO) de la semaine d'une date. */
export function lundiDe(iso: string): string {
  const d = dateUTC(iso);
  const decalage = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - decalage);
  return d.toISOString().slice(0, 10);
}

/** Clé stable d'une épreuve : jour + début + salle (insensible à la casse). */
export function cleEpreuve(jour: string, debut: string, salle?: string): string {
  return `${jour}|${normaliserHeure(debut) ?? debut}|${(salle ?? "").trim().toUpperCase()}`;
}
