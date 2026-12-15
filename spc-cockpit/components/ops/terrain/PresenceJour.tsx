"use client";

import { useMemo, useState } from "react";
import { CheckCheck, Download, Eraser } from "lucide-react";
import { Button } from "@/components/ops/Button";
import { enregistrerPresence, toutPresent } from "@/app/actions/terrain";
import type { DossierTerrain } from "@/lib/operations/terrain/donnees";
import {
  calculerHeures, dateCourte, dateLongue, dureeMin, formatDuree, heureFR, parseHeure,
  type Epreuve, type Poste, type Presence, type StatutPresence,
} from "@/lib/operations/terrain";
import { NomPersonne, champ, telechargerCSV, useAgir } from "./ui";

const STATUTS: { v: StatutPresence; l: string; cls: string }[] = [
  { v: "present", l: "Présent", cls: "bg-emerald-600 text-white ring-emerald-600" },
  { v: "retard", l: "Retard", cls: "bg-amber-500 text-white ring-amber-500" },
  { v: "absent", l: "Absent", cls: "bg-rose-600 text-white ring-rose-600" },
  { v: "remplace", l: "Remplacé", cls: "bg-sky-600 text-white ring-sky-600" },
];

/** « 2h45 », « 2:45 », « 165 » → minutes. */
function lireDuree(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  return parseHeure(s);
}

type Periode = "matin" | "apm";
const periodeDe = (e: Epreuve): Periode => (e.debut < "12:00" ? "matin" : "apm");
const NATURES: Record<string, string> = {
  titulaire: "Titulaire", renfort: "Renfort", remplacement: "Remplacement", a_pourvoir: "À pourvoir", secretariat: "Secrétariat",
};

