-- ============================================================================
-- FinanzasApp - Bucket público de Supabase Storage para actualizaciones de APK
-- Ejecutar en el SQL Editor de Supabase
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'releases',
  'releases',
  true,
  104857600, -- 100 MB
  array[
    'application/vnd.android.package-archive',
    'application/octet-stream',
    'application/json'
  ]
)
on conflict (id) do update
  set
    public = true,
    file_size_limit = 104857600;

-- Lectura pública para que la app instalada pueda consultar version.json y descargar el APK
drop policy if exists "releases_public_read" on storage.objects;
create policy "releases_public_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'releases');
