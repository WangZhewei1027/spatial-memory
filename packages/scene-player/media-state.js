import { mediaTime, sampleFade, sampleVolume } from '../scene-core/index.js';

export const DEFAULT_MEDIA = { trimStartSeconds: 0, trimEndSeconds: null, playbackRate: 1, volume: 1, muted: false, loop: false };

/**
 * What one audio or video source should be doing at a scene time: where in the file,
 * whether it plays, how loud, and which pass of its loop it is on.
 *
 * `sourceDuration` is the file's own length once known. The scene owns loops and
 * trims, so hosts never use a player's native looping.
 */
export function sampleMediaPlayback(instance, time, playing, sceneDuration, sourceDuration, spatialGain = 1) {
  const settings = { ...DEFAULT_MEDIA, ...instance.media };
  const presentation = sampleFade(instance, time, sceneDuration);
  const sourceEnd = Number.isFinite(sourceDuration) && sourceDuration >= 0 ? sourceDuration : Infinity;
  const start = Math.min(sourceEnd, settings.trimStartSeconds);
  const end = Math.min(sourceEnd, settings.trimEndSeconds === null ? Infinity : settings.trimEndSeconds);
  const span = end - start;
  const local = Math.max(0, time - (instance.timing?.startSeconds ?? 0));
  // An empty range has nothing to play, looping or not.
  const shouldPlay = playing && presentation.visible && span > 0 && (settings.loop || local < span);
  return {
    visible: presentation.visible,
    opacity: presentation.opacity,
    sourceTime: mediaTime(presentation.visible ? time : 0, settings, instance.timing, sourceDuration),
    shouldPlay,
    volume: Math.max(0, Math.min(1, sampleVolume(instance, time) * presentation.opacity * spatialGain)),
    cycle: settings.loop && Number.isFinite(span) && span > 0 && presentation.visible ? Math.floor(local / span) : 0,
  };
}
