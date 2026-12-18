CREATE TABLE IF NOT EXISTS omnia_actions (
 id uuid PRIMARY KEY,
 owner_hash text NOT NULL,
 call_key text UNIQUE NOT NULL,
 action jsonb NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','cancelled')),
 result jsonb
);
CREATE INDEX IF NOT EXISTS omnia_actions_owner ON omnia_actions(owner_hash,status,expires_at);
