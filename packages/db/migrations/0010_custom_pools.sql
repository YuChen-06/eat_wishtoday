CREATE TABLE custom_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id),
  user_id uuid NOT NULL,
  name text NOT NULL,
  note text,
  location_label text,
  price_hint numeric(12,2),
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custom_candidates_owner_id_uq UNIQUE (school_id,user_id,id),
  CONSTRAINT custom_candidates_user_fk FOREIGN KEY (school_id,user_id) REFERENCES users(school_id,id),
  CONSTRAINT custom_candidate_name_ck CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT custom_candidate_note_ck CHECK (note IS NULL OR length(note) <= 1000),
  CONSTRAINT custom_candidate_location_ck CHECK (location_label IS NULL OR length(location_label) <= 200),
  CONSTRAINT custom_candidate_price_ck CHECK (price_hint IS NULL OR price_hint >= 0)
);

CREATE TABLE custom_pools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id),
  user_id uuid NOT NULL,
  name text NOT NULL,
  share_token_digest text,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custom_pools_owner_id_uq UNIQUE (school_id,user_id,id),
  CONSTRAINT custom_pools_user_fk FOREIGN KEY (school_id,user_id) REFERENCES users(school_id,id),
  CONSTRAINT custom_pools_name_ck CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  CONSTRAINT custom_pools_share_digest_ck CHECK (share_token_digest IS NULL OR share_token_digest ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX custom_pools_share_digest_uq ON custom_pools(share_token_digest) WHERE share_token_digest IS NOT NULL;
CREATE INDEX custom_pools_owner_id_idx ON custom_pools(school_id,user_id,id);

CREATE TABLE custom_pool_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  user_id uuid NOT NULL,
  pool_id uuid NOT NULL,
  offering_id uuid,
  custom_candidate_id uuid,
  position integer NOT NULL CHECK (position >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custom_pool_items_pool_fk FOREIGN KEY (school_id,user_id,pool_id) REFERENCES custom_pools(school_id,user_id,id) ON DELETE CASCADE,
  CONSTRAINT custom_pool_items_offering_fk FOREIGN KEY (school_id,offering_id) REFERENCES offerings(school_id,id),
  CONSTRAINT custom_pool_items_candidate_fk FOREIGN KEY (school_id,user_id,custom_candidate_id) REFERENCES custom_candidates(school_id,user_id,id),
  CONSTRAINT custom_pool_item_one_target_ck CHECK ((offering_id IS NOT NULL AND custom_candidate_id IS NULL) OR (offering_id IS NULL AND custom_candidate_id IS NOT NULL)),
  CONSTRAINT custom_pool_items_position_uq UNIQUE (pool_id,position)
);
CREATE UNIQUE INDEX custom_pool_items_offering_uq ON custom_pool_items(pool_id,offering_id) WHERE offering_id IS NOT NULL;
CREATE UNIQUE INDEX custom_pool_items_candidate_uq ON custom_pool_items(pool_id,custom_candidate_id) WHERE custom_candidate_id IS NOT NULL;
CREATE INDEX custom_pool_items_candidate_idx ON custom_pool_items(user_id,custom_candidate_id) WHERE custom_candidate_id IS NOT NULL;
