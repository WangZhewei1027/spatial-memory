import { LoopOnce } from 'three';

/**
 * The clip an instance asks for: by index, or by a name that exactly one clip
 * carries. A missing or ambiguous name selects nothing; hosts report it.
 */
export function selectClip(animations, animation) {
  if (!animation || typeof animation !== 'object') return null;
  if (Number.isInteger(animation.clipIndex)) return animations[animation.clipIndex] || null;
  if (typeof animation.clipName === 'string') {
    let found = null;
    for (const clip of animations) {
      if (clip.name !== animation.clipName) continue;
      if (found) return null;
      found = clip;
    }
    return found;
  }
  return null;
}

/** The scene clock sets `action.time`; the mixer never advances on its own. */
export function startClip(mixer, clip) {
  const action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.enabled = true;
  action.play();
  return action;
}
