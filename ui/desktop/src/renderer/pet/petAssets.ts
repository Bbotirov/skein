import type { PetVisualKey } from '../../shared/pet';

import qIdleAnim from '../../../resources/pet/idle-CQ1kV_ci.webp';
import qIdleStill from '../../../resources/pet/idle-still-CxxUmdSF.webp';
import qRunAnim from '../../../resources/pet/running-DhjlRvpK.webp';
import qRunStill from '../../../resources/pet/running-still-D3n27TA5.webp';
import qWaitAnim from '../../../resources/pet/waiting-GFVosEcH.webp';
import qWaitStill from '../../../resources/pet/waiting-still-CHI67WZK.webp';
import qRevAnim from '../../../resources/pet/review-DUTVSCZ_.webp';
import qRevStill from '../../../resources/pet/review-still-D8bWXUHD.webp';
import qFailAnim from '../../../resources/pet/failed-6XD83GqD.webp';
import qFailStill from '../../../resources/pet/failed-still-Dx6RREsS.webp';
import qWaveAnim from '../../../resources/pet/waving-ChdOCf1G.webp';
import qWaveStill from '../../../resources/pet/waving-still-ljqEf9-B.webp';
import qJumpAnim from '../../../resources/pet/jumping-CuNkPdHT.webp';
import qJumpStill from '../../../resources/pet/jumping-still-CsbPO5pS.webp';
import qLeftAnim from '../../../resources/pet/running-left-WVjl70Pb.webp';
import qLeftStill from '../../../resources/pet/running-left-still-7G_3Mjpr.webp';
import qRightAnim from '../../../resources/pet/running-right-B7NDFL_2.webp';
import qRightStill from '../../../resources/pet/running-right-still-D0TEj3RN.webp';
import qEyeAnim from '../../../resources/pet/idle-eye-CQQYqhz4.webp';
import qEyeStill from '../../../resources/pet/idle-eye-still-DlGv4qwp.webp';

export interface SpritePair {
  animatedSrc: string;
  stillSrc: string;
}

export type PetSpriteMap = Record<PetVisualKey, SpritePair>;

/**
 * S25: Qoduck is the only pet. Its "look" poses are its own side-facing frames (the first frame of
 * the drag-left/right runs); looking up or down plays the idle-eye animation.
 */
export const QODUCK_SPRITES: PetSpriteMap = {
  idle: { animatedSrc: qIdleAnim, stillSrc: qIdleStill },
  running: { animatedSrc: qRunAnim, stillSrc: qRunStill },
  waiting: { animatedSrc: qWaitAnim, stillSrc: qWaitStill },
  review: { animatedSrc: qRevAnim, stillSrc: qRevStill },
  failed: { animatedSrc: qFailAnim, stillSrc: qFailStill },
  waving: { animatedSrc: qWaveAnim, stillSrc: qWaveStill },
  jumping: { animatedSrc: qJumpAnim, stillSrc: qJumpStill },
  runningLeft: { animatedSrc: qLeftAnim, stillSrc: qLeftStill },
  runningRight: { animatedSrc: qRightAnim, stillSrc: qRightStill },
  lookLeft: { animatedSrc: qLeftStill, stillSrc: qLeftStill },
  lookRight: { animatedSrc: qRightStill, stillSrc: qRightStill },
  idleEye: { animatedSrc: qEyeAnim, stillSrc: qEyeStill },
};

/** Cursor direction (16 sectors clockwise from up) → the Qoduck look pose. */
export function lookVisualFor(direction: number | null): 'lookLeft' | 'lookRight' | 'idleEye' | null {
  if (direction === null) return null;
  if (direction >= 1 && direction <= 7) return 'lookRight';
  if (direction >= 9 && direction <= 15) return 'lookLeft';
  return 'idleEye';
}
