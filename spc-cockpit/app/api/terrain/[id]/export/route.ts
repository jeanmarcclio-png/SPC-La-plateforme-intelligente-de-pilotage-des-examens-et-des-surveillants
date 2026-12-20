// Export Excel (.xlsx) d'une session terrain — planning client, feuille de
// présence ou heures effectuées. Accès contrôlé comme les actions terrain
// (requireCapability) ; les sessions de démonstration restent consultables
// sans droit particulier, comme le reste du module.

export const runtime = "nodejs";

import type { NextRequest } from "next/server";
import { requireCapability } from "@/lib/auth/session";
import { chargerDossierTerrain } from "@/lib/operations/terrain/donnees";
import { classeurPlanning, classeurPresence, classeurHeures, nomFichierExport } from "@/lib/operations/terrain/export-xlsx";

type TypeExport = "planning" | "presence" | "heures";
const TYPES: TypeExport[] = ["planning", "presence", "heures"];

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const type = request.nextUrl.searchParams.get("type");
  if (!type || !TYPES.includes(type as TypeExport)) {
    return new Response("Paramètre « type » invalide (planning, presence ou heures attendu).", { status: 400 });
  }

  // Contrôle d'accès identique aux actions terrain ; les sessions de démonstration
  // restent lisibles sans droit particulier (voir demoDossier() dans le reste du module).
  if (!id.startsWith("demo")) {
    const auth = await requireCapability("plan");
    if (!auth.ok) return new Response(auth.error ?? "Accès refusé.", { status: 403 });
  }

  const versionId = request.nextUrl.searchParams.get("version") ?? undefined;
  const dossier = await chargerDossierTerrain(id, versionId);
  if (!dossier) return new Response("Session terrain introuvable.", { status: 404 });
  if (!dossier.reference) return new Response("Aucune version validée pour cette session : export impossible.", { status: 409 });

  const typeExport = type as TypeExport;
  const classeur =
    typeExport === "planning" ? classeurPlanning(dossier)
    // Journal d'événements (§34) du dossier : jamais passé à classeurPlanning (export client).
    : typeExport === "presence" ? classeurPresence(dossier, { evenements: dossier.evenements })
    : classeurHeures(dossier);

  const buffer = await classeur.xlsx.writeBuffer();
  const nomFichier = nomFichierExport(dossier, typeExport);

  return new Response(buffer, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(nomFichier)}`,
      "Cache-Control": "no-store",
    },
  });
}
