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

export function createValenceCalibration() {
  const reference = [];
  let baseline;
  let smoothed = 0;
  return function calibrate(raw) {
    if (baseline === undefined) {
      reference.push(raw);
      if (reference.length < 10) return null;
      reference.sort((a, b) => a - b);
      baseline = (reference[4] + reference[5]) / 2;
    }
    const delta = raw - baseline;
    const sensitivity = Math.sign(delta) * Math.min(1, Math.max(0, Math.abs(delta) - .012) / .18);
    smoothed += .55 * (sensitivity - smoothed);
    return smoothed;
  };
}
