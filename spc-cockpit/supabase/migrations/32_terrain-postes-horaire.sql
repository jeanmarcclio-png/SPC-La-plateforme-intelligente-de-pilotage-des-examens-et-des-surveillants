-- Horaire réel d'un surveillant sur un poste (relais, déplacement en cours d'épreuve).
-- NULL = horaire de l'épreuve. Évite les faux chevauchements en Planification.
alter table public.terrain_postes add column if not exists debut text;  -- « HH:MM »
alter table public.terrain_postes add column if not exists fin   text;
