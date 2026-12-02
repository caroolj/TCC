import { supabase } from '../lib/supabase';
import { Cliente, ClienteResumo, DadosCliente, EncomendaResumo } from '../types/encomendas';
import { checar, ErroNegocio } from './rpc';
import { digitos } from '../lib/encomendas';
import { normalizarResumo } from './encomendasService';

const num = (v: any) => (v === null || v === undefined ? 0 : Number(v));
const normalizarCliente = (c: any): ClienteResumo => ({
  ...c,
  qtd_encomendas: num(c.qtd_encomendas),
  qtd_abertas: num(c.qtd_abertas),
  total_encomendado: num(c.total_encomendado),
  total_recebido_liquido: num(c.total_recebido_liquido),
});

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function filtrarClientes<T extends { nome: string; telefone: string | null }>(lista: T[], busca: string): T[] {
  const termo = semAcento(busca ?? '');
  if (!termo) return lista;
  const dig = digitos(termo);
  return lista.filter(c =>
    semAcento(c.nome).includes(termo) || (dig.length >= 3 && digitos(c.telefone).includes(dig)));
}

export async function listarClientes(opcoes: { busca?: string; incluirArquivados?: boolean } = {}): Promise<ClienteResumo[]> {
  let q = supabase.from('vw_clientes_resumo').select('*').order('nome', { ascending: true });
  if (!opcoes.incluirArquivados) q = q.eq('ativo', true);
  const lista = (checar(await q) as any[]).map(normalizarCliente);
  return filtrarClientes(lista, opcoes.busca ?? '');
}

export async function obterCliente(id: string): Promise<ClienteResumo> {
  const r = checar(await supabase.from('vw_clientes_resumo').select('*').eq('id', id).maybeSingle());
  if (!r) throw new ErroNegocio('Cliente não encontrado.');
  return normalizarCliente(r);
}

export async function listarEncomendasDoCliente(clienteId: string): Promise<EncomendaResumo[]> {
  const r = checar(await supabase.from('vw_encomendas_resumo').select('*')
    .eq('cliente_id', clienteId).order('data_entrega', { ascending: false }).limit(200));
  return (r as any[]).map(normalizarResumo);
}

/** Possíveis duplicidades: mesmo nome (ignorando acentos/caixa) ou mesmo telefone. Apenas alerta. */
export async function buscarPossiveisDuplicados(dados: { nome: string; telefone: string }, ignorarId?: string): Promise<Cliente[]> {
  const r = checar(await supabase.from('clientes').select('*')) as Cliente[];
  const nome = semAcento(dados.nome);
  const dig = digitos(dados.telefone);
  return r.filter(c => c.id !== ignorarId && (
    (nome !== '' && semAcento(c.nome) === nome) ||
    (dig.length >= 8 && digitos(c.telefone) === dig)));
}

const limpar = (d: DadosCliente) => ({
  nome: d.nome.trim(),
  telefone: d.telefone.trim() === '' ? null : d.telefone.trim(),
  observacoes: d.observacoes.trim() === '' ? null : d.observacoes.trim(),
});

export function validarCliente(d: DadosCliente): string | null {
  if (!d.nome.trim()) return 'Informe o nome do cliente.';
  return null;
}

export async function criarCliente(dados: DadosCliente): Promise<Cliente> {
  const erro = validarCliente(dados);
  if (erro) throw new ErroNegocio(erro);
  return checar(await supabase.from('clientes').insert(limpar(dados)).select().single()) as Cliente;
}

export async function atualizarCliente(id: string, dados: DadosCliente): Promise<Cliente> {
  const erro = validarCliente(dados);
  if (erro) throw new ErroNegocio(erro);
  return checar(await supabase.from('clientes').update(limpar(dados)).eq('id', id).select().single()) as Cliente;
}

export async function arquivarCliente(id: string): Promise<void> {
  checar(await supabase.from('clientes').update({ ativo: false }).eq('id', id).select().single());
}
export async function reativarCliente(id: string): Promise<void> {
  checar(await supabase.from('clientes').update({ ativo: true }).eq('id', id).select().single());
}
