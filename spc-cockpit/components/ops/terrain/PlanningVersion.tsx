"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, FileUp, GitBranch, Lock, Pencil, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { Button } from "@/components/ops/Button";
import {
  accorderException, creerVersionProvisoire, modifierEpreuve, modifierPoste, supprimerVersionProvisoire, validerVersion,
} from "@/app/actions/terrain";
import type { DossierTerrain } from "@/lib/operations/terrain/donnees";
import {
  cellulesModifiees, controlerVersion, dateCourte, dateLongue, diffVersions, formatDuree, dureeMin, heureFR,
  normaliserNom, postesPourvusModifies, resumeChangements, textePoste,
  type AlerteTerrain, type ChampEpreuve, type Epreuve, type NaturePoste, type Poste,
} from "@/lib/operations/terrain";
import { ImportPlanning } from "./ImportPlanning";
import { JAUNE_MODIFIE, NomPersonne, Pastille, champ, useAgir } from "./ui";

const NATURES: { v: NaturePoste; l: string }[] = [
  { v: "titulaire", l: "Titulaire" },
  { v: "renfort", l: "Renfort (non compté)" },
  { v: "remplacement", l: "Remplacement" },
  { v: "a_pourvoir", l: "À pourvoir" },
  { v: "secretariat", l: "Secrétariat (client)" },
];

