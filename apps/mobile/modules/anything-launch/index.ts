import { requireOptionalNativeModule } from 'expo';
import type { AndroidSharePayload } from '../../src/services/android-share-save';

export default requireOptionalNativeModule<{
  hide(reducedMotion: boolean): Promise<void>;
  isShareActivity?(): boolean;
  getSharePayload?(): AndroidSharePayload | null;
}>('AnythingLaunch');
