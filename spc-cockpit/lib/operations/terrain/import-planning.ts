// Lecture d'un planning client au format « tableau des surveillances »
// (colonnes A→K : Jour, Date, Début, Fin, Formation, Salle, Étudiants,
// Nb surveillants, Surveillant 1, Surveillant 2, Informations).
//
// Fonction pure : reçoit les feuilles déjà lues (SheetJS côté navigateur) et
// rend des épreuves + créneaux volant + anomalies. Les noms ne sont PAS encore
// rapprochés de l'annuaire (voir `resoudreNoms`).
//
// Robustesse constatée sur les fichiers ICP Reims :
//  • feuilles masquées (ancienne version « DECEMBRE ») → ignorées ;
//  • en-têtes répétés, lignes vides, cellules fusionnées ;
//  • heures écrites « 08H30 », « 8h30 », « 12H15 » ;
//  • date erronée (« 09/02 » au lieu de « 09/12 ») → corrigée d'après le jour
//    de la semaine et signalée ;
//  • lignes « Surveillant volant - 8h30 à 13h15 » → créneaux volant.

import { cleEpreuve, dateCourte, joursEntre, jourSemaine, normaliserHeure } from "./temps";
import { lireLibelle, normaliserNom, trouverPersonne } from "./noms";
import type { CreneauVolant, Epreuve, NaturePoste, Personne, Poste } from "./types";

export interface FeuilleBrute {
  nom: string;
  masquee?: boolean;
  lignes: unknown[][];
}

export interface PosteImporte {
  rang: 1 | 2;
  libelle: string;
  nature: NaturePoste;
  nom: string; // nom extrait (vide si à pourvoir / secrétariat)
  coordinateur: boolean;
}

export interface EpreuveImportee extends Omit<Epreuve, "postes"> {
  postes: PosteImporte[];
  feuille: string;
  ligne: number;
}

export interface VolantImporte extends Omit<CreneauVolant, "surveillantId"> {
  nom: string;
}

export interface Anomalie {
  feuille: string;
  ligne: number;
  message: string;
}

export interface PlanningImporte {
  epreuves: EpreuveImportee[];
  volant: VolantImporte[];
  anomalies: Anomalie[];
  noms: string[]; // noms distincts rencontrés (hors coordinateur abrégé)
}

const MS_JOUR = 86_400_000;

function texte(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return "";
  return String(v).replace(/\s+/g, " ").trim();
}

