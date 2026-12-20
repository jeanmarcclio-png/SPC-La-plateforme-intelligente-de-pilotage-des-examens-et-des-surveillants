// Module « Session terrain » — types du domaine (purs, sans dépendance Supabase).
// Un planning client (ex. ICP Reims) est une suite de VERSIONS ; chaque version
// contient des ÉPREUVES (une ligne du tableau client) qui portent 1 ou 2 POSTES.
// La PRÉSENCE est saisie par clé d'épreuve + rang, indépendamment des versions.

export type StatutSessionTerrain = "en_preparation" | "en_cours" | "terminee" | "archivee";
export type StatutVersion = "provisoire" | "validee" | "remplacee";
export type NaturePoste = "titulaire" | "renfort" | "remplacement" | "a_pourvoir" | "secretariat";
export type StatutPresence = "present" | "retard" | "absent" | "remplace";
export type TypeMessage = "convocation" | "modification" | "cr_matin" | "cr_journee" | "cr_semaine" | "autre";
export type StatutMessage = "brouillon" | "valide" | "envoye";
export type TypeEvenement =
  | "absence" | "retard" | "remplacement" | "renfort" | "relais"
  | "prolongation" | "candidat_absent" | "incident" | "signalement_client";

export interface Personne {
  id: number;
  nom: string; // nom complet tel que stocké dans `surveillants` (ex. « MARTIN Alice »)
  email?: string;
  telephone?: string;
}

export interface SessionTerrain {
  id: string;
  client: string;
  site?: string;
  adresse?: string;
  dateDebut: string; // ISO yyyy-mm-dd
  dateFin: string;
  coordinateurId?: number;
  missionId?: number;
  statut: StatutSessionTerrain;
}

export interface Poste {
  rang: 1 | 2;
  surveillantId?: number;
  libelle?: string; // texte d'origine du tableau client
  nature: NaturePoste;
  modifie?: boolean;
  /** Horaire réel du surveillant sur ce poste (relais, déplacement) ; sinon celui de l'épreuve. */
  debut?: string;
  fin?: string;
}

export interface Epreuve {
  cle: string; // « 2026-12-09|08:30|A04 »
  jour: string; // ISO
  debut: string; // « HH:MM »
  fin: string;
  formation?: string;
  salle?: string;
  etudiants?: string;
  nbSurveillants?: number;
  infos?: string;
  /** Note SPC, jamais exportée au client (absence, remplacement, relais…). */
  noteInterne?: string;
  postes: Poste[];
}

export interface VersionPlanning {
  id: string;
  code: string;
  statut: StatutVersion;
  baseVersionId?: string;
  sourceFichier?: string;
  note?: string;
  createdAt?: string;
  valideeLe?: string;
  epreuves: Epreuve[];
}

export interface Presence {
  cleEpreuve: string;
  rang: 1 | 2;
  statut: StatutPresence;
  remplaceParId?: number;
  dureeReelleMin?: number;
  observation?: string;
}

export interface CreneauVolant {
  jour: string;
  debut: string;
  fin: string;
  surveillantId?: number;
  note?: string;
}

export interface MembreEquipe {
  surveillantId: number;
  nouveau: boolean;
  covoiturage?: string;
  indisponibilites: string[]; // dates ISO
  note?: string;
}

export interface ExceptionPause {
  surveillantId: number;
  jour: string;
  motif?: string;
}

/**
 * Événement du journal terrain (§34) : absence, retard, remplacement, renfort,
 * relais, prolongation, candidat absent, incident, signalement client.
 * Ne modifie jamais les heures (calculées uniquement par heures.ts).
 */
export interface EvenementTerrain {
  id?: number;
  jour: string; // ISO
  /** null = événement de journée / hors salle (incident parking, signalement général…). */
  cleEpreuve?: string;
  type: TypeEvenement;
  /** Personne concernée (absente, en retard…). */
  surveillantId?: number;
  /** Qui couvre (absence / remplacement / relais). */
  remplacantId?: number;
  debut?: string; // « HH:MM »
  fin?: string;
  description?: string;
  /** Peut figurer dans un bilan/compte rendu client. Défaut false (interne). */
  visibleClient: boolean;
  createdAt?: string;
}

export interface MessageTerrain {
  id?: number;
  type: TypeMessage;
  canal: "sms" | "email";
  destinataires?: string;
  objet?: string;
  corps: string;
  statut: StatutMessage;
  surveillantId?: number;
  jour?: string;
  createdAt?: string;
}
