# Etapa 3 — Clientes e Encomendas (interface)

## 1. Instalar uma dependência
```
npx expo install expo-clipboard
```
(usada só pelo botão "Copiar dados para suporte"). `@react-native-community/datetimepicker` você já instalou.

## 2. Copiar os arquivos (todos NOVOS; nada existente é sobrescrito)
Copie a pasta `src/` deste pacote para dentro do `src/` do seu projeto, mantendo as subpastas:

| Pasta | Arquivos |
|---|---|
| `src/types` | `encomendas.ts` |
| `src/lib` | `encomendas.ts` |
| `src/services` | `rpc.ts`, `clientesService.ts`, `encomendasService.ts` |
| `src/hooks` | `useCarregar.ts` |
| `src/components/encomendas` | `estilos.ts`, `StatusBadge.tsx`, `EstadoTela.tsx`, `Banner.tsx`, `ModalOperacao.tsx`, `CampoDataHora.tsx`, `ClienteFormModal.tsx`, `ItensEditor.tsx`, `OperacoesEncomenda.tsx` |
| `src/screens` | `ClientesScreen.tsx`, `ClienteDetalheScreen.tsx`, `EncomendasScreen.tsx`, `NovaEncomendaScreen.tsx`, `EncomendaDetalheScreen.tsx` |

Atenção: `src/lib/encomendas.ts` e `src/types/encomendas.ts` são arquivos novos. Se já existir um arquivo com o mesmo nome no seu projeto, renomeie o meu antes de copiar.
Os arquivos importam `../lib/supabase`, `../lib/custo` (`formatarMoeda`) e `../context/AuthContext` (`useAuth`), que já existem no seu app.

## 3. Colar no `src/navigation/AppNavigator.tsx` (única alteração em arquivo existente)
No topo, junto dos outros imports:
```tsx
import ClientesScreen from '../screens/ClientesScreen';
import ClienteDetalheScreen from '../screens/ClienteDetalheScreen';
import EncomendasScreen from '../screens/EncomendasScreen';
import NovaEncomendaScreen from '../screens/NovaEncomendaScreen';
import EncomendaDetalheScreen from '../screens/EncomendaDetalheScreen';
```
Dentro do `<Drawer.Navigator>`, depois da tela "Pedidos" (ou onde preferir no menu):
```tsx
<Drawer.Screen name="Encomendas" component={EncomendasScreen}
  options={{ title: 'Encomendas', drawerIcon: ({ color, size }) => <Ionicons name="calendar-outline" size={size} color={color} /> }} />
<Drawer.Screen name="Clientes" component={ClientesScreen}
  options={{ title: 'Clientes', drawerIcon: ({ color, size }) => <Ionicons name="people-outline" size={size} color={color} /> }} />

{/* telas internas: ficam fora do menu lateral */}
<Drawer.Screen name="ClienteDetalhe" component={ClienteDetalheScreen} options={{ drawerItemStyle: { display: 'none' } }} />
<Drawer.Screen name="NovaEncomenda" component={NovaEncomendaScreen} options={{ drawerItemStyle: { display: 'none' } }} />
<Drawer.Screen name="EncomendaDetalhe" component={EncomendaDetalheScreen} options={{ drawerItemStyle: { display: 'none' } }} />
```
Não foi preciso instalar `native-stack`: o detalhe usa telas ocultas do próprio Drawer, com seta de voltar no cabeçalho.

## 4. Roteiro de teste manual no celular (10 min)
1. Clientes → **+** → cadastre "Ana" com telefone. Cadastre outra "ana" → deve aparecer o alerta de duplicidade e o botão "Salvar mesmo assim".
2. Encomendas → **+** → escolha a Ana, entrega com endereço, adicione uma receita e um item personalizado, escolha **Sinal 50%** → Criar.
3. No detalhe: confira número `#000001`, total, recebido, saldo; **Registrar recebimento** do saldo → situação "Quitada".
4. **Avançar** status até "Pronta" → **Marcar como entregue**. (Teste também com saldo pendente: aparece a confirmação.)
5. **Desfazer entrega** (motivo) → volta para "Pronta".
6. **Cancelar encomenda** com recebimento → escolha "Devolver parte" → depois **Registrar devolução**, **Anular** a devolução, **Alterar/Encerrar previsão**.
7. Confira o **Histórico** no fim da tela e o botão **Copiar dados para suporte** (cole numa conversa).
8. Faça login com a **outra conta**: não deve enxergar nada da primeira.
9. Abra Pedidos, Estoque, Receitas, Financeiro, Análises e Home: devem estar exatamente como antes.
