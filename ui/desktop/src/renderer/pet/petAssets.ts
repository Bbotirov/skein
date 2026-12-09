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

import kIdleAnim from '../../../resources/pet/idle-d24xaeJo.webp';
import kIdleStill from '../../../resources/pet/idle-still-pQaYwoLe.webp';
import kRunAnim from '../../../resources/pet/running-BqtGFDyu.webp';
import kRunStill from '../../../resources/pet/running-still-z2tKxgpY.webp';
import kWaitAnim from '../../../resources/pet/waiting-DO1hEa_Y.webp';
import kWaitStill from '../../../resources/pet/waiting-still-FcYseAfq.webp';
import kRevAnim from '../../../resources/pet/review-Dc0cR2By.webp';
import kRevStill from '../../../resources/pet/review-still-C6Z_UYWw.webp';
import kFailAnim from '../../../resources/pet/failed-D9fMMBN9.webp';
import kFailStill from '../../../resources/pet/failed-still-COqCfv4i.webp';
import kWaveAnim from '../../../resources/pet/waving-C4roHosk.webp';
import kWaveStill from '../../../resources/pet/waving-still-daqnDblY.webp';
import kJumpAnim from '../../../resources/pet/jumping-C-Axy96W.webp';
import kJumpStill from '../../../resources/pet/jumping-still-DuMEqiyI.webp';
import kLeftAnim from '../../../resources/pet/running-left-BNO92l2O.webp';
import kLeftStill from '../../../resources/pet/running-left-still-DOppAM-H.webp';
import kRightAnim from '../../../resources/pet/running-right-Dg_BLfBW.webp';
import kRightStill from '../../../resources/pet/running-right-still-CwOK1xQv.webp';
import kEyeAnim from '../../../resources/pet/idleEye-B1EAAvTB.webp';
import kEyeStill from '../../../resources/pet/idleEye-still-DovN0jYy.webp';

import look0 from '../../../resources/pet/look0-1eFf1bS7.webp';
import look1 from '../../../resources/pet/look1-D9fn7muv.webp';
import look2 from '../../../resources/pet/look2-DYv4uHSk.webp';
import look3 from '../../../resources/pet/look3-EcCNorVH.webp';
import look4 from '../../../resources/pet/look4-CftPeIZs.webp';
import look5 from '../../../resources/pet/look5-Bkai2Zhr.webp';
import look6 from '../../../resources/pet/look6-BcsDIoS6.webp';
import look7 from '../../../resources/pet/look7-BVHNIIib.webp';
import look8 from '../../../resources/pet/look8-CI4RMFpe.webp';
import look9 from '../../../resources/pet/look9-CUOj-dMs.webp';
import look10 from '../../../resources/pet/look10-Be16Vb8b.webp';
import look11 from '../../../resources/pet/look11-BO06YhXg.webp';
import look12 from '../../../resources/pet/look12-kZLJ0mOM.webp';
import look13 from '../../../resources/pet/look13-BztODZdV.webp';
import look14 from '../../../resources/pet/look14-BAg01gFU.webp';
import look15 from '../../../resources/pet/look15-BpYMIYnz.webp';

export interface SpritePair {
  animatedSrc: string;
  stillSrc: string;
}

export type PetSpriteMap = Record<PetVisualKey, SpritePair>;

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
  lookLeft: { animatedSrc: qIdleAnim, stillSrc: qIdleStill },
  lookRight: { animatedSrc: qIdleAnim, stillSrc: qIdleStill },
  idleEye: { animatedSrc: qEyeAnim, stillSrc: qEyeStill },
};

export const KLEIDIS_DOG_SPRITES: PetSpriteMap = {
  idle: { animatedSrc: kIdleAnim, stillSrc: kIdleStill },
  running: { animatedSrc: kRunAnim, stillSrc: kRunStill },
  waiting: { animatedSrc: kWaitAnim, stillSrc: kWaitStill },
  review: { animatedSrc: kRevAnim, stillSrc: kRevStill },
  failed: { animatedSrc: kFailAnim, stillSrc: kFailStill },
  waving: { animatedSrc: kWaveAnim, stillSrc: kWaveStill },
  jumping: { animatedSrc: kJumpAnim, stillSrc: kJumpStill },
  runningLeft: { animatedSrc: kLeftAnim, stillSrc: kLeftStill },
  runningRight: { animatedSrc: kRightAnim, stillSrc: kRightStill },
  lookLeft: { animatedSrc: look15, stillSrc: look15 },
  lookRight: { animatedSrc: look0, stillSrc: look0 },
  idleEye: { animatedSrc: kEyeAnim, stillSrc: kEyeStill },
};

/**
 * The 16 cursor-tracking frames shipped in `resources/pet` belong to the
 * Kleidis Dog skin. Qoduck has no look frames in the asset pack, so cursor
 * tracking must not swap its sprite to another character.
 */
export const LOOK_FRAMES: string[] = [
  look0,
  look1,
  look2,
  look3,
  look4,
  look5,
  look6,
  look7,
  look8,
  look9,
  look10,
  look11,
  look12,
  look13,
  look14,
  look15,
];

export function getSpriteMapForPet(petId: string): PetSpriteMap {
  return petId === 'kleidisDog' ? KLEIDIS_DOG_SPRITES : QODUCK_SPRITES;
}

export function getLookFramesForPet(petId: string): string[] {
  return petId === 'kleidisDog' ? LOOK_FRAMES : [];
}
