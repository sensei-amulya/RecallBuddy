/**
 * RegisterFace Component
 * Allows the user to capture a face from the live webcam feed
 * and register it with a name and relationship label.
 */
import { useState, useRef, useEffect } from 'react';
import * as faceapi from 'face-api.js';
import { registerFace } from '../services/api';
import { descriptorToArray, areModelsLoaded } from '../services/faceDetection';

export default function RegisterFace({ onClose, onRegistered }) {
  const videoRef = useRef(null);
  const canvasPreviewRef = useRef(null);

  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('Friend');
  const [capturedDescriptor, setCapturedDescriptor] = useState(null);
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
      } catch (err) {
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
          ✕
        </button>
      </div>

      <div className="side-panel__content">
        {/* Camera preview */}
        <div style={{ marginBottom: '20px' }}>
          <label className="form-label" style={{ marginBottom: '8px', display: 'block' }}>
            Camera Preview
          </label>
          <div style={{
            position: 'relative',
            borderRadius: 'var(--radius-md)',
            overflow: 'hidden',
            border: '1px solid var(--border-subtle)',
            background: '#000',
          }}>
            <video
              ref={videoRef}
              style={{
                width: '100%',
                display: capturedImage ? 'none' : 'block',
                transform: 'scaleX(-1)',
              }}
              muted
              playsInline
            />
            {capturedImage && (
              <img
                src={capturedImage}
                alt="Captured face"
                style={{ width: '100%', display: 'block' }}
              />
            )}
            <canvas ref={canvasPreviewRef} style={{ display: 'none' }} />
          </div>

          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <button
              className="btn-secondary"
              onClick={captureFrame}
              disabled={isCapturing}
              style={{ flex: 1 }}
            >
              {isCapturing ? '📸 Detecting...' : capturedDescriptor ? '🔄 Recapture' : '📸 Capture Face'}
            </button>
            {capturedDescriptor && (
              <button
                className="btn-secondary"
                onClick={() => {
                  setCapturedDescriptor(null);
                  setCapturedImage(null);
                }}
                style={{ flex: 0 }}
              >
                ✕
              </button>
            )}
          </div>

          {capturedDescriptor && (
            <p className="form-hint" style={{ marginTop: '6px', color: 'var(--accent-secondary)' }}>
              ✅ Face captured — 128-dim embedding ready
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
            <p style={{ fontSize: '0.82rem', color: 'var(--accent-warning)' }}>
              {error}
            </p>
          )}

          {success && (
            <p style={{ fontSize: '0.82rem', color: 'var(--accent-secondary)' }}>
              {success}
            </p>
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
              '✓ Register Person'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
