export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, CheckCircle2, Clock, Info, MapPin, UserX, Users, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/ops/shell";
import { Kpi } from "@/components/ops/Kpi";
import { chargerDossierTerrain } from "@/lib/operations/terrain/donnees";
import { calculerHeures, dateCourte, formatDuree, prenom, syntheseEvenements, type ContexteMessage } from "@/lib/operations/terrain";
import { PlanningVersion } from "@/components/ops/terrain/PlanningVersion";
import { PresenceJour } from "@/components/ops/terrain/PresenceJour";
import { JournalEvenements } from "@/components/ops/terrain/JournalEvenements";
import { BilanHeures } from "@/components/ops/terrain/BilanHeures";
import { Convocations } from "@/components/ops/terrain/Convocations";
import { ComptesRendus } from "@/components/ops/terrain/ComptesRendus";
import { Equipe } from "@/components/ops/terrain/Equipe";
import { BoutonsExport } from "@/components/ops/terrain/BoutonsExport";

const ONGLETS = [
  { id: "planning", label: "Planning & versions" },
  { id: "presence", label: "Présence" },
  { id: "evenements", label: "Événements" },
  { id: "heures", label: "Heures" },
  { id: "convocations", label: "Convocations & annuaire" },
  { id: "comptes-rendus", label: "Comptes rendus" },
  { id: "equipe", label: "Équipe" },
] as const;
type Onglet = (typeof ONGLETS)[number]["id"];

function signataire(nom?: string): string {
  if (!nom) return "L'équipe SPC";
  const p = prenom(nom);
  const famille = nom.replace(p, "").trim().toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
  return `${p} ${famille} – SPC`.replace(/\s+/g, " ");
}

export default async function SessionTerrainPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ onglet?: string; version?: string; jour?: string }>;
}) {
  const { id } = await params;
  const { onglet: o, version, jour } = await searchParams;
  const onglet: Onglet = ONGLETS.some((x) => x.id === o) ? (o as Onglet) : "planning";
  const dossier = await chargerDossierTerrain(id, version);
  if (!dossier) notFound();

  const { session, reference, presences, volantReference, personnes, equipe, evenements } = dossier;
  const coordNom = personnes.find((p) => p.id === session.coordinateurId)?.nom;
  const ctx: ContexteMessage = { session: { client: session.client, site: session.site, adresse: session.adresse }, signataire: signataire(coordNom) };
  const bilan = calculerHeures(reference?.epreuves ?? [], presences, volantReference, session.coordinateurId);
  const surveillants = new Set((reference?.epreuves ?? []).flatMap((e) => e.postes.map((p) => p.surveillantId)).filter((x): x is number => x != null && x !== session.coordinateurId));
  const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const taux = bilan.prevuesHorsCoordinateurMin ? Math.round((bilan.effectueesHorsCoordinateurMin / bilan.prevuesHorsCoordinateurMin) * 100) : 0;
  const nomDe = Object.fromEntries(personnes.map((p) => [p.id, p.nom]));
  // KPI « Absences » : dès qu'un journal d'événements existe, il fait foi (compte
  // les absences couvertes séparément) ; sans journal, on garde le comportement
  // historique (présences « absent »/« remplacé », sans distinction couverte/non).
  const syntheseEvts = syntheseEvenements(evenements);
  const kpiAbsences = evenements.length > 0
    ? { valeur: syntheseEvts.absences, sub: `dont ${syntheseEvts.absencesCouvertes} couverte(s)` }
    : { valeur: bilan.absences, sub: `${bilan.retards} retard(s)` };

  return (
    <div className="p-5 md:p-7 w-full max-w-[1560px] mx-auto pb-16">
      <Link href="/operations/terrain" className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800 mb-2">
        <ArrowLeft className="w-4 h-4" /> Sessions terrain
      </Link>
      <PageHeader
        page="Sessions terrain"
        title={session.client}
        icon={<MapPin className="w-4 h-4" />}
        subtitle={
          <p className="text-[13px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1.5"><CalendarDays className="w-3.5 h-3.5" /> {dateCourte(session.dateDebut)} → {dateCourte(session.dateFin)}</span>
            {session.adresse ? <> · {session.adresse}</> : null}
            {coordNom ? <> · Volant : <strong className="text-slate-700">{coordNom}</strong></> : null}
            {reference ? <> · Référence : <strong className="text-slate-700">{reference.code}</strong></> : <> · <span className="text-amber-700 font-semibold">aucune version validée</span></>}
          </p>
        }
        actions={<BoutonsExport sessionId={session.id} referenceDisponible={!!reference} />}
      />

      {dossier.demo && (
        <div role="status" className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          <Info className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>Session de démonstration fictive, en lecture seule. Appliquez la migration §31 pour travailler sur vos sessions.</span>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
        <Kpi variant="vivid" accent="indigo" label="Épreuves" value={String(reference?.epreuves.length ?? 0)} sub={reference ? `version ${reference.code}` : "—"} icon={<CalendarDays className="w-4 h-4" />} />
        <Kpi variant="vivid" accent="blue" label="Surveillants" value={String(surveillants.size)} sub={`+ volant · ${equipe.filter((m) => m.nouveau).length} nouveau(x)`} icon={<Users className="w-4 h-4" />} />
        <Kpi variant="vivid" accent="violet" label="Heures prévues" value={formatDuree(bilan.prevuesHorsCoordinateurMin)} sub="hors volant" icon={<Clock className="w-4 h-4" />} />
        <Kpi variant="vivid" accent="emerald" label="Effectuées" value={formatDuree(bilan.effectueesHorsCoordinateurMin)} sub={`${taux} % du prévu`} icon={<CheckCircle2 className="w-4 h-4" />} />
        <Kpi variant="vivid" accent="red" label="Absences" value={String(kpiAbsences.valeur)} sub={kpiAbsences.sub} icon={<UserX className="w-4 h-4" />} />
        <Kpi variant="vivid" accent="amber" label="À pourvoir" value={String(bilan.postesAPourvoir)} sub="postes sans surveillant" icon={<AlertTriangle className="w-4 h-4" />} />
      </div>

      <nav aria-label="Rubriques de la session" className="mb-4 -mx-1 relative overflow-x-auto">
        <ul className="flex gap-1 px-1 border-b border-slate-200 min-w-max">
          {ONGLETS.map((t) => (
            <li key={t.id}>
              <Link
                href={`?onglet=${t.id}`}
                aria-current={onglet === t.id ? "page" : undefined}
                className={`inline-block px-3.5 py-2.5 text-[13px] font-semibold border-b-2 -mb-px transition ${onglet === t.id ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {onglet === "planning" && <PlanningVersion dossier={dossier} />}
      {onglet === "presence" && <PresenceJour dossier={dossier} jourInitial={jour ?? aujourdhui} />}
      {onglet === "evenements" && <JournalEvenements dossier={dossier} />}
      {onglet === "heures" && <BilanHeures bilan={bilan} nomDe={nomDe} nouveaux={equipe.filter((m) => m.nouveau).map((m) => m.surveillantId)} coordinateurId={session.coordinateurId} titre={`${session.client} ${reference?.code ?? ""}`} />}
      {onglet === "convocations" && <Convocations dossier={dossier} ctx={ctx} />}
      {onglet === "comptes-rendus" && <ComptesRendus dossier={dossier} ctx={ctx} aujourdhui={aujourdhui} />}
      {onglet === "equipe" && <Equipe dossier={dossier} />}
    </div>
  );
}
