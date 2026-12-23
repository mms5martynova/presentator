/*
# Create machine-readable brand profiles and brand asset storage

## 1. Purpose
- Add a reusable `brand_profiles` entity for parsed corporate brand books.
- Seed the canonical Rosvodokanal profile so its palette, fonts, logo rules,
  wave rules, and asset keys are available immediately.
- Allow a profile to be linked to a corporate PowerPoint template without
  changing or deleting any existing template or version data.

## 2. New table: `public.brand_profiles`
- `id` (uuid) — profile identifier.
- `template_id` (uuid, nullable) — linked corporate template; nullable for
  canonical profiles that are used as reusable sources before attachment.
- `slug` (text, unique) — stable profile key such as `rosvodokanal`.
- `brand_name` (text) — human-readable company name.
- `source_document` (text) — original brand-book file name.
- `profile` (jsonb) — machine-readable palette, fonts, rules and metadata.
- `asset_keys` (jsonb) — private storage keys for logos, wave variants and
  monochrome assets.
- `parser_version` (text) — parser/profile format version.
- `created_by` (uuid, nullable) — authenticated user who attached or created
  the profile; null is used for the seeded canonical profile.
- `created_at`, `updated_at` (timestamptz).

## 3. Storage
- Create private `brand-assets` bucket for extracted logo and wave assets.
- Authenticated users may read shared brand assets.
- Only the owner of a linked profile may upload assets under that profile's
  private folder.

## 4. Security
- Enable RLS on `brand_profiles`.
- Authenticated users may read profiles because corporate templates are a
  shared signed-in library.
- Insert, update and delete are restricted to the profile creator and, when
  linked, the owner of the related corporate template.
- Grant only the CRUD operations used by the authenticated frontend.

## 5. Data safety and compatibility
- All objects use `IF NOT EXISTS` where supported.
- No existing rows, columns, templates, versions or files are removed.
- The canonical profile is independent from a template until the upload flow
  creates a user-owned linked copy.
*/

CREATE TABLE IF NOT EXISTS public.brand_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid REFERENCES public.templates(id) ON DELETE SET NULL,
  slug text NOT NULL UNIQUE,
  brand_name text NOT NULL,
  source_document text,
  profile jsonb NOT NULL DEFAULT '{}'::jsonb,
  asset_keys jsonb NOT NULL DEFAULT '{}'::jsonb,
  parser_version text NOT NULL DEFAULT '1.0',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_brand_profiles_template
  ON public.brand_profiles(template_id)
  WHERE template_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_brand_profiles_brand_name
  ON public.brand_profiles(brand_name);

ALTER TABLE public.brand_profiles ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.brand_profiles TO authenticated;

