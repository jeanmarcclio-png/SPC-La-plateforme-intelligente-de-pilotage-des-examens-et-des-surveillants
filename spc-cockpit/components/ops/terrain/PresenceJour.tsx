"use client";

import { useMemo, useState } from "react";
import { CheckCheck, Download, Eraser } from "lucide-react";
import { Button } from "@/components/ops/Button";
import { enregistrerPresence, toutPresent } from "@/app/actions/terrain";
import type { DossierTerrain } from "@/lib/operations/terrain/donnees";
import {
  dateCourte, dateLongue, dureeMin, formatDuree, heureFR, parseHeure,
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

  const lignes = reference.epreuves
    .filter((e) => e.jour === jour)
    .flatMap((e) => e.postes.filter((p) => p.surveillantId != null && p.nature !== "secretariat").map((p) => ({ e, p })));
  const aEmarger = lignes.filter(({ p }) => p.nature !== "renfort");
  const saisis = aEmarger.filter(({ e, p }) => presenceDe.has(`${e.cle}#${p.rang}`)).length;

  function exporter() {
    const entete = ["Jour", "Début", "Fin", "Formation", "Salle", "Surveillant", "Nature", "Présence", "Remplacé par", "Durée prévue", "Durée réelle", "Observation"];
    const rows = reference!.epreuves.flatMap((e) => e.postes.filter((p) => p.surveillantId != null).map((p) => {
      const pr = presenceDe.get(`${e.cle}#${p.rang}`);
      return [
        dateCourte(e.jour), heureFR(e.debut), heureFR(e.fin), e.formation ?? "", e.salle ?? "", nomDe(p.surveillantId!), p.nature,
        pr ? STATUTS.find((s) => s.v === pr.statut)!.l : "", pr?.remplaceParId != null ? nomDe(pr.remplaceParId) : "",
        formatDuree(dureeMin(e.debut, e.fin)), pr?.dureeReelleMin != null ? formatDuree(pr.dureeReelleMin) : "", pr?.observation ?? "",
      ];
    }));
    telechargerCSV(`Presence_${session.client.replace(/\W+/g, "_")}_${reference!.code}.csv`, [entete, ...rows]);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div className="flex items-center gap-1.5 relative overflow-x-auto pb-1 -mb-1" role="tablist" aria-label="Jour">
          {jours.map((j) => (
            <button key={j} role="tab" aria-selected={jour === j} onClick={() => setJour(j)}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold ring-1 ring-inset ${jour === j ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-300"}`}>
              {dateCourte(j)}
            </button>
          ))}
        </div>
        <div className="lg:ml-auto flex items-center gap-2 flex-wrap">
          <span className="text-[12.5px] text-slate-500">{saisis}/{aEmarger.length} émargé(s)</span>
          <Button size="sm" variant="secondary" disabled={enCours} onClick={() => agir(() => toutPresent(session.id, jour, "matin"), (r) => `${r.data?.n ?? 0} présence(s) ajoutée(s)`)}><CheckCheck className="w-4 h-4" /> Tous présents ce matin</Button>
          <Button size="sm" variant="secondary" disabled={enCours} onClick={() => agir(() => toutPresent(session.id, jour, "apm"), (r) => `${r.data?.n ?? 0} présence(s) ajoutée(s)`)}><CheckCheck className="w-4 h-4" /> Tous présents cet après-midi</Button>
          <Button size="sm" variant="ghost" onClick={exporter}><Download className="w-4 h-4" /> Feuille de présence (CSV)</Button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm relative overflow-x-auto">
        <table className="w-full min-w-[900px] text-[12.5px]">
          <caption className="text-left px-4 pt-3.5 pb-2 text-[13px] font-bold text-slate-800 first-letter:uppercase">{dateLongue(jour)}</caption>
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
            {lignes.map(({ e, p }) => (
              <LignePresence key={`${e.cle}#${p.rang}`} sessionId={session.id} e={e} p={p} pr={presenceDe.get(`${e.cle}#${p.rang}`)}
                nomDe={nomDe} nouveau={nouveaux.has(p.surveillantId!)} personnes={personnes} coordinateurId={session.coordinateurId} />
            ))}
            {dossier.volantReference.filter((v) => v.jour === jour).map((v) => (
              <tr key={`v${v.debut}`} className="border-t border-slate-100 bg-indigo-50/40 text-slate-700">
                <td className="px-3 py-2 tabular-nums">{heureFR(v.debut)}–{heureFR(v.fin)}</td>
                <td className="px-3 py-2 font-semibold text-indigo-800">Volant</td>
                <td className="px-3 py-2" colSpan={6}>{v.surveillantId != null ? nomDe(v.surveillantId) : "—"} · {formatDuree(dureeMin(v.debut, v.fin))} (compté dès qu&apos;un émargement existe ce jour)</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
      <td className="px-3 py-2 tabular-nums text-slate-700 whitespace-nowrap">{heureFR(e.debut)}–{heureFR(e.fin)}</td>
      <td className="px-3 py-2 font-semibold text-slate-900">{e.salle}</td>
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
