import React from 'react';
import { createDrawerNavigator, DrawerContentScrollView, DrawerItemList, DrawerItem } from '@react-navigation/drawer';
import { Ionicons } from '@expo/vector-icons';
import { Alert, View, StyleSheet } from 'react-native';
import { useAuth } from '../context/AuthContext';

import HomeScreen from '../screens/HomeScreen';
import EstoqueScreen from '../screens/EstoqueScreen';
import ReceitasScreen from '../screens/ReceitasScreen';
import PedidosScreen from '../screens/PedidosScreen';
import FinanceiroScreen from '../screens/FinanceiroScreen';
import AnalisesScreen from '../screens/AnalisesScreen';

import ClientesScreen from '../screens/ClientesScreen';
import ClienteDetalheScreen from '../screens/ClienteDetalheScreen';
import EncomendasScreen from '../screens/EncomendasScreen';
import NovaEncomendaScreen from '../screens/NovaEncomendaScreen';
import EncomendaDetalheScreen from '../screens/EncomendaDetalheScreen';
import FluxoCaixaScreen from '../screens/FluxoCaixaScreen';


const Drawer = createDrawerNavigator();

// Componente personalizado para organizar o menu e jogar o "Sair" para o rodapé
function CustomDrawerContent(props: any) {
  const { signOut } = useAuth();

  const handleLogout = () => {
    Alert.alert(
      'Sair da Conta',
      'Deseja mesmo terminar a sua sessão?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Sair', style: 'destructive', onPress: () => signOut() },
      ]
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <DrawerContentScrollView {...props} contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-between' }}>
        {/* Itens principais do Menu */}
        <View>
          <DrawerItemList {...props} />
        </View>

        {/* Botão de Sair fixado no final */}
        <View style={styles.logoutContainer}>
          <DrawerItem
            label="Sair da Conta"
            labelStyle={styles.logoutLabel}
            icon={({ size }) => <Ionicons name="log-out-outline" size={size} color="#E74C3C" />}
            onPress={handleLogout}
          />
        </View>
      </DrawerContentScrollView>
    </View>
  );
}

export default function AppNavigator() {
  return (
    <Drawer.Navigator
      drawerContent={(props) => <CustomDrawerContent {...props} />}
      screenOptions={{
        headerStyle: { backgroundColor: '#2C3E50' },
        headerTintColor: '#FFF',
        headerTitleStyle: { fontWeight: 'bold' },
        drawerActiveTintColor: '#E74C3C',
        drawerInactiveTintColor: '#7F8C8D',
        drawerLabelStyle: { fontSize: 15, fontWeight: '600' },
      }}
    >
      <Drawer.Screen 
        name="Home" 
        component={HomeScreen} 
        options={{
          title: 'Dashboard',
          drawerIcon: ({ color, size }) => <Ionicons name="grid-outline" size={size} color={color} />
        }}
      />

      <Drawer.Screen 
        name="Estoque" 
        component={EstoqueScreen} 
        options={{
          title: 'Estoque',
          drawerIcon: ({ color, size }) => <Ionicons name="cube-outline" size={size} color={color} />
        }}
      />

      <Drawer.Screen 
        name="Receitas" 
        component={ReceitasScreen} 
        options={{
          title: 'Receitas',
          drawerIcon: ({ color, size }) => <Ionicons name="book-outline" size={size} color={color} />
        }}
      />

      <Drawer.Screen 
        name="Pedidos" 
        component={PedidosScreen} 
        options={{
          title: 'Pedidos',
          drawerIcon: ({ color, size }) => <Ionicons name="receipt-outline" size={size} color={color} />
        }}
      />

      <Drawer.Screen name="Encomendas" component={EncomendasScreen}
         options={{ title: 'Encomendas', drawerIcon: ({ color, size }) => <Ionicons name="calendar-outline" size={size} color={color} /> }} />
            <Drawer.Screen name="Clientes" component={ClientesScreen}
                options={{ title: 'Clientes', drawerIcon: ({ color, size }) => <Ionicons name="people-outline" size={size} color={color} /> }} />

        {/* telas internas: ficam fora do menu lateral */}
      <Drawer.Screen name="ClienteDetalhe" component={ClienteDetalheScreen} options={{ drawerItemStyle: { display: 'none' } }} />
      <Drawer.Screen name="NovaEncomenda" component={NovaEncomendaScreen} options={{ drawerItemStyle: { display: 'none' } }} />
      <Drawer.Screen name="EncomendaDetalhe" component={EncomendaDetalheScreen} options={{ drawerItemStyle: { display: 'none' } }} />



      <Drawer.Screen
        name="Financeiro"
        component={FinanceiroScreen}
        options={{
          title: 'Financeiro',
          drawerIcon: ({ color, size }) => <Ionicons name="wallet-outline" size={size} color={color} />
        }}
      />

      <Drawer.Screen 
        name="Analises" 
        component={AnalisesScreen} 
        options={{
          title: 'Análises',
          drawerIcon: ({ color, size }) => <Ionicons name="bar-chart-outline" size={size} color={color} />
        }}
      />

        <Drawer.Screen 
        name="FluxoCaixa" 
        component={FluxoCaixaScreen}
        options={{ title: 'Fluxo de Caixa', 
        drawerIcon: ({ color, size }) => <Ionicons name="wallet-outline" size={size} color={color} /> }} />

    </Drawer.Navigator>
  );
}

const styles = StyleSheet.create({
  logoutContainer: {
    borderTopWidth: 1,
    borderTopColor: '#EAEDED',
    paddingVertical: 10,
    marginBottom: 15,
  },
  logoutLabel: {
    color: '#E74C3C',
    fontWeight: 'bold',
    fontSize: 15,
  },
});