DROP POLICY IF EXISTS "select_shared_brand_profiles" ON public.brand_profiles;
CREATE POLICY "select_shared_brand_profiles" ON public.brand_profiles FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "insert_own_brand_profiles" ON public.brand_profiles;
CREATE POLICY "insert_own_brand_profiles" ON public.brand_profiles FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = created_by
    AND (
      template_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.templates t
        WHERE t.id = brand_profiles.template_id
          AND t.created_by = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "update_own_brand_profiles" ON public.brand_profiles;
CREATE POLICY "update_own_brand_profiles" ON public.brand_profiles FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = created_by
    AND (
      template_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.templates t
        WHERE t.id = brand_profiles.template_id
          AND t.created_by = auth.uid()
      )
    )
  )
  WITH CHECK (
    auth.uid() = created_by
    AND (
      template_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.templates t
        WHERE t.id = brand_profiles.template_id
          AND t.created_by = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "delete_own_brand_profiles" ON public.brand_profiles;
CREATE POLICY "delete_own_brand_profiles" ON public.brand_profiles FOR DELETE
  TO authenticated USING (auth.uid() = created_by);

INSERT INTO storage.buckets (id, name, public)
VALUES ('brand-assets', 'brand-assets', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "select_shared_brand_assets" ON storage.objects;
CREATE POLICY "select_shared_brand_assets" ON storage.objects FOR SELECT
  TO authenticated USING (bucket_id = 'brand-assets');

DROP POLICY IF EXISTS "insert_own_brand_assets" ON storage.objects;
CREATE POLICY "insert_own_brand_assets" ON storage.objects FOR INSERT
  TO authenticated WITH CHECK (
    bucket_id = 'brand-assets'
    AND (storage.foldername(name))[1] = 'profiles'
    AND EXISTS (
      SELECT 1 FROM public.brand_profiles bp
      JOIN public.templates t ON t.id = bp.template_id
      WHERE bp.id::text = (storage.foldername(name))[2]
        AND t.created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "delete_own_brand_assets" ON storage.objects;
CREATE POLICY "delete_own_brand_assets" ON storage.objects FOR DELETE
  TO authenticated USING (
    bucket_id = 'brand-assets'
    AND EXISTS (
      SELECT 1 FROM public.brand_profiles bp
      JOIN public.templates t ON t.id = bp.template_id
      WHERE bp.id::text = (storage.foldername(name))[2]
        AND t.created_by = auth.uid()
    )
  );

INSERT INTO public.brand_profiles (
  slug,
  brand_name,
  source_document,
  profile,
  asset_keys,
  parser_version
)
VALUES (
  'rosvodokanal',
  'ГК «Росводоканал»',
  'Единые стандарты фирменного стиля.pdf',
  '{
    "brand_name": "ГК «Росводоканал»",
    "source_document": "Единые стандарты фирменного стиля.pdf",
    "palette": {
      "primary": [
        {"name": "Тёмно-синий", "rgb": [36, 57, 112], "hex": "#243970", "pantone": "275 C"},
        {"name": "Синий", "rgb": [16, 116, 185], "hex": "#1074B9", "pantone": "300 C"},
        {"name": "Красный", "rgb": [234, 34, 45], "hex": "#EA222D", "pantone": "485 C"}
      ],
      "secondary": [
        {"name": "Белый", "rgb": [255, 255, 255], "hex": "#FFFFFF"},
        {"name": "Светло-серый", "rgb": [210, 210, 210], "hex": "#D2D2D2", "usage": "фоновый"},
        {"name": "Голубой", "rgb": [101, 179, 228], "hex": "#65B3E4", "usage": "мероприятия"},
        {"name": "Тёмно-красный", "rgb": [168, 51, 56], "hex": "#A83338", "usage": "мероприятия"}
      ],
      "metallic": [
        {"name": "Золото", "pantone": "871 C", "usage": "VIP-сувениры, тиснение"},
        {"name": "Серебро", "pantone": "877 C", "usage": "VIP-сувениры, тиснение"}
      ]
    },
    "fonts": {
      "primary": {
        "family": "PF BeauSans Pro",
        "weights": ["Light", "Regular", "Bbook", "Bold"],
        "mapping": {
          "title": "PF BeauSans Pro Bold",
          "subtitle": "PF BeauSans Pro Bbook",
          "body": "PF BeauSans Pro Regular",
          "accent": "PF BeauSans Pro Light"
        }
      },
      "fallback": {"family": "Arial", "weights": ["Regular", "Bold"], "usage": "офисная документация, электронные письма"}
    },
    "rules": {
      "logo": [
        "Не изменять пропорции и цвета логотипа",
        "Не размещать логотип на сложносоставном фоне и фотографиях",
        "Не нарушать охранное поле (минимум — высота буквы «Р»)",
        "Минимальный размер: 14 мм"
      ],
      "color_usage": "Хотя бы один основной или дополнительный корпоративный цвет обязателен в любом цветовом продукте",
      "wave_usage": "Волна — разделяющий, ограничивающий или фоновый элемент"
    }
  }'::jsonb,
  '{
    "logo_vertical": "brands/rosvodokanal/logo_vertical.png",
    "logo_horizontal": "brands/rosvodokanal/logo_horizontal.png",
    "logo_latin": "brands/rosvodokanal/logo_horizontal_latin.png",
    "logo_vertical_monochrome": "brands/rosvodokanal/logo_vertical_monochrome.png",
    "logo_horizontal_monochrome": "brands/rosvodokanal/logo_horizontal_monochrome.png",
    "logo_latin_monochrome": "brands/rosvodokanal/logo_horizontal_latin_monochrome.png",
    "wave_element": "brands/rosvodokanal/wave.png",
    "wave_monochrome": "brands/rosvodokanal/wave_monochrome.png"
  }'::jsonb,
  '1.0'
)
ON CONFLICT (slug) DO NOTHING;