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
  return { valence: smile - frown, arousal };
}
