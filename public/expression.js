const visionPackage = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const modelPath = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export async function loadFaceLandmarker() {
  const { FaceLandmarker, FilesetResolver } = await import(visionPackage + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(visionPackage + '/wasm');
  return FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
  });
}

export function expressionScores(categories) {
  if (!categories?.length) return null;
  const scores = new Map(categories.map(({ categoryName, score }) => [categoryName, score]));
  const score = name => scores.get(name) ?? 0;
  const bilateral = name => (score(name + 'Left') + score(name + 'Right')) / 2;
  const smile = bilateral('mouthSmile');
  const frown = bilateral('mouthFrown');
  const arousal = Math.max(score('jawOpen'), score('browInnerUp'), bilateral('browDown'),
    bilateral('eyeWide'), bilateral('mouthPress'), smile);
  const positive = .86 * smile + .14 * Math.min(smile, bilateral('cheekSquint'));
  const negative = .62 * frown + .24 * bilateral('browDown') + .14 * bilateral('noseSneer');
  return { valence: positive - negative, arousal };
}

export const calibrationDuration = 3000;
const frameGap = 550;
const trackingGap = 1500;

function facePosition(landmarks) {
  const left = landmarks?.[33];
  const right = landmarks?.[263];
  if (!left || !right) return null;
  const span = Math.hypot(right.x - left.x, right.y - left.y);
  if (!Number.isFinite(span) || span < .025) return null;
  return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, span };
}

function median(samples, key) {
  const values = samples.map(sample => sample[key]).sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
}

export function createFaceCalibration() {
  let reference = [];
  let anchor;
  let baseline;
  let lastSeen = null;
  let smoothedValence = 0;
  let smoothedArousal = 0;
  let calibrationId = 0;

  function reset() {
    reference = [];
    anchor = undefined;
    baseline = undefined;
    lastSeen = null;
    smoothedValence = 0;
    smoothedArousal = 0;
  }

  function update(scores, landmarks, now) {
    const position = scores && facePosition(landmarks);
    const gap = lastSeen === null ? 0 : now - lastSeen;
    if (gap >= trackingGap) reset();
    if (!position) {
      reference = [];
      anchor = undefined;
      return { state: 'searching' };
    }
    lastSeen = now;

    if (!baseline) {
      const moved = anchor && (Math.hypot(position.x - anchor.position.x, position.y - anchor.position.y)
        > .45 * anchor.position.span || Math.abs(position.span / anchor.position.span - 1) > .25);
      const expressionChanged = anchor && (Math.abs(scores.valence - anchor.scores.valence) > .13
        || Math.abs(scores.arousal - anchor.scores.arousal) > .3);
      if (!anchor || gap >= frameGap || moved || expressionChanged) {
        reference = [];
        anchor = { now, position, scores };
      }
      reference.push(scores);
      const elapsed = now - anchor.now;
      if (elapsed < calibrationDuration || reference.length < 12) {
        return { state: 'calibrating', remainingMs: Math.max(0, calibrationDuration - elapsed) };
      }
      baseline = { valence: median(reference, 'valence'), arousal: median(reference, 'arousal') };
      calibrationId++;
      reference = [];
      anchor = undefined;
      return { state: 'ready', calibrationId, valence: 0, arousal: 0 };
    }

    const delta = scores.valence - baseline.valence;
    const valence = Math.sign(delta) * Math.min(1, Math.max(0, Math.abs(delta) - .012) / .18);
    const arousal = Math.min(1, Math.max(0, scores.arousal - baseline.arousal - .02)
      / Math.max(.18, 1 - baseline.arousal - .02));
    smoothedValence += .55 * (valence - smoothedValence);
    smoothedArousal += .55 * (arousal - smoothedArousal);
    return { state: 'ready', calibrationId, valence: smoothedValence, arousal: smoothedArousal };
  }

  return { reset, update };
}
