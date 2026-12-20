"use client";

// Exports Excel (.xlsx) de la session terrain : planning client, feuille de
// présence, heures effectuées. Génération faite côté serveur ; ces liens ne
// font que pointer vers la route d'export (pas de calcul côté client).

import { Download } from "lucide-react";

const LIENS: { type: "planning" | "presence" | "heures"; label: string }[] = [
  { type: "planning", label: "Planning client" },
  { type: "presence", label: "Feuille de présence" },
  { type: "heures", label: "Heures effectuées" },
];

const CLASSES_ACTIF =
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold bg-white text-slate-700 border border-slate-200 shadow-sm hover:bg-slate-50 hover:border-slate-300";
const CLASSES_DESACTIVE =
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold bg-slate-50 text-slate-400 border border-slate-200 cursor-not-allowed";

export function BoutonsExport({ sessionId, versionId, referenceDisponible }: { sessionId: string; versionId?: string; referenceDisponible: boolean }) {
  if (!referenceDisponible) {
    return (
      <span className={CLASSES_DESACTIVE} title="Validez une version du planning pour activer les exports Excel.">
        <Download className="w-4 h-4" /> Exports (aucune version validée)
      </span>
    );
  }
  const suffixe = versionId ? `&version=${encodeURIComponent(versionId)}` : "";
  return (
    <>
      {LIENS.map((l) => (
        <a key={l.type} href={`/api/terrain/${sessionId}/export?type=${l.type}${suffixe}`} className={CLASSES_ACTIF} download>
          <Download className="w-4 h-4" /> {l.label}
        </a>
      ))}
    </>
  );
}
