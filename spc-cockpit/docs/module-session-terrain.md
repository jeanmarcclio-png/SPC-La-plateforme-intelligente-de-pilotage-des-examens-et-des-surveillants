---
projet: SPC
campagne: module-session-terrain
agent: dev-saas
date: 2026-12-14
version: "1.0"
statut: brouillon
---

# Module « Sessions terrain »

Pilotage d'une session d'examens chez un client à partir du **planning qu'il fournit**,
tel que la session ICP Reims du 07 au 18/12/2026 l'a été à la main : versions
successives du tableau Excel, présence, heures, convocations SMS, comptes rendus.

Route : `/operations/terrain` (liste) et `/operations/terrain/[id]` (6 onglets).

## Ce que le module garantit

| Règle terrain (décembre 2026) | Où elle est appliquée |
|---|---|
| Toute modification passe par une version **PROVISOIRE**, cellules modifiées en jaune `#FFF2CC` | `versions.ts` (`diffVersions`, `cellulesModifiees`), `PlanningVersion.tsx` |
| Rien n'est validé sans geste explicite du coordinateur | `validerVersion` + RPC `terrain_valider_version` (rôle coordinateur), index « une seule version validée » |
| Ne pas toucher aux heures déjà pourvues sans le confirmer | `postesPourvusModifies` → confirmation obligatoire |
| 1h minimum entre deux créneaux d'un même surveillant, sauf exception accordée | `controlerVersion` (bloquant) + table `terrain_exceptions_pause` |
| Le volant ne compte que ses heures volant (renforts et remplacements exclus) ; ses salles en titre comptent | `heures.ts` (`posteCompte`, `calculerHeures`) |
| Remplacement : les heures vont au remplaçant ; durée réelle si différente du prévu | `calculerHeures` |
| Nouveaux surveillants en bleu gras | `terrain_equipe.nouveau`, `NomPersonne` |
| Covoiturages : mêmes jours, jamais la même salle | `controlerVersion` (`covoiturage_jours`, `covoiturage_salle`) |
| Aucun message envoyé sans validation | `terrain_messages` : brouillon → validé → envoyé (l'envoi reste humain : SMS / messagerie) |

## Fusion avec le reste de SPC (aucun doublon de données)

- Les personnes restent dans `surveillants` (e-mail, téléphone) : l'annuaire de session lit la fiche.
- Une session peut être rattachée à une `missions` (`mission_id`).
- Chaque modification est tracée dans `journal_sessions` (objet préfixé « Terrain — »).
- Le moteur (`lib/operations/terrain`) est pur et testé : réutilisable par la Planification et le Portail surveillant.

## Mise en service

1. Appliquer `supabase/migrations/31_terrain-sessions.sql` (idempotent).
2. Créer la session, puis **Importer un planning Excel** : le fichier devient une version provisoire.
3. Valider la version → elle devient la référence (présence, heures, convocations).

Les données réelles d'une session (noms, téléphones) ne sont jamais versionnées :
un seed privé se place dans `supabase/seed/private/` (ignoré par git).

## Tests

`lib/operations/terrain/__tests__/terrain.test.ts` — 22 cas tirés de la session réelle, noms anonymisés
(heures, contrôles, versions, import avec date erronée « 09/02 », messages).
