// supabaseClient.js
// Cliente Supabase partilhado pela autenticação (auth.js) e pela
// sincronização de dados (dataService.js).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

// A chave "publishable" é pública por natureza: a segurança depende das
// políticas RLS das tabelas no Supabase.
export const SUPABASE_URL = "https://agmoetqqqucrtmzuuluv.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_rlxHz8txXHldW8ut5EFezQ__bfrFE9h";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