/** Date de cellule → ISO, en complétant l'année si absente. */
export function lireDate(v: unknown, annee: number): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    // SheetJS renvoie parfois minuit décalé de quelques minutes ou d'un fuseau :
    // on prend la date locale puis on arrondit au jour le plus proche.
    const local = v.getTime() - v.getTimezoneOffset() * 60_000;
    return new Date(Math.round(local / MS_JOUR) * MS_JOUR).toISOString().slice(0, 10);
  }
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * MS_JOUR);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : annee;
    return `${y}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
  }
  return null;
}

function estEnTete(l: unknown[]): boolean {
  return normaliserNom(texte(l[0])) === "jour" && normaliserNom(texte(l[1])) === "date";
}

function heuresDuLibelle(s: string): [string, string] | null {
  const m = s.match(/(\d{1,2}\s*[hH:]\s*\d{0,2})\s*(?:à|a|-|–)\s*(\d{1,2}\s*[hH:]\s*\d{0,2})/);
  if (!m) return null;
  const d = normaliserHeure(m[1].replace(/\s/g, ""));
  const f = normaliserHeure(m[2].replace(/\s/g, ""));
  return d && f ? [d, f] : null;
}

/**
 * Corrige une date hors période : on garde le jour de la semaine écrit dans
 * la colonne « Jour » et on cherche, dans la période, la date correspondante
 * la plus proche de la ligne précédente.
 */
function corrigerDate(iso: string, jourEcrit: string, precedente: string | null, periode: string[]): string | null {
  if (periode.includes(iso)) return iso;
  const jn = normaliserNom(jourEcrit);
  const candidats = periode.filter((d) => jn && normaliserNom(jourSemaine(d)) === jn);
  if (candidats.length === 0) return null;
  if (!precedente) return candidats[0];
  return candidats.reduce((best, d) =>
    Math.abs(Date.parse(d) - Date.parse(precedente)) < Math.abs(Date.parse(best) - Date.parse(precedente)) ? d : best,
  );
}

export function lirePlanningClient(
  feuilles: FeuilleBrute[],
  options: { dateDebut: string; dateFin: string; aliasCoordinateur?: string[] },
): PlanningImporte {
  const periode = joursEntre(options.dateDebut, options.dateFin);
  const annee = Number(options.dateDebut.slice(0, 4));
  const alias = options.aliasCoordinateur ?? [];
  const epreuves: EpreuveImportee[] = [];
  const volant: VolantImporte[] = [];
  const anomalies: Anomalie[] = [];
  const cles = new Set<string>();
  const noms = new Set<string>();

  for (const f of feuilles) {
    if (f.masquee) continue;
    let derniereDate: string | null = null;
    let dernierJour = "";

    f.lignes.forEach((l, i) => {
      const ligne = i + 1;
      if (!l || l.every((c) => texte(c) === "" && !(c instanceof Date) && typeof c !== "number")) return;
      if (estEnTete(l)) return;

      const a = texte(l[0]);
      if (/surveillant\s+volant/i.test(a)) {
        const h = heuresDuLibelle(a);
        const qui = texte(l[8]);
        if (!h || !derniereDate) {
          anomalies.push({ feuille: f.nom, ligne, message: `Ligne volant illisible : « ${a} ».` });
          return;
        }
        volant.push({ jour: derniereDate, debut: h[0], fin: h[1], nom: qui, note: a });
        if (qui) noms.add(qui);
        return;
      }

      const brute = lireDate(l[1], annee) ?? derniereDate;
      if (!brute) return; // titre, ligne de total, etc.
      if (a) dernierJour = a;
      const iso = corrigerDate(brute, a || dernierJour, derniereDate, periode);
      if (!iso) {
        anomalies.push({ feuille: f.nom, ligne, message: `Date ${brute} hors de la session : ligne ignorée.` });
        return;
      }
      if (iso !== brute) {
        anomalies.push({ feuille: f.nom, ligne, message: `Date corrigée : ${brute.split("-").reverse().slice(0, 2).join("/")} → ${dateCourte(iso)} (d'après le jour « ${a || dernierJour} »).` });
      }
      derniereDate = iso;

      const debut = normaliserHeure(texte(l[2]));
      const fin = normaliserHeure(texte(l[3]));
      if (!debut || !fin) {
        anomalies.push({ feuille: f.nom, ligne, message: `Horaires illisibles (« ${texte(l[2])} » – « ${texte(l[3])} »).` });
        return;
      }
      const salle = texte(l[5]) || undefined;
      let cle = cleEpreuve(iso, debut, salle);
      if (cles.has(cle)) {
        let n = 2;
        while (cles.has(`${cle}#${n}`)) n++;
        cle = `${cle}#${n}`;
        anomalies.push({ feuille: f.nom, ligne, message: `Deux épreuves ${salle ?? ""} le ${dateCourte(iso)} à la même heure : conservées toutes les deux.` });
      }
      cles.add(cle);

      const postes: PosteImporte[] = [];
      ([1, 2] as const).forEach((rang) => {
        const lib = texte(l[7 + rang]);
        const lu = lireLibelle(lib, alias);
        if (!lu) return;
        postes.push({ rang, libelle: lib, ...lu });
        if (lu.nom && !lu.coordinateur) noms.add(lu.nom);
      });

      const nb = Number(texte(l[7]));
      epreuves.push({
        cle,
        jour: iso,
        debut,
        fin,
        formation: texte(l[4]) || undefined,
        salle,
        etudiants: texte(l[6]) || undefined,
        nbSurveillants: Number.isFinite(nb) && nb > 0 ? nb : undefined,
        infos: texte(l[10]) || undefined,
        postes,
        feuille: f.nom,
        ligne,
      });
    });
  }

  epreuves.sort((x, y) => (x.jour === y.jour ? (x.debut === y.debut ? (x.salle ?? "").localeCompare(y.salle ?? "") : x.debut < y.debut ? -1 : 1) : x.jour < y.jour ? -1 : 1));
  return { epreuves, volant, anomalies, noms: [...noms].sort((x, y) => x.localeCompare(y, "fr")) };
}

/**
 * Rapproche les noms de l'import avec l'annuaire. Rend les épreuves prêtes à
 * enregistrer et la liste des noms inconnus (à créer ou à associer à la main).
 */
export function resoudreNoms(
  planning: PlanningImporte,
  annuaire: Personne[],
  options: { coordinateurId?: number; alias?: Record<string, number> } = {},
): { epreuves: Epreuve[]; volant: CreneauVolant[]; inconnus: string[] } {
  const inconnus = new Set<string>();
  const resoudre = (nom: string, coordinateur: boolean): number | undefined => {
    if (coordinateur) return options.coordinateurId;
    if (!nom) return undefined;
    const p = trouverPersonne(nom, annuaire, options.alias);
    if (!p) inconnus.add(nom);
    return p?.id;
  };

  const epreuves: Epreuve[] = planning.epreuves.map((e) => ({
    cle: e.cle, jour: e.jour, debut: e.debut, fin: e.fin, formation: e.formation, salle: e.salle,
    etudiants: e.etudiants, nbSurveillants: e.nbSurveillants, infos: e.infos,
    postes: e.postes.map<Poste>((p) => ({
      rang: p.rang,
      libelle: p.libelle,
      nature: p.nature,
      surveillantId: p.nature === "a_pourvoir" || p.nature === "secretariat" ? undefined : resoudre(p.nom, p.coordinateur),
    })),
  }));
  const volant: CreneauVolant[] = planning.volant.map((v) => ({
    jour: v.jour, debut: v.debut, fin: v.fin, note: v.note,
    surveillantId: v.nom ? resoudre(v.nom, false) ?? options.coordinateurId : options.coordinateurId,
  }));
  return { epreuves, volant, inconnus: [...inconnus].sort((x, y) => x.localeCompare(y, "fr")) };
}
