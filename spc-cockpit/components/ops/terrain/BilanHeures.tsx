"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ops/Button";
import { formatDuree, type BilanHeures as Bilan } from "@/lib/operations/terrain";
import { NomPersonne, telechargerCSV } from "./ui";

export function BilanHeures({ bilan, nomDe, nouveaux, coordinateurId, titre }: {
  bilan: Bilan; nomDe: Record<number, string>; nouveaux: number[]; coordinateurId?: number; titre: string;
}) {
  const nv = new Set(nouveaux);
  const nom = (id: number) => nomDe[id] ?? `#${id}`;
  const lignes = [...bilan.parSurveillant].sort((a, b) => nom(a.surveillantId).localeCompare(nom(b.surveillantId), "fr"));

  function exporter() {
    telechargerCSV(`Heures_${titre.replace(/\W+/g, "_")}.csv`, [
      ["Surveillant", "Créneaux", "Heures prévues", "Heures effectuées", "Absences", "Retards", "Remplacements assurés"],
      ...lignes.map((b) => [nom(b.surveillantId) + (b.surveillantId === coordinateurId ? " (volant)" : ""), b.creneaux, formatDuree(b.prevuesMin), formatDuree(b.effectueesMin), b.absences, b.retards, b.remplacementsAssures]),
      ["Total hors volant", "", formatDuree(bilan.prevuesHorsCoordinateurMin), formatDuree(bilan.effectueesHorsCoordinateurMin), "", "", ""],
      ["Total", "", formatDuree(bilan.prevuesMin), formatDuree(bilan.effectueesMin), bilan.absences, bilan.retards, ""],
    ]);
  }

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden" aria-labelledby="titre-heures">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 flex-wrap">
        <div>
          <h2 id="titre-heures" className="text-[14px] font-bold text-slate-900">Heures par surveillant</h2>
          <p className="text-[12px] text-slate-500">Renforts non comptés · remplacements du volant inclus dans ses heures volant · « effectuées » = créneaux émargés.</p>
        </div>
        <Button size="sm" variant="secondary" onClick={exporter}><Download className="w-4 h-4" /> Exporter (CSV)</Button>
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[720px] text-[12.5px]">
          <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
            <tr>
              <th scope="col" className="text-left font-semibold px-4 py-2.5">Surveillant</th>
              <th scope="col" className="text-right font-semibold px-3 py-2.5">Créneaux</th>
              <th scope="col" className="text-right font-semibold px-3 py-2.5">Prévues</th>
              <th scope="col" className="text-right font-semibold px-3 py-2.5">Effectuées</th>
              <th scope="col" className="text-right font-semibold px-3 py-2.5">Absences</th>
              <th scope="col" className="text-right font-semibold px-3 py-2.5">Retards</th>
              <th scope="col" className="text-right font-semibold px-4 py-2.5">Remplacements assurés</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((b) => (
              <tr key={b.surveillantId} className={`border-t border-slate-100 ${b.surveillantId === coordinateurId ? "bg-indigo-50/40" : ""}`}>
                <td className="px-4 py-2"><NomPersonne nom={nom(b.surveillantId)} nouveau={nv.has(b.surveillantId)} />{b.surveillantId === coordinateurId && <span className="ml-1.5 text-[11px] text-indigo-700 font-semibold">volant</span>}</td>
                <td className="px-3 py-2 text-right tabular-nums">{b.creneaux}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatDuree(b.prevuesMin)}</td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">{formatDuree(b.effectueesMin)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${b.absences ? "text-rose-700 font-semibold" : "text-slate-400"}`}>{b.absences}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${b.retards ? "text-amber-700 font-semibold" : "text-slate-400"}`}>{b.retards}</td>
                <td className="px-4 py-2 text-right tabular-nums">{b.remplacementsAssures || ""}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-800">
            <tr>
              <th scope="row" className="text-left px-4 py-2">Total hors volant</th>
              <td />
              <td className="px-3 py-2 text-right tabular-nums">{formatDuree(bilan.prevuesHorsCoordinateurMin)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatDuree(bilan.effectueesHorsCoordinateurMin)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{bilan.absences}</td>
              <td className="px-3 py-2 text-right tabular-nums">{bilan.retards}</td>
              <td />
            </tr>
            <tr>
              <th scope="row" className="text-left px-4 py-2">Total avec volant</th>
              <td />
              <td className="px-3 py-2 text-right tabular-nums">{formatDuree(bilan.prevuesMin)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatDuree(bilan.effectueesMin)}</td>
              <td colSpan={3} />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
