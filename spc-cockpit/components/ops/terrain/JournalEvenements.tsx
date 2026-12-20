"use client";

// Journal d'événements terrain (§34) — source unique pour compter et raconter
// ce qui s'est passé sur une session (absence, retard, remplacement, renfort,
// relais, prolongation, candidat absent, incident, signalement client).
//
// Règle non négociable : ce composant ne calcule JAMAIS d'heures. Les heures
// restent affichées par l'onglet « Heures » (calculerHeures). Les seules
// durées ici (horaires affichés) viennent de temps.ts.

import { useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2, Lock, Pencil, Plus, Sparkles, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ops/Button";
import { ajouterEvenement, modifierEvenement, supprimerEvenement, type SaisieEvenement } from "@/app/actions/terrain";
import type { DossierTerrain } from "@/lib/operations/terrain/donnees";
import {
  LIBELLES_EVENEMENT, TONS_EVENEMENT, TYPES_EVENEMENT,
  controlerEvenements, dateCourte, dateLongue, evenementsSuggeres, heureFR, joursEntre, syntheseEvenements,
  type EvenementSuggere, type Epreuve, type EvenementTerrain, type TypeEvenement,
} from "@/lib/operations/terrain";
import { NomPersonne, Pastille, champ, useAgir } from "./ui";

function KPI({ label, valeur, sub, ton }: { label: string; valeur: React.ReactNode; sub?: string; ton?: string }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 min-w-0">
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-0.5 text-[20px] font-bold tabular-nums leading-tight ${ton ?? "text-slate-900"}`}>{valeur}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

const TOUS = "tous" as const;
type Filtre = TypeEvenement | typeof TOUS;

export function JournalEvenements({ dossier }: { dossier: DossierTerrain }) {
  const { session, reference, presences, evenements, personnes } = dossier;
  const { agir, enCours } = useAgir();
  const [filtre, setFiltre] = useState<Filtre>(TOUS);
  const [formulaireOuvert, setFormulaireOuvert] = useState<{ mode: "ajout" | "modif"; evt?: EvenementTerrain } | null>(null);

  const epreuves = useMemo(() => reference?.epreuves ?? [], [reference]);
  const epreuveDe = useMemo(() => new Map(epreuves.map((e) => [e.cle, e])), [epreuves]);
  const nomDe = (id?: number) => (id == null ? undefined : personnes.find((p) => p.id === id)?.nom ?? `#${id}`);

  const synthese = useMemo(() => syntheseEvenements(evenements), [evenements]);
  const alertes = useMemo(() => controlerEvenements(evenements, epreuves, presences), [evenements, epreuves, presences]);
  const suggestions = useMemo(() => evenementsSuggeres(epreuves, presences, evenements), [epreuves, presences, evenements]);

  const filtres = evenements.filter((e) => filtre === TOUS || e.type === filtre);
  const parJour = useMemo(() => {
    const m = new Map<string, EvenementTerrain[]>();
    for (const e of filtres) m.set(e.jour, [...(m.get(e.jour) ?? []), e]);
    return [...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }, [filtres]);

  function supprimer(e: EvenementTerrain) {
    if (e.id == null) return;
    agir(() => supprimerEvenement(session.id, e.id!), `${LIBELLES_EVENEMENT[e.type]} retiré(e) du journal`);
  }

  function ajouterSuggestion(s: EvenementSuggere) {
    agir(
      () => ajouterEvenement(session.id, {
        jour: s.jour, cleEpreuve: s.cleEpreuve, type: s.type, surveillantId: s.surveillantId,
        remplacantId: s.remplacantId ?? null, description: s.description, visibleClient: false,
      }),
      `${LIBELLES_EVENEMENT[s.type]} ajouté(e) au journal`,
    );
  }

  return (
    <div className="space-y-4">
      {/* Bandeau de synthèse */}
      <section aria-label="Synthèse des événements" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <KPI label="Absences" valeur={synthese.absences} sub={synthese.absences ? `dont ${synthese.absencesCouvertes} couverte(s)` : undefined} ton={synthese.absencesNonCouvertes ? "text-rose-600" : "text-slate-900"} />
        <KPI label="Non couvertes" valeur={synthese.absencesNonCouvertes} ton={synthese.absencesNonCouvertes ? "text-rose-600" : "text-slate-400"} />
        <KPI label="Retards" valeur={synthese.retards} ton={synthese.retards ? "text-amber-600" : "text-slate-400"} />
        <KPI label="Remplacements / relais" valeur={synthese.parType.remplacement + synthese.parType.relais} />
        <KPI label="Incidents" valeur={synthese.incidents} ton={synthese.incidents ? "text-rose-600" : "text-slate-400"} />
        <KPI label="Signalements client" valeur={synthese.signalements} ton={synthese.signalements ? "text-amber-600" : "text-slate-400"} />
      </section>

      {/* Alertes de cohérence */}
      {alertes.length === 0 ? (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[13px] text-emerald-800">
          <CheckCircle2 className="w-4 h-4" /> Journal cohérent avec la présence et la version de référence.
        </p>
      ) : (
        <details className="rounded-2xl border border-slate-200/80 bg-white shadow-sm" open>
          <summary className="cursor-pointer list-none px-4 py-3 flex items-center gap-2.5 text-[13px] font-semibold text-slate-800">
            <AlertTriangle className="w-4 h-4 text-amber-600" /> Alertes de cohérence
            <Pastille ton="attention">{alertes.length} à vérifier</Pastille>
          </summary>
          <ul className="border-t border-slate-100 divide-y divide-slate-100">
            {alertes.map((a, i) => (
              <li key={i} className="px-4 py-2.5 text-[12.5px] text-amber-800">{a.message}</li>
            ))}
          </ul>
        </details>
      )}

      {/* Suggestions depuis la présence */}
      {suggestions.length > 0 && (
        <section aria-labelledby="titre-suggestions" className="rounded-2xl border border-indigo-200/70 bg-indigo-50/40 shadow-sm">
          <div className="px-4 pt-3 pb-2 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-600" />
            <h3 id="titre-suggestions" className="text-[13.5px] font-bold text-slate-900">Suggestions depuis la présence</h3>
            <Pastille ton="accent">{suggestions.length}</Pastille>
          </div>
          <ul className="divide-y divide-indigo-100">
            {suggestions.map((s, i) => {
              const e = epreuveDe.get(s.cleEpreuve);
              return (
                <li key={i} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                  <span>
                    <Pastille ton={TONS_EVENEMENT[s.type]}>{LIBELLES_EVENEMENT[s.type]}</Pastille>{" "}
                    <strong className="text-slate-800">{nomDe(s.surveillantId) ?? `#${s.surveillantId}`}</strong>
                    {" · "}{dateCourte(s.jour)}{e?.salle ? ` · ${e.salle}` : ""}
                    {s.remplacantId != null && <> · remplacé(e) par <strong>{nomDe(s.remplacantId)}</strong></>}
                  </span>
                  <Button size="sm" variant="secondary" disabled={enCours} onClick={() => ajouterSuggestion(s)}>
                    <Plus className="w-3.5 h-3.5" /> Ajouter au journal
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Filtre + nouvel événement */}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="filtre-evenements" className="sr-only">Filtrer par type</label>
        <select id="filtre-evenements" className={`${champ} w-auto`} value={filtre} onChange={(e) => setFiltre(e.target.value as Filtre)}>
          <option value={TOUS}>Tous les types</option>
          {TYPES_EVENEMENT.map((t) => <option key={t} value={t}>{LIBELLES_EVENEMENT[t]}</option>)}
        </select>
        <Button size="sm" variant="accent" className="ml-auto" onClick={() => setFormulaireOuvert({ mode: "ajout" })}>
          <Plus className="w-4 h-4" /> Nouvel événement
        </Button>
      </div>

      {formulaireOuvert && (
        <FormulaireEvenement
          sessionId={session.id}
          dateDebut={session.dateDebut}
          dateFin={session.dateFin}
          epreuves={epreuves}
          personnes={personnes}
          evt={formulaireOuvert.evt}
          onFerme={() => setFormulaireOuvert(null)}
        />
      )}

      {/* Liste groupée par jour */}
      {parJour.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-[13px] text-slate-500">
          Aucun événement {filtre !== TOUS ? `de type « ${LIBELLES_EVENEMENT[filtre]} » ` : ""}au journal.
        </p>
      ) : (
        <div className="space-y-3">
          {parJour.map(([jour, evts]) => (
            <section key={jour} aria-label={dateLongue(jour)} className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="flex items-center gap-2 px-4 pt-3 pb-2.5 border-b border-slate-100">
                <CalendarClock className="w-4 h-4 text-slate-400" />
                <h4 className="text-[13.5px] font-bold text-slate-900 first-letter:uppercase">{dateLongue(jour)}</h4>
                <span className="text-[12px] text-slate-500">{evts.length} événement{evts.length > 1 ? "s" : ""}</span>
              </div>
              <ul className="divide-y divide-slate-100">
                {evts.map((e) => {
                  const ep: Epreuve | undefined = e.cleEpreuve ? epreuveDe.get(e.cleEpreuve) : undefined;
                  const debut = e.debut ?? ep?.debut;
                  const fin = e.fin ?? ep?.fin;
                  return (
                    <li key={e.id ?? `${e.jour}-${e.type}-${e.description}`} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-[12.5px]">
                      <div className="flex flex-col gap-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Pastille ton={TONS_EVENEMENT[e.type]}>{LIBELLES_EVENEMENT[e.type]}</Pastille>
                          {debut && fin && <span className="tabular-nums text-slate-600">{heureFR(debut)}–{heureFR(fin)}</span>}
                          {ep?.salle && <span className="font-semibold text-slate-800">{ep.salle}</span>}
                          {e.visibleClient ? (
                            <Pastille ton="info">Visible client</Pastille>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400"><Lock className="w-3 h-3" /> Interne</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-slate-700">
                          {e.surveillantId != null && <NomPersonne nom={nomDe(e.surveillantId) ?? `#${e.surveillantId}`} />}
                          {e.remplacantId != null && <span className="inline-flex items-center gap-1 text-slate-500"><Users className="w-3.5 h-3.5" /> couvert par <NomPersonne nom={nomDe(e.remplacantId) ?? `#${e.remplacantId}`} /></span>}
                        </div>
                        {e.description && <p className="text-slate-600">{e.description}</p>}
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button type="button" aria-label="Modifier l'événement" disabled={enCours} onClick={() => setFormulaireOuvert({ mode: "modif", evt: e })} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" aria-label="Supprimer l'événement" disabled={enCours} onClick={() => supprimer(e)} className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

const TYPES_AVEC_REMPLACANT: TypeEvenement[] = ["absence", "remplacement", "relais"];

function FormulaireEvenement({
  sessionId, dateDebut, dateFin, epreuves, personnes, evt, onFerme,
}: {
  sessionId: string; dateDebut: string; dateFin: string; epreuves: Epreuve[];
  personnes: { id: number; nom: string }[]; evt?: EvenementTerrain; onFerme: () => void;
}) {
  const { enCours, agir } = useAgir();
  const jours = joursEntre(dateDebut, dateFin);
  const [jour, setJour] = useState(evt?.jour ?? jours[0] ?? dateDebut);
  const [cleEpreuve, setCleEpreuve] = useState(evt?.cleEpreuve ?? "");
  const [type, setType] = useState<TypeEvenement>(evt?.type ?? "absence");
  const [surveillantId, setSurveillantId] = useState<number | "">(evt?.surveillantId ?? "");
  const [remplacantId, setRemplacantId] = useState<number | "">(evt?.remplacantId ?? "");
  const [debut, setDebut] = useState(evt?.debut ?? "");
  const [fin, setFin] = useState(evt?.fin ?? "");
  const [description, setDescription] = useState(evt?.description ?? "");
  const [visibleClient, setVisibleClient] = useState(evt?.visibleClient ?? false);

  const epreuvesDuJour = epreuves.filter((e) => e.jour === jour);

  function soumettre(formulaire: React.FormEvent) {
    formulaire.preventDefault();
    const saisie: SaisieEvenement = {
      jour, cleEpreuve: cleEpreuve || null, type,
      surveillantId: surveillantId === "" ? null : surveillantId,
      remplacantId: TYPES_AVEC_REMPLACANT.includes(type) && remplacantId !== "" ? remplacantId : null,
      debut: debut || null, fin: fin || null, description: description || null, visibleClient,
    };
    agir(
      () => (evt?.id != null ? modifierEvenement(sessionId, evt.id, saisie) : ajouterEvenement(sessionId, saisie)),
      evt ? "Événement modifié" : "Événement ajouté au journal",
      () => undefined,
    );
    onFerme();
  }

  return (
    <form onSubmit={soumettre} aria-label={evt ? "Modifier un événement" : "Ajouter un événement au journal"} className="rounded-2xl border border-slate-200/80 bg-white shadow-sm p-4 space-y-3">
      <h3 className="text-[13.5px] font-bold text-slate-900">{evt ? "Modifier l'événement" : "Nouvel événement"}</h3>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <label className="text-[12px] font-semibold text-slate-600 space-y-1">
          Jour
          <select className={champ} value={jour} onChange={(e) => { setJour(e.target.value); setCleEpreuve(""); }} required>
            {jours.map((j) => <option key={j} value={j}>{dateCourte(j)}</option>)}
          </select>
        </label>
        <label className="text-[12px] font-semibold text-slate-600 space-y-1">
          Épreuve (optionnel)
          <select className={champ} value={cleEpreuve} onChange={(e) => setCleEpreuve(e.target.value)}>
            <option value="">Aucune (journée / hors salle)</option>
            {epreuvesDuJour.map((e) => <option key={e.cle} value={e.cle}>{heureFR(e.debut)}–{heureFR(e.fin)} · {e.salle ?? "—"}</option>)}
          </select>
        </label>
        <label className="text-[12px] font-semibold text-slate-600 space-y-1">
          Type
          <select className={champ} value={type} onChange={(e) => setType(e.target.value as TypeEvenement)} required>
            {TYPES_EVENEMENT.map((t) => <option key={t} value={t}>{LIBELLES_EVENEMENT[t]}</option>)}
          </select>
        </label>
        <label className="text-[12px] font-semibold text-slate-600 space-y-1">
          Surveillant concerné
          <select className={champ} value={surveillantId} onChange={(e) => setSurveillantId(e.target.value ? Number(e.target.value) : "")}>
            <option value="">—</option>
            {personnes.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
          </select>
        </label>
        {TYPES_AVEC_REMPLACANT.includes(type) && (
          <label className="text-[12px] font-semibold text-slate-600 space-y-1">
            Remplaçant / relais
            <select className={champ} value={remplacantId} onChange={(e) => setRemplacantId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">—</option>
              {personnes.filter((p) => p.id !== surveillantId).map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select>
          </label>
        )}
        <label className="text-[12px] font-semibold text-slate-600 space-y-1">
          Début (optionnel)
          <input className={champ} value={debut} placeholder="08h30" onChange={(e) => setDebut(e.target.value)} />
        </label>
        <label className="text-[12px] font-semibold text-slate-600 space-y-1">
          Fin (optionnel)
          <input className={champ} value={fin} placeholder="09h15" onChange={(e) => setFin(e.target.value)} />
        </label>
      </div>
      <label className="block text-[12px] font-semibold text-slate-600 space-y-1">
        Description
        <textarea className={champ} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="flex items-center gap-2 text-[12.5px] text-slate-700">
        <input type="checkbox" className="w-4 h-4 accent-blue-700" checked={visibleClient} onChange={(e) => setVisibleClient(e.target.checked)} />
        Peut figurer dans un bilan client
      </label>
      <div className="flex items-center gap-2 pt-1">
        <Button type="submit" size="sm" variant="accent" disabled={enCours}>{evt ? "Enregistrer" : "Ajouter au journal"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onFerme}>Annuler</Button>
      </div>
    </form>
  );
}
