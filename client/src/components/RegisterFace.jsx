/**
 * RegisterFace Component
 * Allows the user to capture a face from the live webcam feed
 * and register it with a name and relationship label.
 */
import { useState, useRef, useEffect } from 'react';
import { Camera, Upload, RefreshCw, X, Check } from 'lucide-react';
import * as faceapi from 'face-api.js';
import { registerFace } from '../services/api';
import { descriptorToArray, areModelsLoaded } from '../services/faceDetection';

export default function RegisterFace({ onClose, onRegistered }) {
  const videoRef = useRef(null);
  const canvasPreviewRef = useRef(null);
  const fileInputRef = useRef(null);

  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('Friend');
  const [capturedDescriptor, setCapturedDescriptor] = useState(null);
  const [captureScore, setCaptureScore] = useState(null);
  const [capturedImage, setCapturedImage] = useState(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Start a capture camera
  useEffect(() => {
    let stream = null;

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 320, height: 240, facingMode: 'user' },
          audio: false,
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch {
        setError('Cannot access camera for registration.');
      }
    };

    startCamera();

    return () => {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Capture face from video
  const captureFrame = async () => {
    if (!videoRef.current || !areModelsLoaded()) return;

    setIsCapturing(true);
    setError('');

    try {
      const detection = await faceapi
        .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions({
          inputSize: 320,
          scoreThreshold: 0.5,
        }))
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (!detection) {
        setError('No face detected. Please position your face in the camera and try again.');
        setIsCapturing(false);
        return;
      }

      setCapturedDescriptor(detection.descriptor);
      setCaptureScore(Math.round(detection.detection.score * 100));

      // Draw captured face preview
      const canvas = canvasPreviewRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        ctx.drawImage(videoRef.current, 0, 0);
        setCapturedImage(canvas.toDataURL('image/jpeg', 0.8));
      }
    } catch (err) {
      setError('Face detection failed. Please try again.');
      console.error(err);
    } finally {
      setIsCapturing(false);
    }
  };

  // Capture face from an uploaded image file
  const handleFileUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file || !areModelsLoaded()) return;

    setIsCapturing(true);
    setError('');

    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = dataUrl;
      });

      const detection = await faceapi
        .detectSingleFace(img, new faceapi.TinyFaceDetectorOptions({
          inputSize: 320,
          scoreThreshold: 0.4,
        }))
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (!detection) {
        setError('No face detected in the uploaded photo. Please choose a clearer front-facing photo.');
        return;
      }

      setCapturedDescriptor(detection.descriptor);
      setCaptureScore(Math.round(detection.detection.score * 100));
      setCapturedImage(dataUrl);
    } catch (err) {
      setError('Failed to process uploaded photo.');
      console.error(err);
    } finally {
      setIsCapturing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Register the captured face
  const handleRegister = async () => {
    if (!name.trim()) {
      setError('Please enter a name.');
      return;
    }
    if (!capturedDescriptor) {
      setError('Please capture a face first.');
      return;
    }

    setIsRegistering(true);
    setError('');

    try {
      const embedding = descriptorToArray(capturedDescriptor);
      const result = await registerFace(name.trim(), embedding, relationship);

      setSuccess(`✅ ${name} registered successfully!`);
      onRegistered?.(result);

      // Reset form after brief delay
      setTimeout(() => {
        setName('');
        setCapturedDescriptor(null);
        setCapturedImage(null);
        setSuccess('');
      }, 2000);
    } catch (err) {
      setError('Registration failed. Is the backend server running?');
      console.error(err);
    } finally {
      setIsRegistering(false);
    }
  };

  const relationships = ['Family', 'Friend', 'Doctor', 'Caregiver', 'Neighbor', 'Colleague', 'Other'];

  return (
    <div className="side-panel" id="register-panel">
      <div className="side-panel__header">
        <h2 className="side-panel__title">Register New Person</h2>
        <button className="side-panel__close" onClick={onClose} aria-label="Close panel">
          <X size={16} />
        </button>
      </div>

      <div className="side-panel__content">
        {/* Camera preview */}
        <div style={{ marginBottom: '18px' }}>
          <label className="form-label" style={{ marginBottom: '8px', display: 'block' }}>
            Camera Preview
          </label>
          <div className="register-preview-box">
            <video
              ref={videoRef}
              className="register-preview-video"
              style={{ display: capturedImage ? 'none' : 'block' }}
              muted
              playsInline
            />
            {capturedImage && (
              <img
                src={capturedImage}
                alt="Captured face"
                className="register-preview-img"
              />
            )}
            <canvas ref={canvasPreviewRef} style={{ display: 'none' }} />
          </div>

          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <button
              className="btn-secondary icon-inline"
              onClick={captureFrame}
              disabled={isCapturing}
              style={{ flex: 1, justifyContent: 'center' }}
            >
              {capturedDescriptor ? <RefreshCw size={15} /> : <Camera size={15} />}
              <span>{isCapturing ? 'Detecting...' : capturedDescriptor ? 'Recapture' : 'Capture Face'}</span>
            </button>
            <button
              className="btn-secondary icon-inline"
              onClick={() => fileInputRef.current?.click()}
              disabled={isCapturing}
              title="Upload a photo instead of using camera"
            >
              <Upload size={15} />
              <span>Upload</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              style={{ display: 'none' }}
            />
            {capturedDescriptor && (
              <button
                className="btn-secondary"
                onClick={() => {
                  setCapturedDescriptor(null);
                  setCaptureScore(null);
                  setCapturedImage(null);
                }}
                style={{ flex: 0 }}
                aria-label="Clear capture"
              >
                <X size={15} />
              </button>
            )}
          </div>

          {capturedDescriptor && (
            <p className="form-hint" style={{ marginTop: '6px', color: 'var(--accent-secondary)' }}>
              ✅ Face captured — 128-dim embedding ready{captureScore ? ` (${captureScore}% confidence)` : ''}
            </p>
          )}
        </div>

        {/* Registration form */}
        <div className="register-form">
          <div className="form-group">
            <label className="form-label" htmlFor="register-name">
              Person's Name
            </label>
            <input
              id="register-name"
              className="form-input"
              type="text"
              placeholder="e.g. Sarah Johnson"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="register-relationship">
              Relationship
            </label>
            <select
              id="register-relationship"
              className="form-select"
              value={relationship}
              onChange={(e) => setRelationship(e.target.value)}
            >
              {relationships.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          {error && (
            <div className="alert-inline alert-inline--error" role="alert">
              {error}
            </div>
          )}

          {success && (
            <div className="alert-inline alert-inline--success" role="status">
              {success}
            </div>
          )}

          <button
            className="btn-primary"
            onClick={handleRegister}
            disabled={!capturedDescriptor || !name.trim() || isRegistering}
          >
            {isRegistering ? (
              <>
                <span className="loading-spinner" style={{ width: 16, height: 16 }} />
                Registering...
              </>
            ) : (
              <span className="icon-inline">
                <Check size={16} />
                <span>Register Person</span>
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
