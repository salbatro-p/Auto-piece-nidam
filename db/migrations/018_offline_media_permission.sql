ALTER TABLE media_source_licenses
  ADD COLUMN offline_display_permitted boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT offline_requires_internal_display
    CHECK (NOT offline_display_permitted OR internal_display_permitted);
