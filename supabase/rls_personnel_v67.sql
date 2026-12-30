-- Supabase SQL Migration - RLS Personnel
ALTER TABLE personnel ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owner et Admin gestion totale personnel" ON personnel
  FOR ALL USING (auth.jwt() ->> 'role' IN ('owner', 'admin'));

CREATE POLICY "Manager lecture et modification personnel" ON personnel
  FOR SELECT, UPDATE USING (auth.jwt() ->> 'role' IN ('owner', 'admin', 'manager'));

CREATE POLICY "Utilisateur voit son propre profil" ON personnel
  FOR SELECT USING (auth.uid()::text = id::text);
