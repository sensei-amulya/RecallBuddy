
import * as faceapi from 'face-api.js';

// Track whether models are loaded
let modelsLoaded = false;

/**
 * Load all required face-api.js models.
 * Models must be placed in /public/models/ directory.
 * @returns {Promise<boolean>}
 */
export async function loadModels() {
  if (modelsLoaded) return true;

  const MODEL_URL = '/models';

  try {
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
    ]);
    modelsLoaded = true;
    console.log('✅ Face-api.js models loaded successfully');
    return true;
  } catch (error) {
    console.error('❌ Error loading face-api.js models:', error);
    return false;
  }
}

/**
 * Detect all faces in a video element and return detections with descriptors.
 * Uses TinyFaceDetector for speed — ideal for real-time processing.
 * @param {HTMLVideoElement} videoElement
 * @returns {Promise<Array>} Array of face detections with landmarks and descriptors
 */
export async function detectFaces(videoElement) {
  if (!modelsLoaded || !videoElement) return [];

  try {
    const detections = await faceapi
      .detectAllFaces(videoElement, new faceapi.TinyFaceDetectorOptions({
        inputSize: 320,     // Lower = faster, higher = more accurate
        scoreThreshold: 0.5,
      }))
      .withFaceLandmarks()
      .withFaceDescriptors()
      .withFaceExpressions();

    return detections;
  } catch (error) {
    console.error('Face detection error:', error);
    return [];
  }
}

/**
 * Draw face detection results on a canvas overlay.
 * Renders bounding boxes with a sleek, AR-style appearance.
 * @param {HTMLCanvasElement} canvas
 * @param {Array} detections - Face detections from detectFaces()
 * @param {{ width: number, height: number }} displaySize
 * @param {Array} identifiedPeople - Array of { detection, person, contextReminder }
 */
export function drawDetections(canvas, detections, displaySize, identifiedPeople = []) {
  const ctx = canvas.getContext('2d');

  // Only resize canvas backing store when dimensions actually change
  if (canvas.width !== displaySize.width || canvas.height !== displaySize.height) {
    faceapi.matchDimensions(canvas, displaySize);
  }

  // Resize detections to match display
  const resizedDetections = faceapi.resizeResults(detections, displaySize);

  // Clear previous drawings
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Draw custom AR-style bounding boxes
  resizedDetections.forEach((detection, index) => {
    const box = detection.detection.box;
    const identified = identifiedPeople[index];

    // Choose color based on identification (Sky Blue for known, Coral Red for unknown)
    const color = identified?.person ? 'rgba(56, 189, 248, 0.92)' : 'rgba(248, 113, 113, 0.82)';
    const glowColor = identified?.person ? 'rgba(56, 189, 248, 0.25)' : 'rgba(248, 113, 113, 0.2)';

    // Outer glow
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 15;

    // Draw corner brackets instead of full box (AR-style)
    const cornerLen = Math.min(box.width, box.height) * 0.2;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';

    // Top-left corner
    ctx.beginPath();
    ctx.moveTo(box.x, box.y + cornerLen);
    ctx.lineTo(box.x, box.y);
    ctx.lineTo(box.x + cornerLen, box.y);
    ctx.stroke();

    // Top-right corner
    ctx.beginPath();
    ctx.moveTo(box.x + box.width - cornerLen, box.y);
    ctx.lineTo(box.x + box.width, box.y);
    ctx.lineTo(box.x + box.width, box.y + cornerLen);
    ctx.stroke();

    // Bottom-left corner
    ctx.beginPath();
    ctx.moveTo(box.x, box.y + box.height - cornerLen);
    ctx.lineTo(box.x, box.y + box.height);
    ctx.lineTo(box.x + cornerLen, box.y + box.height);
    ctx.stroke();

    // Bottom-right corner
    ctx.beginPath();
    ctx.moveTo(box.x + box.width - cornerLen, box.y + box.height);
    ctx.lineTo(box.x + box.width, box.y + box.height);
    ctx.lineTo(box.x + box.width, box.y + box.height - cornerLen);
    ctx.stroke();

    // Reset shadow
    ctx.shadowBlur = 0;

    // Draw thin connecting lines between corners (dotted)
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = identified?.person ? 'rgba(56, 189, 248, 0.28)' : 'rgba(248, 113, 113, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(box.x, box.y, box.width, box.height);
    ctx.setLineDash([]);
  });
}

/**
 * Get the face descriptor (embedding) as a plain array.
 * @param {Float32Array} descriptor - Face descriptor from face-api.js
 * @returns {number[]} Plain array of 128 numbers
 */
export function descriptorToArray(descriptor) {
  return Array.from(descriptor);
}

/**
 * Check if models are loaded.
 * @returns {boolean}
 */
export function areModelsLoaded() {
  return modelsLoaded;
}

/**
 * Extract and get the dominant emotion from face expressions.
 * Maps 7 emotions to emoji for AR display.
 * @param {Object} expressions - Face expressions object from face-api.js
 * @returns {Object} { emotion: string, probability: number, emoji: string }
 */
export function getEmotionData(expressions) {
  if (!expressions) return { emotion: 'neutral', probability: 0, emoji: '😐' };

  const emotionMap = {
    'neutral': '😐',
    'happy': '😊',
    'sad': '😢',
    'angry': '😠',
    'fearful': '😨',
    'disgusted': '🤢',
    'surprised': '😮'
  };

  // Find dominant emotion
  let maxEmotion = 'neutral';
  let maxProbability = 0;

  Object.entries(expressions).forEach(([emotion, probability]) => {
    if (probability > maxProbability) {
      maxProbability = probability;
      maxEmotion = emotion;
    }
  });

  return {
    emotion: maxEmotion,
    probability: (maxProbability * 100).toFixed(1),
    emoji: emotionMap[maxEmotion] || '😐'
  };
}
