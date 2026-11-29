import { Linking } from 'react-native';
import { safeLink } from './native-data';

export async function openLink(value: string) {
  await Linking.openURL(safeLink(value));
}
