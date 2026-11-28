// Cliente Supabase com a chave de servidor (ignora RLS). Só existe no back-end.
import {createClient} from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (veja .env.example).');
  process.exit(1);
}

export const db = createClient(url, key, {
  auth: {persistSession: false, autoRefreshToken: false}
});

// Valida o token do usuário logado no painel e devolve o usuário (ou null)
export async function userFromToken(token) {
  if (!token) return null;
  const {data, error} = await db.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

export function must({data, error}) {
  if (error) throw error;
  return data;
}
