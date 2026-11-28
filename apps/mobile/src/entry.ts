import { AppRegistry, Platform } from 'react-native';
import { ShareSave } from './components/share-save';
import 'expo-router/entry';

if (Platform.OS === 'android') {
  AppRegistry.registerComponent('AnythingShare', () => ShareSave);
}
