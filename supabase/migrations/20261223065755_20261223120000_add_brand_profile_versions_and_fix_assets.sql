/*
# Add brand profile versions and fix profile asset ownership

## 1. Purpose
- Add append-only versions for imported machine-readable brand profiles.
- Allow an authenticated owner to store extracted PDF and image assets directly under a profile, even when the profile is not linked to a corporate template.
- Correct the existing delete policy so it checks the storage object path rather than a template row path.

## 2. New table: public.brand_profile_versions
- id (uuid) — version identifier.
- profile_id (uuid) — parent brand profile.
- version_number (integer) — monotonically assigned version number per profile.
- profile (jsonb) — complete machine-readable profile snapshot.
- change_note (text) — optional explanation of the change.
- author_name (text) — display name of the authenticated author.
- created_by (uuid) — authenticated owner, filled from auth.uid().
- created_at (timestamptz) — creation time.

## 3. Storage changes
- The private brand-assets bucket keeps shared authenticated reads.
- Upload and delete are allowed for an owner at profiles/{profile_id}/... when the profile belongs to auth.uid().
- Existing template-linked paths remain compatible.
- The old delete predicate using t.name is replaced with a predicate against storage.objects.name.

## 4. Security
- RLS is enabled on brand_profile_versions.
- Authenticated users can read versions of shared profiles.
- Only the profile owner can insert versions.
- The version table is append-only for the frontend: no update or delete grant is added.
- Explicit authenticated grants are included for every Data API operation used.

## 5. Compatibility and safety
- Existing profiles, templates, versions, and assets are preserved.
- All DDL and policy changes are idempotent.
- No transaction control statements are used.
*/

CREATE TABLE IF NOT EXISTS public.brand_profile_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.brand_profiles(id) ON DELETE CASCADE,
  version_number integer NOT NULL CHECK (version_number > 0),
  profile jsonb NOT NULL,
  change_note text,
  author_name text,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_brand_profile_versions_profile
  ON public.brand_profile_versions(profile_id, version_number DESC);

ALTER TABLE public.brand_profile_versions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.brand_profile_versions TO authenticated;

DROP POLICY IF EXISTS "select_shared_brand_profile_versions" ON public.brand_profile_versions;
CREATE POLICY "select_shared_brand_profile_versions" ON public.brand_profile_versions FOR SELECT
  TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.brand_profiles bp
      WHERE bp.id = brand_profile_versions.profile_id
    )
  );

DROP POLICY IF EXISTS "insert_own_brand_profile_versions" ON public.brand_profile_versions;
CREATE POLICY "insert_own_brand_profile_versions" ON public.brand_profile_versions FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = created_by
    AND EXISTS (
      SELECT 1 FROM public.brand_profiles bp
      WHERE bp.id = brand_profile_versions.profile_id
        AND bp.created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "insert_own_brand_assets" ON storage.objects;
CREATE POLICY "insert_own_brand_assets" ON storage.objects FOR INSERT
  TO authenticated WITH CHECK (
    bucket_id = 'brand-assets'
    AND (storage.foldername(name))[1] = 'profiles'
    AND EXISTS (
      SELECT 1 FROM public.brand_profiles bp
      WHERE bp.id::text = (storage.foldername(name))[2]
        AND bp.created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "delete_own_brand_assets" ON storage.objects;
CREATE POLICY "delete_own_brand_assets" ON storage.objects FOR DELETE
  TO authenticated USING (
    bucket_id = 'brand-assets'
    AND EXISTS (
      SELECT 1 FROM public.brand_profiles bp
      WHERE bp.id::text = (storage.foldername(name))[2]
        AND bp.created_by = auth.uid()
    )
  );
