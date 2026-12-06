import { supabase } from '../lib/supabase';

export class ErroNegocio extends Error {
  codigo?: string;
  constructor(mensagem: string, codigo?: string) {
    super(mensagem);
    this.name = 'ErroNegocio';
    this.codigo = codigo;
  }
}

/** Converte erro do Supabase/PostgREST/rede em uma mensagem clara em português. */
export function traduzirErro(error: any): ErroNegocio {
  const bruto: string = String(error?.message ?? error ?? 'Erro desconhecido.');
  if (/network request failed|failed to fetch|network error|timeout/i.test(bruto)) {
    return new ErroNegocio('Sem conexão com o servidor. Verifique a internet e tente novamente.', 'REDE');
  }
  const m = bruto.match(/^(SALDO_PENDENTE|RECEBIDO_DIVERGENTE|ESTOQUE_INSUFICIENTE|ESTOQUE_JA_CONSUMIDO):\s*(.*)$/s);
  if (m) return new ErroNegocio(m[2], m[1]);
  if (error?.code === '42501' || /permission denied|row-level security/i.test(bruto)) {
    return new ErroNegocio('Operação não permitida para esta conta.', 'PERMISSAO');
  }
  return new ErroNegocio(bruto, error?.code);
}

export const mensagemErro = (e: any): string => (e instanceof ErroNegocio ? e.message : traduzirErro(e).message);

export async function chamarRpc<T = any>(nome: string, args: Record<string, unknown>): Promise<T> {
  let resp: { data: any; error: any };
  try {
    resp = await supabase.rpc(nome, args);
  } catch (e) {
    throw traduzirErro(e);
  }
  if (resp.error) throw traduzirErro(resp.error);
  return resp.data as T;
}

export function checar<T>(resp: { data: T | null; error: any }): T {
  if (resp.error) throw traduzirErro(resp.error);
  return resp.data as T;
}