function KPI({ label, valeur, ton, className = "" }: { label: string; valeur: React.ReactNode; ton?: string; className?: string }) {
  return (
    <div className={`rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 min-w-0 ${className}`}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-0.5 text-[20px] font-bold tabular-nums leading-tight ${ton ?? "text-slate-900"}`}>{valeur}</div>
    </div>
  );
}

export function PresenceJour({ dossier, jourInitial }: { dossier: DossierTerrain; jourInitial?: string }) {
  const { session, reference, presences, personnes, equipe } = dossier;
  const { enCours, agir } = useAgir();
  const jours = useMemo(() => [...new Set((reference?.epreuves ?? []).map((e) => e.jour))].sort(), [reference]);
  const [jour, setJour] = useState(jourInitial && jours.includes(jourInitial) ? jourInitial : jours[0]);
  const nomDe = useMemo(() => {
    const m = new Map(personnes.map((p) => [p.id, p.nom]));
    return (id: number) => m.get(id) ?? `#${id}`;
  }, [personnes]);
  const nouveaux = new Set(equipe.filter((m) => m.nouveau).map((m) => m.surveillantId));
  const presenceDe = new Map(presences.map((p) => [`${p.cleEpreuve}#${p.rang}`, p]));

  if (!reference) {
    return <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-[13px] text-slate-500">Validez une version du planning pour saisir la présence.</p>;
  }

  // Postes à émarger d'un jour (les renforts du volant ne s'émargent pas).
  const postesDu = (j: string) => reference.epreuves
    .filter((e) => e.jour === j)
    .flatMap((e) => e.postes.filter((p) => p.surveillantId != null && p.nature !== "secretariat").map((p) => ({ e, p })))
    .sort((a, b) => (a.e.debut === b.e.debut ? (a.e.salle ?? "").localeCompare(b.e.salle ?? "") : a.e.debut < b.e.debut ? -1 : 1));
  const etatDu = (j: string): "complet" | "partiel" | "vide" => {
    const l = postesDu(j).filter(({ p }) => p.nature !== "renfort");
    const n = l.filter(({ e, p }) => presenceDe.has(`${e.cle}#${p.rang}`)).length;
    return l.length && n === l.length ? "complet" : n ? "partiel" : "vide";
  };

  const lignes = postesDu(jour);
  const aEmarger = lignes.filter(({ p }) => p.nature !== "renfort");
  const statuts = aEmarger.map(({ e, p }) => presenceDe.get(`${e.cle}#${p.rang}`)?.statut);
  const compte = (st: StatutPresence) => statuts.filter((x) => x === st).length;
  const saisis = statuts.filter(Boolean).length;
  const volantDuJour = dossier.volantReference.filter((v) => v.jour === jour);
  const bilan = calculerHeures(reference.epreuves.filter((e) => e.jour === jour), presences, volantDuJour, session.coordinateurId);
  const sallesDuJour = new Set(lignes.map(({ e }) => e.salle).filter(Boolean)).size;

  function exporter() {
    const entete = ["Jour", "Demi-journée", "Début", "Fin", "Salle", "Formation", "Surveillant", "Rôle", "Présence", "Remplacé par", "Durée prévue", "Durée réelle", "Observation"];
    const rows = reference!.epreuves
      .flatMap((e) => e.postes.filter((p) => p.surveillantId != null && p.nature !== "secretariat").map((p) => ({ e, p })))
      .sort((a, b) => (a.e.jour + a.e.debut + (a.e.salle ?? "")).localeCompare(b.e.jour + b.e.debut + (b.e.salle ?? "")))
      .map(({ e, p }) => {
        const pr = presenceDe.get(`${e.cle}#${p.rang}`);
        return [
          dateCourte(e.jour), periodeDe(e) === "matin" ? "Matin" : "Après-midi", heureFR(e.debut), heureFR(e.fin), e.salle ?? "", e.formation ?? "",
          nomDe(p.surveillantId!), NATURES[p.nature] ?? p.nature,
          p.nature === "renfort" ? "Non émargé (renfort)" : pr ? STATUTS.find((s) => s.v === pr.statut)!.l : "À pointer",
          pr?.remplaceParId != null ? nomDe(pr.remplaceParId) : "",
          formatDuree(dureeMin(e.debut, e.fin)), pr?.dureeReelleMin != null ? formatDuree(pr.dureeReelleMin) : "", pr?.observation ?? "",
        ];
      });
    const premier = jours[0], dernier = jours[jours.length - 1];
    telechargerCSV(`Presence_${session.client.replace(/\W+/g, "_")}_${premier}_au_${dernier}.csv`, [entete, ...rows]);
  }

  const pct = aEmarger.length ? Math.round((saisis / aEmarger.length) * 100) : 0;

  return (
    <div className="space-y-3">
      {/* Jours de la session, avec l'état d'émargement de chacun */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div className="flex items-center gap-1.5 relative overflow-x-auto pb-1 -mb-1" role="tablist" aria-label="Jour">
          {jours.map((j) => {
            const et = etatDu(j);
            return (
              <button key={j} role="tab" aria-selected={jour === j} onClick={() => setJour(j)}
                title={et === "complet" ? "Émargement complet" : et === "partiel" ? "Émargement en cours" : "Pas encore émargé"}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold ring-1 ring-inset ${jour === j ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-300"}`}>
                <span aria-hidden className={`w-1.5 h-1.5 rounded-full ${et === "complet" ? "bg-emerald-500" : et === "partiel" ? "bg-amber-400" : jour === j ? "bg-white/50" : "bg-slate-300"}`} />
                {dateCourte(j)}
              </button>
            );
          })}
        </div>
        <div className="lg:ml-auto">
          <Button size="sm" variant="ghost" onClick={exporter}><Download className="w-4 h-4" /> Exporter la feuille de présence (CSV)</Button>
        </div>
      </div>

      {/* Synthèse du jour */}
      <section aria-label="Synthèse du jour" className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-2.5">
          <h3 className="text-[15px] font-bold text-slate-900 first-letter:uppercase">{dateLongue(jour)}</h3>
          <span className="text-[12.5px] text-slate-500">{session.client} · {sallesDuJour} salle{sallesDuJour > 1 ? "s" : ""} · {aEmarger.length} créneau{aEmarger.length > 1 ? "x" : ""} à émarger</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <div className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 col-span-2 sm:col-span-1">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Émargement</div>
            <div className="mt-0.5 text-[20px] font-bold tabular-nums leading-tight text-slate-900">{saisis}<span className="text-[13px] font-semibold text-slate-400">/{aEmarger.length}</span></div>
            <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Avancement de l'émargement">
              <div className={`h-full rounded-full ${pct === 100 ? "bg-emerald-500" : "bg-indigo-500"}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
          <KPI label="Présents" valeur={compte("present")} ton="text-emerald-700" />
          <KPI label="Retards" valeur={compte("retard")} ton={compte("retard") ? "text-amber-600" : "text-slate-400"} />
          <KPI label="Absents" valeur={compte("absent")} ton={compte("absent") ? "text-rose-600" : "text-slate-400"} />
          <KPI label="Remplacés" valeur={compte("remplace")} ton={compte("remplace") ? "text-sky-700" : "text-slate-400"} />
          <KPI className="col-span-2 sm:col-span-1" label="Heures réalisées" valeur={<>{formatDuree(bilan.effectueesHorsCoordinateurMin)}<span className="text-[13px] font-semibold text-slate-400"> / {formatDuree(bilan.prevuesHorsCoordinateurMin)}</span></>} />
        </div>
        {volantDuJour.length > 0 && (
          <p className="mt-2.5 text-[12px] text-slate-500">
            <span className="font-semibold text-indigo-800">Surveillant volant</span> · {volantDuJour[0].surveillantId != null ? nomDe(volantDuJour[0].surveillantId) : "—"} · {volantDuJour.map((v) => `${heureFR(v.debut)}–${heureFR(v.fin)}`).join(" et ")} ({formatDuree(volantDuJour.reduce((t, v) => t + dureeMin(v.debut, v.fin), 0))}, hors heures surveillants)
          </p>
        )}
      </section>

      {/* Une table par demi-journée */}
      {(["matin", "apm"] as Periode[]).map((per) => {
        const lp = lignes.filter(({ e }) => periodeDe(e) === per);
        if (!lp.length) return null;
        const ae = lp.filter(({ p }) => p.nature !== "renfort");
        const ok = ae.filter(({ e, p }) => presenceDe.has(`${e.cle}#${p.rang}`)).length;
        const nbSalles = new Set(lp.map(({ e }) => e.salle).filter(Boolean)).size;
        const titre = per === "matin" ? "Matin" : "Après-midi";
        return (
          <section key={per} aria-label={titre} className="bg-white rounded-2xl border border-slate-200/80 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2.5 border-b border-slate-100">
              <h4 className="text-[13.5px] font-bold text-slate-900">{titre}</h4>
              <span className="text-[12px] text-slate-500">{nbSalles} salle{nbSalles > 1 ? "s" : ""} · {ok}/{ae.length} émargé{ok > 1 ? "s" : ""}</span>
              {ok === ae.length && ae.length > 0 && <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 ring-1 ring-inset ring-emerald-600/15 rounded-full px-2 py-0.5">Complet</span>}
              {ok < ae.length && (
                <Button size="sm" variant="secondary" className="ml-auto" disabled={enCours}
                  onClick={() => agir(() => toutPresent(session.id, jour, per), (r) => `${r.data?.n ?? 0} présence(s) ajoutée(s)`)}>
                  <CheckCheck className="w-4 h-4" /> Tous présents {per === "matin" ? "ce matin" : "cet après-midi"}
                </Button>
              )}
            </div>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[900px] text-[12.5px]">
                <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
                  <tr>
                    <th scope="col" className="text-left font-semibold px-3 py-2.5">Horaires</th>
                    <th scope="col" className="text-left font-semibold px-3 py-2.5">Salle</th>
                    <th scope="col" className="text-left font-semibold px-3 py-2.5">Surveillant</th>
                    <th scope="col" className="text-left font-semibold px-3 py-2.5">Présence</th>
                    <th scope="col" className="text-left font-semibold px-3 py-2.5">Remplacé par</th>
                    <th scope="col" className="text-left font-semibold px-3 py-2.5">Durée réelle</th>
                    <th scope="col" className="text-left font-semibold px-3 py-2.5">Observation</th>
                    <th scope="col"><span className="sr-only">Effacer</span></th>
                  </tr>
                </thead>
                <tbody>
                  {lp.map(({ e, p }) => {
                    const pr = presenceDe.get(`${e.cle}#${p.rang}`);
                    // La clé suit la saisie serveur : la ligne se remet à jour après « Tous présents » ou une saisie ailleurs.
                    const k = `${e.cle}#${p.rang}|${pr?.statut ?? ""}|${pr?.remplaceParId ?? ""}|${pr?.dureeReelleMin ?? ""}|${pr?.observation ?? ""}`;
                    return (
                      <LignePresence key={k} sessionId={session.id} e={e} p={p} pr={pr}
                        nomDe={nomDe} nouveau={nouveaux.has(p.surveillantId!)} personnes={personnes} coordinateurId={session.coordinateurId} />
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function LignePresence({ sessionId, e, p, pr, nomDe, nouveau, personnes, coordinateurId }: {
  sessionId: string; e: Epreuve; p: Poste; pr?: Presence; nomDe: (id: number) => string; nouveau: boolean;
  personnes: { id: number; nom: string }[]; coordinateurId?: number;
}) {
  const { enCours, agir } = useAgir();
  const [statut, setStatut] = useState<StatutPresence | undefined>(pr?.statut);
  const [remplacant, setRemplacant] = useState<number | "">(pr?.remplaceParId ?? "");
  const [duree, setDuree] = useState(pr?.dureeReelleMin != null ? formatDuree(pr.dureeReelleMin) : "");
  const [obs, setObs] = useState(pr?.observation ?? "");
  const renfort = p.nature === "renfort";

  function sauver(next: { statut?: StatutPresence; remplacant?: number | ""; duree?: string; obs?: string }) {
    const st = next.statut ?? statut;
    if (!st) return;
    const rp = next.remplacant ?? remplacant;
    if (st === "remplace" && !rp) return; // on attend le choix du remplaçant
    const d = lireDuree(next.duree ?? duree);
    agir(() => enregistrerPresence(sessionId, e.cle, p.rang, {
      statut: st, remplaceParId: rp === "" ? null : rp, dureeReelleMin: d, observation: next.obs ?? obs,
    }), `${nomDe(p.surveillantId!)} : ${STATUTS.find((s) => s.v === st)!.l.toLowerCase()}`);
  }

  const fond = statut === "absent" ? "bg-rose-50/50" : statut === "remplace" ? "bg-sky-50/50" : statut === "retard" ? "bg-amber-50/50" : statut === "present" ? "bg-emerald-50/30" : "";
  return (
    <tr className={`border-t border-slate-100 align-middle ${fond}`}>
      <td className="px-3 py-2 tabular-nums text-slate-700 whitespace-nowrap">{heureFR(e.debut)}–{heureFR(e.fin)}<div className="text-[11px] text-slate-400">{formatDuree(dureeMin(e.debut, e.fin))}</div></td>
      <td className="px-3 py-2"><div className="font-semibold text-slate-900">{e.salle}</div>{e.formation && <div className="text-[11px] text-slate-500 max-w-[180px] truncate" title={e.formation}>{e.formation}</div>}</td>
      <td className="px-3 py-2"><NomPersonne nom={nomDe(p.surveillantId!)} nouveau={nouveau} />{renfort && <span className="ml-1.5 text-[11px] text-slate-500">(renfort, non compté)</span>}</td>
      <td className="px-3 py-2">
        {renfort ? <span className="text-slate-400">—</span> : (
          <div role="radiogroup" aria-label={`Présence de ${nomDe(p.surveillantId!)}`} className="inline-flex rounded-lg ring-1 ring-slate-200 overflow-hidden">
            {STATUTS.map((s) => (
              <button key={s.v} type="button" role="radio" aria-checked={statut === s.v} disabled={enCours}
                onClick={() => { setStatut(s.v); sauver({ statut: s.v }); }}
                className={`px-2.5 py-1.5 text-[11.5px] font-semibold border-r last:border-r-0 border-slate-200 ${statut === s.v ? s.cls : "bg-white text-slate-600 hover:bg-slate-50"}`}>
                {s.l}
              </button>
            ))}
          </div>
        )}
      </td>
      <td className="px-3 py-2 min-w-[170px]">
        {statut === "remplace" && (
          <select aria-label="Remplaçant" className={champ} value={remplacant} onChange={(ev) => { const v = ev.target.value ? Number(ev.target.value) : ""; setRemplacant(v); sauver({ remplacant: v }); }}>
            <option value="">Choisir…</option>
            {personnes.filter((x) => x.id !== p.surveillantId).map((x) => <option key={x.id} value={x.id}>{x.nom}{x.id === coordinateurId ? " (volant – non compté)" : ""}</option>)}
          </select>
        )}
      </td>
      <td className="px-3 py-2 w-[110px]">
        {!renfort && <input aria-label="Durée réelle" className={champ} value={duree} placeholder={formatDuree(dureeMin(e.debut, e.fin))} onChange={(ev) => setDuree(ev.target.value)} onBlur={() => duree !== (pr?.dureeReelleMin != null ? formatDuree(pr.dureeReelleMin) : "") && sauver({ duree })} />}
      </td>
      <td className="px-3 py-2 min-w-[200px]">
        {!renfort && <input aria-label="Observation" className={champ} value={obs} onChange={(ev) => setObs(ev.target.value)} onBlur={() => obs !== (pr?.observation ?? "") && sauver({ obs })} />}
      </td>
      <td className="px-2 py-2">
        {pr && (
          <button type="button" aria-label="Effacer la saisie" disabled={enCours} onClick={() => { setStatut(undefined); setRemplacant(""); setDuree(""); setObs(""); agir(() => enregistrerPresence(sessionId, e.cle, p.rang, null), "Saisie effacée"); }} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <Eraser className="w-3.5 h-3.5" />
          </button>
        )}
      </td>
    </tr>
  );
}
