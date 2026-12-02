import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { mensagemErro } from '../services/rpc';

/**
 * Carrega dados ao abrir/voltar para a tela (mesmo padrão useFocusEffect das demais telas),
 * com estados de carregamento, erro e "puxar para atualizar".
 * `carregar` deve ser estável (useCallback) — mudar suas dependências recarrega.
 */
export function useCarregar<T>(carregar: () => Promise<T>) {
  const [dados, setDados] = useState<T | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [atualizando, setAtualizando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const seq = useRef(0);

  const executar = useCallback(async (manual = false) => {
    const id = ++seq.current;
    if (manual) setAtualizando(true);
    try {
      const r = await carregar();
      if (id === seq.current) { setDados(r); setErro(null); }
    } catch (e) {
      if (id === seq.current) setErro(mensagemErro(e));
    } finally {
      if (id === seq.current) { setCarregando(false); setAtualizando(false); }
    }
  }, [carregar]);

  useFocusEffect(useCallback(() => { executar(); }, [executar]));

  return { dados, carregando, atualizando, erro, recarregar: () => executar(), puxar: () => executar(true) };
}
