const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const p2 = (n: number) => String(n).padStart(2, '0');

export function formatarDataCompleta(d: Date): string {
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} às ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

export function formatarEntregaCurta(d: Date): string {
  return `${DIAS[d.getDay()]}, ${p2(d.getDate())}/${p2(d.getMonth() + 1)} às ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

// Usa a data estruturada; se não existir (pedidos antigos), mostra o texto original
export function textoEntrega(
  p: { entrega_em?: string | null; data_entrega?: string | null },
  vazio = 'Não definida'
): string {
  if (p.entrega_em) {
    const d = new Date(p.entrega_em);
    if (!isNaN(d.getTime())) return formatarEntregaCurta(d);
  }
  return p.data_entrega && p.data_entrega.trim() ? p.data_entrega : vazio;
}