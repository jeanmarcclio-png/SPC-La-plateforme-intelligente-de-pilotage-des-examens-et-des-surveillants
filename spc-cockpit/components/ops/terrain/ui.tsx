"use client";

// Petits éléments partagés du module Session terrain.

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { showToast } from "@/components/Toast";

export const JAUNE_MODIFIE = "#FFF2CC"; // surlignage des cellules modifiées (convention SPC)

/** Exécute une action serveur avec retour visuel (toast) et rafraîchissement. */
export function useAgir() {
  const [enCours, startTransition] = useTransition();
  const router = useRouter();
  function agir<T extends { error?: string; details?: string[] }>(
    action: () => Promise<T>,
    succes?: string | ((r: T) => string),
    surErreur?: (r: T) => void,
  ) {
    startTransition(async () => {
      const r = await action();
      if (r.error) {
        showToast(r.details?.length ? `${r.error} ${r.details.length} point(s) à traiter.` : r.error, "error");
        surErreur?.(r);
        return;
      }
      if (succes) showToast(typeof succes === "function" ? succes(r) : succes);
      router.refresh();
    });
  }
  return { enCours, agir };
}

export function NomPersonne({ nom, nouveau, className = "" }: { nom: string; nouveau?: boolean; className?: string }) {
  return (
    <span className={`${nouveau ? "text-blue-700 font-bold" : "text-slate-800"} ${className}`} title={nouveau ? "Nouveau surveillant sur cette session" : undefined}>
      {nom}
    </span>
  );
}

export function Pastille({ children, ton = "neutre" }: { children: React.ReactNode; ton?: "neutre" | "info" | "succes" | "attention" | "critique" | "accent" }) {
  const t = {
    neutre: "bg-slate-100 text-slate-600 ring-slate-500/15",
    info: "bg-sky-50 text-sky-700 ring-sky-600/15",
    succes: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
    attention: "bg-amber-50 text-amber-700 ring-amber-600/15",
    critique: "bg-rose-50 text-rose-700 ring-rose-600/15",
    accent: "bg-indigo-50 text-indigo-700 ring-indigo-600/15",
  }[ton];
  return <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ring-1 ring-inset whitespace-nowrap ${t}`}>{children}</span>;
}

/** Copie dans le presse-papiers avec retour visuel. */
export async function copier(texte: string, quoi = "Texte") {
  try {
    await navigator.clipboard.writeText(texte);
    showToast(`${quoi} copié`);
  } catch {
    showToast("Copie impossible : sélectionnez le texte à la main.", "error");
  }
}

/** Téléchargement d'un CSV (séparateur « ; », BOM UTF-8 pour Excel FR). */
export function telechargerCSV(nomFichier: string, lignes: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v ?? "");
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const contenu = "﻿" + lignes.map((l) => l.map(esc).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([contenu], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nomFichier;
  a.click();
  URL.revokeObjectURL(url);
}

export const champ =
  "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-300 disabled:bg-slate-50";
