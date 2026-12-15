"use client";

import { useState } from "react";
import { Check, Copy, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ops/Button";
import { changerStatutMessage, supprimerMessage } from "@/app/actions/terrain";
import type { MessageTerrain } from "@/lib/operations/terrain";
import { Pastille, copier, useAgir } from "./ui";

const TYPE: Record<MessageTerrain["type"], string> = {
  convocation: "Convocation", modification: "Modification", cr_matin: "CR matinée", cr_journee: "CR journée", cr_semaine: "CR semaine", autre: "Message",
};

/** Cycle de vie d'un message : brouillon → validé (par le coordinateur) → envoyé (geste humain). */
export function HistoriqueMessages({ sessionId, messages, vide, compact = false }: { sessionId: string; messages: MessageTerrain[]; vide: string; compact?: boolean }) {
  const { enCours, agir } = useAgir();
  const [ouvert, setOuvert] = useState<number | null>(null);
  if (!messages.length) return <p className="text-[12.5px] text-slate-500">{vide}</p>;
  return (
    <ul className={`divide-y divide-slate-100 ${compact ? "border-t border-slate-100" : ""}`}>
      {messages.map((m) => (
        <li key={m.id} className="py-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button type="button" className="text-left min-w-0" onClick={() => setOuvert(ouvert === m.id ? null : m.id!)} aria-expanded={ouvert === m.id}>
              <span className="text-[12.5px] font-semibold text-slate-800">{TYPE[m.type]}{m.objet ? ` — ${m.objet}` : ""}</span>
              <span className="block text-[11.5px] text-slate-500">{m.createdAt ? new Date(m.createdAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : ""}{m.destinataires ? ` · ${m.destinataires}` : ""}</span>
            </button>
            <div className="flex items-center gap-1.5">
              <Pastille ton={m.statut === "envoye" ? "succes" : m.statut === "valide" ? "accent" : "neutre"}>{m.statut === "envoye" ? "envoyé" : m.statut === "valide" ? "validé" : "brouillon"}</Pastille>
              <Button size="sm" variant="ghost" onClick={() => copier(m.corps, "Message")} aria-label="Copier"><Copy className="w-3.5 h-3.5" /></Button>
              {m.statut === "brouillon" && (
                <>
                  <Button size="sm" variant="secondary" disabled={enCours} onClick={() => agir(() => changerStatutMessage(sessionId, m.id!, "valide"), "Message validé")}><Check className="w-3.5 h-3.5" /> Valider</Button>
                  <Button size="sm" variant="ghost" disabled={enCours} onClick={() => agir(() => supprimerMessage(sessionId, m.id!), "Brouillon supprimé")} aria-label="Supprimer le brouillon"><Trash2 className="w-3.5 h-3.5" /></Button>
                </>
              )}
              {m.statut === "valide" && (
                <Button size="sm" variant="secondary" disabled={enCours} onClick={() => agir(() => changerStatutMessage(sessionId, m.id!, "envoye"), "Marqué envoyé")}><Send className="w-3.5 h-3.5" /> Marquer envoyé</Button>
              )}
            </div>
          </div>
          {ouvert === m.id && <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-[12.5px] text-slate-700 font-sans">{m.corps}</pre>}
        </li>
      ))}
    </ul>
  );
}
