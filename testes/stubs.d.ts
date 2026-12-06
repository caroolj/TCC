declare const require: any;
declare const process: any;
declare namespace JSX { interface Element {} interface IntrinsicElements { [k: string]: any } interface ElementChildrenAttribute { children: {} } }
declare module 'react' {
  export function useState<T>(init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void];
  export function useRef<T>(v: T): { current: T };
  export function useEffect(f: () => void | (() => void), deps?: any[]): void;
  export function useCallback<T extends (...a: any[]) => any>(f: T, deps: any[]): T;
  export function useMemo<T>(f: () => T, deps: any[]): T;
  const React: any; export default React; export type ReactNode = any;
}
declare module 'react-native' {
  export const View: any, Switch: any, Text: any, ScrollView: any, TouchableOpacity: any, TextInput: any, Modal: any, Alert: any,
    ActivityIndicator: any, RefreshControl: any, KeyboardAvoidingView: any, Platform: any, Pressable: any;
  export function FlatList<T>(p: { data: T[]; keyExtractor: (i: T) => string; renderItem: (i: { item: T }) => any; [k: string]: any }): any;
  export const StyleSheet: { create<T>(s: T): T };
}
declare module '@react-navigation/native' { export function useFocusEffect(cb: () => void | (() => void)): void; }
declare module '@expo/vector-icons' { export const Ionicons: any; }
declare module 'expo-clipboard' { export function setStringAsync(t: string): Promise<boolean>; }
declare module '@react-native-community/datetimepicker' { const D: any; export default D; export const DateTimePickerAndroid: any; }
declare function setTimeout(f: () => void, ms: number): any;
declare function clearTimeout(t: any): void;
declare namespace React { type ReactNode = any }
declare module '@tanstack/react-query' {
  export function useQuery<T>(o: { queryKey: any[]; queryFn: () => Promise<T> }): { data: T | undefined; isLoading: boolean; error: unknown };
  export function useMutation<T = any, V = any>(o: any): { mutate: (v: V) => void; isPending: boolean };
  export function useQueryClient(): { invalidateQueries: (o: any) => void };
}