export function PlanningVersion({ dossier }: { dossier: DossierTerrain }) {
  const { session, versions, courante, base, personnes, equipe, exceptions } = dossier;
  const { enCours, agir } = useAgir();
  const [importOuvert, setImportOuvert] = useState(!courante);
  const [jour, setJour] = useState<string>("tous");
  const [recherche, setRecherche] = useState("");
  const [edition, setEdition] = useState<string | null>(null);
  const [aConfirmer, setAConfirmer] = useState<string[] | null>(null);
  const [voirChangements, setVoirChangements] = useState(false);

  const nomDe = useMemo(() => {
    const m = new Map(personnes.map((p) => [p.id, p.nom]));
    return (id: number) => m.get(id) ?? `#${id}`;
  }, [personnes]);
  const nouveaux = useMemo(() => new Set(equipe.filter((m) => m.nouveau).map((m) => m.surveillantId)), [equipe]);

  const provisoire = courante?.statut === "provisoire";
  const changements = useMemo(() => (courante && base ? diffVersions(base.epreuves, courante.epreuves, nomDe) : []), [courante, base, nomDe]);
  const jaunes = useMemo(() => cellulesModifiees(changements), [changements]);
  const alertes = useMemo(
    () => (courante ? controlerVersion(courante.epreuves, { coordinateurId: session.coordinateurId, equipe, exceptions, nomDe }) : []),
    [courante, session.coordinateurId, equipe, exceptions, nomDe],
  );
  const pourvusTouches = useMemo(
    () => (provisoire && base && courante ? postesPourvusModifies(base.epreuves, courante.epreuves, nomDe) : []),
    [provisoire, base, courante, nomDe],
  );

  const jours = useMemo(() => [...new Set((courante?.epreuves ?? []).map((e) => e.jour))].sort(), [courante]);
  const filtre = normaliserNom(recherche);
  const visibles = (courante?.epreuves ?? []).filter((e) => {
    if (jour !== "tous" && e.jour !== jour) return false;
    if (!filtre) return true;
    const texte = normaliserNom([e.salle, e.formation, ...e.postes.map((p) => textePoste(p, nomDe))].join(" "));
    return texte.includes(filtre);
  });
  const parJour = new Map<string, Epreuve[]>();
  for (const e of visibles) parJour.set(e.jour, [...(parJour.get(e.jour) ?? []), e]);

  function valider(confirmer: boolean) {
    if (!courante) return;
    agir(
      () => validerVersion(session.id, courante.id, confirmer),
      `Version ${courante.code} validée : elle devient la référence.`,
      (r) => { if (r.details?.length) setAConfirmer(r.details); },
    );
  }

  const bloquants = alertes.filter((a) => a.niveau === "bloquant");

  return (
    <div className="space-y-4">
      {/* Versions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <nav aria-label="Versions du planning" className="flex items-center gap-1.5 flex-wrap">
          {versions.map((v) => {
            const actif = v.id === courante?.id;
            return (
              <Link
                key={v.id}
                href={`?onglet=planning&version=${v.id}`}
                aria-current={actif ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold ring-1 ring-inset transition ${
                  actif ? "bg-[#0F2942] text-white ring-[#0F2942]" : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-300"
                } ${v.statut === "remplacee" && !actif ? "opacity-60" : ""}`}
              >
                {v.code}
                {v.statut === "validee" && <ShieldCheck className="w-3.5 h-3.5" aria-label="validée" />}
                {v.statut === "provisoire" && <span className={`text-[10px] font-bold uppercase ${actif ? "text-amber-200" : "text-amber-600"}`}>provisoire</span>}
              </Link>
            );
          })}
          {versions.length === 0 && <span className="text-[13px] text-slate-500">Aucune version : importez le planning du client.</span>}
        </nav>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="secondary" size="sm" onClick={() => setImportOuvert((o) => !o)}><FileUp className="w-4 h-4" /> Importer un planning Excel</Button>
          {dossier.reference && !versions.some((v) => v.statut === "provisoire") && (
            <Button variant="secondary" size="sm" disabled={enCours} onClick={() => agir(() => creerVersionProvisoire(session.id), "Version provisoire ouverte")}>
              <GitBranch className="w-4 h-4" /> Ouvrir une version provisoire
            </Button>
          )}
          {provisoire && (
            <>
              <Button variant="danger" size="sm" disabled={enCours} onClick={() => { if (confirm(`Abandonner la version provisoire ${courante!.code} ? Ses modifications seront perdues.`)) agir(() => supprimerVersionProvisoire(courante!.id), "Version provisoire abandonnée"); }}>
                <Trash2 className="w-4 h-4" /> Abandonner
              </Button>
              <Button size="sm" disabled={enCours || bloquants.length > 0} onClick={() => valider(false)} title={bloquants.length ? "Traitez d'abord les points bloquants" : undefined}>
                <CheckCircle2 className="w-4 h-4" /> Valider {courante!.code}
              </Button>
            </>
          )}
        </div>
      </div>

      {importOuvert && <ImportPlanning dossier={dossier} onFermer={() => setImportOuvert(false)} />}

      {/* Bandeau provisoire */}
      {provisoire && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3.5" aria-live="polite">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <p className="text-[13px] text-amber-900">
              <strong>Version provisoire {courante!.code}</strong>
              {base ? <> — {changements.length} modification(s) par rapport à {base.code}, surlignée(s) en jaune.</> : null}{" "}
              Rien n&apos;est pris en compte tant que vous ne l&apos;avez pas validée.
            </p>
            {changements.length > 0 && (
              <button type="button" onClick={() => setVoirChangements((v) => !v)} className="text-[12.5px] font-semibold text-amber-800 underline underline-offset-2">
                {voirChangements ? "Masquer le détail" : "Voir le détail"}
              </button>
            )}
          </div>
          {voirChangements && (
            <ul className="mt-2 space-y-0.5 text-[12.5px] text-amber-900 list-disc pl-5">
              {resumeChangements(changements).map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          )}
        </section>
      )}

      {/* Confirmation des postes déjà pourvus */}
      {aConfirmer && (
        <section role="alertdialog" aria-labelledby="titre-confirmer" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5">
          <div className="flex items-start justify-between gap-3">
            <h3 id="titre-confirmer" className="text-[13.5px] font-bold text-rose-800">À confirmer avant validation</h3>
            <button type="button" onClick={() => setAConfirmer(null)} aria-label="Fermer" className="p-1 rounded hover:bg-rose-100"><X className="w-4 h-4 text-rose-700" /></button>
          </div>
          <ul className="mt-1.5 list-disc pl-5 text-[12.5px] text-rose-900 space-y-0.5">{aConfirmer.map((d, i) => <li key={i}>{d}</li>)}</ul>
          {pourvusTouches.length > 0 && bloquants.length === 0 && (
            <div className="mt-3 flex justify-end">
              <Button size="sm" disabled={enCours} onClick={() => { setAConfirmer(null); valider(true); }}>Je confirme ces changements et je valide</Button>
            </div>
          )}
        </section>
      )}

      {/* Contrôles */}
      {courante && <Controles alertes={alertes} pourvus={pourvusTouches} sessionId={session.id} />}

      {/* Filtres */}
      {courante && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex items-center gap-1.5 relative overflow-x-auto pb-1 -mb-1" role="tablist" aria-label="Jours">
            {["tous", ...jours].map((j) => (
              <button
                key={j}
                role="tab"
                aria-selected={jour === j}
                onClick={() => setJour(j)}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold ring-1 ring-inset ${jour === j ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-300"}`}
              >
                {j === "tous" ? "Tous les jours" : dateCourte(j)}
              </button>
            ))}
          </div>
          <label className="relative sm:ml-auto sm:w-72">
            <span className="sr-only">Rechercher un surveillant, une salle</span>
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Surveillant, salle, formation…" className={`${champ} pl-8`} />
          </label>
        </div>
      )}

      {/* Tableau */}
      {courante && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm relative overflow-x-auto">
          <table className="w-full min-w-[980px] text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
              <tr>
                <th scope="col" className="text-left font-semibold px-3 py-2.5 w-[110px]">Horaires</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">Formation</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">Salle</th>
                <th scope="col" className="text-right font-semibold px-3 py-2.5">Étud.</th>
                <th scope="col" className="text-right font-semibold px-3 py-2.5">Nb</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">Surveillant 1</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">Surveillant 2</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">Informations</th>
                {provisoire && <th scope="col" className="px-2 py-2.5"><span className="sr-only">Modifier</span></th>}
              </tr>
            </thead>
            <tbody>
              {[...parJour.entries()].map(([j, eps]) => {
                const volant = dossier.volant.filter((v) => v.jour === j);
                const heures = eps.reduce((s, e) => s + e.postes.filter((p) => p.surveillantId != null && (p.nature === "titulaire" || (p.nature === "remplacement" && p.surveillantId !== session.coordinateurId))).length * dureeMin(e.debut, e.fin), 0);
                return (
                  <Fragment key={j}>
                    <tr className="bg-[#0F2942]/[0.04]">
                      <th scope="rowgroup" colSpan={provisoire ? 9 : 8} className="text-left px-3 py-2 text-[12.5px] font-bold text-slate-800 first-letter:uppercase">
                        {dateLongue(j)} <span className="font-medium text-slate-500 normal-case">· {eps.length} épreuve(s) · {formatDuree(heures)} de surveillance</span>
                      </th>
                    </tr>
                    {eps.map((e) => (
                      <LigneEpreuve
                        key={e.cle}
                        e={e}
                        jaunes={jaunes}
                        nomDe={nomDe}
                        nouveaux={nouveaux}
                        provisoire={provisoire}
                        enEdition={edition === e.cle}
                        onEditer={() => setEdition(edition === e.cle ? null : e.cle)}
                        versionId={courante.id}
                        personnes={personnes}
                      />
                    ))}
                    {volant.map((v) => (
                      <tr key={`v-${v.jour}-${v.debut}`} className="border-t border-slate-100 bg-indigo-50/40">
                        <td className="px-3 py-2 tabular-nums text-slate-700">{heureFR(v.debut)}–{heureFR(v.fin)}</td>
                        <td colSpan={4} className="px-3 py-2 font-semibold text-indigo-800">Surveillant volant</td>
                        <td colSpan={provisoire ? 4 : 3} className="px-3 py-2">{v.surveillantId != null ? nomDe(v.surveillantId) : "—"} <span className="text-slate-500">· {formatDuree(dureeMin(v.debut, v.fin))}</span></td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
              {visibles.length === 0 && (
                <tr><td colSpan={9} className="px-3 py-10 text-center text-slate-500">Aucune épreuve ne correspond au filtre.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Controles({ alertes, pourvus, sessionId }: { alertes: AlerteTerrain[]; pourvus: AlerteTerrain[]; sessionId: string }) {
  const { enCours, agir } = useAgir();
  const toutes = [...alertes, ...pourvus];
  if (toutes.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[13px] text-emerald-800">
        <CheckCircle2 className="w-4 h-4" /> Aucun point bloquant : postes couverts, pauses d&apos;1h respectées, aucun chevauchement.
      </p>
    );
  }
  const bloq = toutes.filter((a) => a.niveau === "bloquant");
  const att = toutes.filter((a) => a.niveau === "attention");
  return (
    <details className="rounded-2xl border border-slate-200/80 bg-white shadow-sm" open={bloq.length > 0}>
      <summary className="cursor-pointer list-none px-4 py-3 flex items-center gap-2.5 text-[13px] font-semibold text-slate-800">
        <AlertTriangle className={`w-4 h-4 ${bloq.length ? "text-rose-600" : "text-amber-600"}`} />
        Contrôles de cohérence
        {bloq.length > 0 && <Pastille ton="critique">{bloq.length} bloquant(s)</Pastille>}
        {att.length > 0 && <Pastille ton="attention">{att.length} à arbitrer</Pastille>}
      </summary>
      <ul className="border-t border-slate-100 divide-y divide-slate-100">
        {[...bloq, ...att].map((a, i) => (
          <li key={i} className="px-4 py-2.5 flex items-start justify-between gap-3 text-[12.5px]">
            <span className={a.niveau === "bloquant" ? "text-rose-800" : "text-amber-800"}>{a.message}</span>
            {(a.code === "pause_insuffisante" || a.code === "chevauchement") && a.surveillantId != null && a.jour && (
              <Button
                size="sm"
                variant="secondary"
                disabled={enCours}
                onClick={() => {
                  const motif = prompt("Motif de l'exception (ex. déplacement sur absence) :", "");
                  if (motif !== null) agir(() => accorderException(sessionId, a.surveillantId!, a.jour!, motif), "Exception accordée");
                }}
              >
                Accorder l&apos;exception
              </Button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function LigneEpreuve({
  e, jaunes, nomDe, nouveaux, provisoire, enEdition, onEditer, versionId, personnes,
}: {
  e: Epreuve;
  jaunes: Set<string>;
  nomDe: (id: number) => string;
  nouveaux: Set<number>;
  provisoire: boolean;
  enEdition: boolean;
  onEditer: () => void;
  versionId: string;
  personnes: { id: number; nom: string }[];
}) {
  const ajout = jaunes.has(`${e.cle}|*`);
  const fond = (c: ChampEpreuve) => (ajout || jaunes.has(`${e.cle}|${c}`) ? { background: JAUNE_MODIFIE } : undefined);
  const poste = (r: 1 | 2) => e.postes.find((p) => p.rang === r);

  return (
    <>
      <tr className="border-t border-slate-100 align-top hover:bg-slate-50/60">
        <td className="px-3 py-2 tabular-nums text-slate-700 whitespace-nowrap" style={fond("fin")}>{heureFR(e.debut)}–{heureFR(e.fin)}</td>
        <td className="px-3 py-2 text-slate-700" style={fond("formation")}>{e.formation ?? "—"}</td>
        <td className="px-3 py-2 font-semibold text-slate-900">{e.salle ?? "—"}</td>
        <td className="px-3 py-2 text-right tabular-nums text-slate-600" style={fond("etudiants")}>{e.etudiants ?? ""}</td>
        <td className="px-3 py-2 text-right tabular-nums text-slate-600" style={fond("nbSurveillants")}>{e.nbSurveillants ?? ""}</td>
        {([1, 2] as const).map((r) => (
          <td key={r} className="px-3 py-2" style={fond(r === 1 ? "poste1" : "poste2")}>
            <CellulePoste p={poste(r)} nomDe={nomDe} nouveaux={nouveaux} />
          </td>
        ))}
        <td className="px-3 py-2 text-slate-500 max-w-[320px]" style={fond("infos")}>
          {e.infos ? <span className="line-clamp-3" title={e.infos}>{e.infos}</span> : null}
          {e.noteInterne && (
            <span className="mt-1 flex items-start gap-1 text-[11.5px] italic text-slate-400" title="Note interne SPC — jamais exportée au client">
              <Lock className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
              <span className="line-clamp-2">{e.noteInterne}</span>
            </span>
          )}
        </td>
        {provisoire && (
          <td className="px-2 py-2">
            <button type="button" onClick={onEditer} aria-expanded={enEdition} aria-label={`Modifier ${e.salle} ${heureFR(e.debut)}`} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800">
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </td>
        )}
      </tr>
      {enEdition && (
        <tr className="bg-indigo-50/40">
          <td colSpan={9} className="px-3 py-3">
            <EditeurEpreuve e={e} versionId={versionId} personnes={personnes} onFermer={onEditer} />
          </td>
        </tr>
      )}
    </>
  );
}

function CellulePoste({ p, nomDe, nouveaux }: { p?: Poste; nomDe: (id: number) => string; nouveaux: Set<number> }) {
  if (!p) return <span className="text-slate-300">—</span>;
  if (p.nature === "a_pourvoir") return <Pastille ton="critique">À pourvoir</Pastille>;
  if (p.nature === "secretariat") return <span className="text-slate-500 italic">{p.libelle ?? "Secrétariat"}</span>;
  const nom = p.surveillantId != null ? nomDe(p.surveillantId) : p.libelle ?? "?";
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <NomPersonne nom={nom} nouveau={p.surveillantId != null && nouveaux.has(p.surveillantId)} />
      {p.nature === "renfort" && <Pastille ton="neutre">renfort</Pastille>}
      {p.nature === "remplacement" && <Pastille ton="info">remplacement</Pastille>}
    </span>
  );
}

function EditeurEpreuve({ e, versionId, personnes, onFermer }: { e: Epreuve; versionId: string; personnes: { id: number; nom: string }[]; onFermer: () => void }) {
  const { enCours, agir } = useAgir();
  const init = (r: 1 | 2) => {
    const p = e.postes.find((x) => x.rang === r);
    return { surveillantId: p?.surveillantId ?? null, nature: (p?.nature ?? "") as NaturePoste | "" };
  };
  const [fin, setFin] = useState(e.fin);
  const [infos, setInfos] = useState(e.infos ?? "");
  const [noteInterne, setNoteInterne] = useState(e.noteInterne ?? "");
  const [p1, setP1] = useState(init(1));
  const [p2, setP2] = useState(init(2));

  function enregistrer() {
    agir(async () => {
      if (fin !== e.fin || infos !== (e.infos ?? "") || noteInterne !== (e.noteInterne ?? "")) {
        const r = await modifierEpreuve(versionId, e.cle, { fin, infos, noteInterne });
        if (r.error) return r;
      }
      for (const [rang, val, ini] of [[1, p1, init(1)], [2, p2, init(2)]] as const) {
        if (val.surveillantId === ini.surveillantId && val.nature === ini.nature) continue;
        const r = await modifierPoste(versionId, e.cle, rang, val.nature ? { surveillantId: val.surveillantId, nature: val.nature } : null);
        if (r.error) return r;
      }
      onFermer();
      return {};
    }, "Modification enregistrée dans la version provisoire");
  }

  const selecteur = (val: typeof p1, set: (v: typeof p1) => void, rang: 1 | 2) => (
    <fieldset className="grid grid-cols-[1fr_auto] gap-1.5">
      <legend className="text-[11.5px] font-semibold text-slate-600 mb-1">Surveillant {rang}</legend>
      <select aria-label={`Surveillant ${rang}`} className={champ} value={val.surveillantId ?? ""} onChange={(ev) => set({ surveillantId: ev.target.value ? Number(ev.target.value) : null, nature: val.nature || "titulaire" })}>
        <option value="">— personne —</option>
        {personnes.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
      </select>
      <select aria-label={`Nature du poste ${rang}`} className={champ} value={val.nature} onChange={(ev) => set({ ...val, nature: ev.target.value as NaturePoste | "" })}>
        <option value="">(aucun poste)</option>
        {NATURES.map((n) => <option key={n.v} value={n.v}>{n.l}</option>)}
      </select>
    </fieldset>
  );

  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-[120px_1fr_1fr] lg:grid-cols-[120px_1fr_1fr_1.2fr_auto] items-end">
        <label className="text-[11.5px] font-semibold text-slate-600">Fin<input className={champ} value={fin} onChange={(ev) => setFin(ev.target.value)} placeholder="12h15" /></label>
        {selecteur(p1, setP1, 1)}
        {selecteur(p2, setP2, 2)}
        <label className="text-[11.5px] font-semibold text-slate-600">Informations<input className={champ} value={infos} onChange={(ev) => setInfos(ev.target.value)} /></label>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={onFermer}>Annuler</Button>
          <Button size="sm" disabled={enCours} onClick={enregistrer}>Enregistrer</Button>
        </div>
      </div>
      <label className="block rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-amber-900">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          Note interne SPC
          <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700 ring-1 ring-inset ring-amber-300/70">
            Interne – non exportée
          </span>
        </span>
        <input
          className={`${champ} mt-1.5 bg-white`}
          value={noteInterne}
          onChange={(ev) => setNoteInterne(ev.target.value)}
          placeholder="Ex. remplacement, relais, heures comptées ailleurs…"
        />
      </label>
    </div>
  );
}
