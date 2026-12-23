import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { ModelCache } from '@/packages/scene-player';

/**
 * The viewport's GLB source on the shared cache. Nothing stays cached after
 * the last release, including loads that finish late.
 */
export class ModelPool extends ModelCache<GLTF> {
  private draco: DRACOLoader;
  constructor(load?: (url: string) => Promise<GLTF>) {
    const loader = new GLTFLoader(), draco = new DRACOLoader();
    const media = process.env.NEXT_PUBLIC_MEDIA_BASE_URL;
    if (media) { draco.setDecoderPath(`${media.replace(/\/+$/, '')}/static/draco/gltf/`); loader.setDRACOLoader(draco); }
    super({ load: load ?? (url => loader.loadAsync(url)), capacity: 0, closedMessage: 'Viewport has closed' });
    this.draco = draco;
  }
  dispose() { super.dispose(); this.draco.dispose(); }
}
