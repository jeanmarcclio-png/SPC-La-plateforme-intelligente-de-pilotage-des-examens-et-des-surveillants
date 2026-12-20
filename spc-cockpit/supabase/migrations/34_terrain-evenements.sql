-- SPC Opérations — §34 Journal d'événements terrain
--
-- Jusqu'ici absences, remplacements, relais, renforts, prolongations,
-- candidats absents… ne vivaient que dans du texte libre (`terrain_epreuves.infos`
-- / `note_interne`) et dans `terrain_presences` (qui n'enregistre que le statut
-- d'un poste, pas ce qui s'est réellement passé). Résultat : un bilan pouvait
-- compter « 1 absence » alors qu'il y en avait 5, couvertes différemment.
--
-- `terrain_evenements` est le JOURNAL D'ÉVÉNEMENTS TERRAIN : source unique pour
-- compter et raconter ce qui s'est passé sur une session (absence, retard,
-- remplacement, renfort, relais, prolongation, candidat absent, incident,
-- signalement client). Un événement peut être rattaché à une épreuve précise
-- (`cle_epreuve`, même convention que `terrain_presences.cle_epreuve`) ou à la
-- journée entière / hors salle (`cle_epreuve` null, ex. incident de parking).
--
-- Règle non négociable : les événements NE MODIFIENT PAS les heures. Les
-- heures restent calculées uniquement par lib/operations/terrain/heures.ts
-- (`calculerHeures`) depuis postes + présences + volant ; `terrain_evenements`
-- n'est lu par aucun calcul d'heures, seulement par le journal et les exports
-- documentaires.
--
-- Idempotent. À exécuter après §33.

create table if not exists public.terrain_evenements (
  id              bigint generated always as identity primary key,
  org_id          uuid references public.organizations(id) on delete cascade,
  session_id      uuid not null references public.terrain_sessions(id) on delete cascade,
  jour            date not null,
  cle_epreuve     text,                                -- « 2026-12-09|08:30|A04 » ; null = événement de journée / hors salle
  type            text not null,
  surveillant_id  integer references public.surveillants(id) on delete set null,   -- personne concernée (absente, en retard…)
  remplacant_id   integer references public.surveillants(id) on delete set null,   -- qui couvre (absence/remplacement/relais)
  debut           text,                                -- « HH:MM », même convention que terrain_volant / terrain_postes
  fin             text,
  description     text,
  visible_client  boolean not null default false,       -- peut figurer dans un bilan client ; défaut interne
  created_by      uuid,
  created_at      timestamptz not null default now(),
  constraint terrain_evenements_type_chk check (type in (
    'absence', 'retard', 'remplacement', 'renfort', 'relais',
    'prolongation', 'candidat_absent', 'incident', 'signalement_client'
  ))
);
comment on table public.terrain_evenements is
  'Journal d''événements terrain (absence, retard, remplacement, renfort, relais, prolongation, candidat absent, incident, signalement client) : source unique pour compter et raconter ce qui s''est passé sur une session. Ne modifie jamais les heures (calculées uniquement par heures.ts depuis postes + présences + volant).';
comment on column public.terrain_evenements.visible_client is
  'Peut figurer dans un bilan/compte rendu client. Défaut false (interne) : à activer explicitement par le coordinateur.';

create index if not exists terrain_evenements_session_jour_idx on public.terrain_evenements(session_id, jour);

-- ─── org_id par défaut (mono-tenant §27/§28) + RLS (même boucle que §31) ─────
do $$
declare
  v_org uuid;
  t text := 'terrain_evenements';
begin
  select o.id into v_org
  from public.organizations o
  order by (o.nom ilike '%demo%' or o.nom ilike '%démo%'),
           (select count(*) from public.organization_members m where m.org_id = o.id) desc,
           o.created_at desc
  limit 1;

  if v_org is not null then
    execute format('alter table public.%I alter column org_id set default %L', t, v_org);
  end if;
  execute format('create index if not exists %I on public.%I(org_id)', t || '_org_idx', t);
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists "spc select %1$s" on public.%1$s', t);
  execute format('drop policy if exists "spc insert %1$s" on public.%1$s', t);
  execute format('drop policy if exists "spc update %1$s" on public.%1$s', t);
  execute format('drop policy if exists "spc delete %1$s" on public.%1$s', t);
  -- Lecture : membres de l'organisation, hors comptes surveillant (portail).
  execute format('create policy "spc select %1$s" on public.%1$s for select to authenticated using (spc_member_of(org_id) and not spc_is_surveillant())', t);
  execute format('create policy "spc insert %1$s" on public.%1$s for insert to authenticated with check (spc_has_role(org_id, 1))', t);
  execute format('create policy "spc update %1$s" on public.%1$s for update to authenticated using (spc_has_role(org_id, 1)) with check (spc_has_role(org_id, 1))', t);
  execute format('create policy "spc delete %1$s" on public.%1$s for delete to authenticated using (spc_has_role(org_id, 3))', t);
end $$;

select 'terrain_evenements' as t, count(*) from public.terrain_evenements;
