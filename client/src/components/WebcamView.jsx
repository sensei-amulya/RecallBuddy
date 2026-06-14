/**
 * WebcamView Component
 * Main component that handles webcam access, face detection loop,
 * and coordinates with the backend for face identification.
 */
import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { loadModels, detectFaces, drawDetections, descriptorToArray, getEmotionData } from '../services/faceDetection';
import { identifyFace } from '../services/api';
import OverlayUI from './OverlayUI';
import NotificationPanel from './NotificationPanel';

function WebcamView({ onFaceDetected, currentTranscript }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const detectionLoopRef = useRef(null);
  const lastIdentifyTimeRef = useRef(0);
  const lastNotifyTimeRef = useRef({}); // per-person notification cooldown

  const [isStreaming, setIsStreaming] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [facesCount, setFacesCount] = useState(0);
  const [identifiedPeople, setIdentifiedPeople] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [emotionData, setEmotionData] = useState([]); // Store emotion for each detected face

  // Load face-api models on mount
  useEffect(() => {
    loadModels().then((loaded) => {
      setModelsReady(loaded);
    });
  }, []);

  // Start webcam stream
  const startWebcam = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setIsStreaming(true);
      }
    } catch (error) {
      console.error('Webcam access error:', error);
      addNotification('⚠️ Camera access denied', 'Please allow camera access to use face detection.', 'error');
    }
  }, []);

  // Stop webcam
  const stopWebcam = useCallback(() => {
    if (videoRef.current?.srcObject) {
      videoRef.current.srcObject.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsStreaming(false);
    setFacesCount(0);
    setIdentifiedPeople([]);

    if (detectionLoopRef.current) {
      cancelAnimationFrame(detectionLoopRef.current);
      detectionLoopRef.current = null;
    }
  }, []);

  // Add notification
  const addNotification = useCallback((title, body, type = 'info') => {
    const id = Date.now();
    setNotifications((prev) => [
      { id, title, body, type, time: new Date() },
      ...prev.slice(0, 9), // Keep max 10
    ]);

    // Auto-remove after 8 seconds
    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, 8000);
  }, []);

  // Face detection loop
  useEffect(() => {
    if (!isStreaming || !modelsReady) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    let animationId;

    const runDetection = async () => {
      if (video.readyState !== 4) {
        animationId = requestAnimationFrame(runDetection);
        return;
      }

      const displaySize = {
        width: video.videoWidth,
        height: video.videoHeight,
      };

      // Detect faces
      const detections = await detectFaces(video);
      setFacesCount(detections.length);

      // Prepare identification data
      const identified = [];

      // Only call backend every 2 seconds to avoid overloading
      const now = Date.now();
      const shouldIdentify = now - lastIdentifyTimeRef.current > 2000;

      if (detections.length > 0 && shouldIdentify && !isProcessing) {
        lastIdentifyTimeRef.current = now;
        setIsProcessing(true);

        try {
          // Process each detected face
          const identifyPromises = detections.map(async (detection) => {
            const embedding = descriptorToArray(detection.descriptor);
            try {
              const result = await identifyFace(embedding, currentTranscript || '');
              return result;
            } catch (err) {
              console.warn('Identify request failed:', err);
              return { identified: false, person: null, contextReminder: '' };
            }
          });

          const results = await Promise.all(identifyPromises);

          results.forEach((result, i) => {
            identified.push({
              detection: detections[i],
              person: result.person,
              contextReminder: result.contextReminder,
              isIdentified: result.identified,
            });

            // Add notification for newly identified people — 30s cooldown per person
            if (result.identified && result.person) {
              onFaceDetected?.(result);
              const personId = result.person.id || result.person.name;
              const lastNotified = lastNotifyTimeRef.current[personId] || 0;
              if (now - lastNotified > 30000) {
                lastNotifyTimeRef.current[personId] = now;
                // Truncate context to first sentence max 60 chars
                const shortContext = result.contextReminder
                  ? result.contextReminder.split('.')[0].slice(0, 60)
                  : '';
                addNotification(
                  `${result.person.name}`,
                  shortContext,
                  'success'
                );
              }
            }
          });

          setIdentifiedPeople(identified);
        } catch (error) {
          console.error('Identification error:', error);
        } finally {
          setIsProcessing(false);
        }
      }

      // Draw bounding boxes on canvas
      drawDetections(canvas, detections, displaySize, identifiedPeople);

      // Extract emotion data from all detected faces
      const emotions = detections.map(detection => getEmotionData(detection.expressions));
      setEmotionData(emotions);

      // Next frame — throttle to ~15fps for performance
      setTimeout(() => {
        animationId = requestAnimationFrame(runDetection);
      }, 66);
    };

    animationId = requestAnimationFrame(runDetection);
    detectionLoopRef.current = animationId;

    return () => {
      if (animationId) cancelAnimationFrame(animationId);
    };
  }, [isStreaming, modelsReady, currentTranscript, isProcessing, onFaceDetected, addNotification, identifiedPeople]);

  // Auto-start webcam when models are ready
  useEffect(() => {
    if (modelsReady) {
      startWebcam();
    }
    return () => stopWebcam();
  }, [modelsReady, startWebcam, stopWebcam]);

  return (
    <div className="webcam-container" id="webcam-container">
      {/* Status badges */}
      <div className="webcam-status-bar">
        <div className="status-badge">
          <span className={`status-badge__dot ${isStreaming ? '' : 'status-badge__dot--inactive'}`} />
          <span>{isStreaming ? 'Camera Active' : 'Camera Off'}</span>
        </div>
        <div className="status-badge">
          <span className={`status-badge__dot ${modelsReady ? '' : 'status-badge__dot--warning'}`} />
          <span>{modelsReady ? 'AI Ready' : 'Loading Models...'}</span>
        </div>
        {facesCount > 0 && (
          <div className="status-badge">
            <span className="status-badge__dot" />
            <span>{facesCount} face{facesCount !== 1 ? 's' : ''} detected</span>
          </div>
        )}
        {isProcessing && (
          <div className="status-badge">
            <span className="status-badge__dot status-badge__dot--warning" />
            <span>Identifying...</span>
          </div>
        )}
      </div>

      {/* Video element */}
      {isStreaming || modelsReady ? (
        <>
          <video
            ref={videoRef}
            className="webcam-video"
            muted
            playsInline
            id="webcam-video"
          />
          <canvas
            ref={canvasRef}
            className="webcam-canvas"
            id="webcam-canvas"
          />
        </>
      ) : (
        <div className="webcam-placeholder">
          <div className="webcam-placeholder__icon">📷</div>
          <p className="webcam-placeholder__text">Initializing Camera...</p>
          <p className="webcam-placeholder__subtext">
            Loading AI models and preparing face detection. This may take a moment.
          </p>
          <div className="loading-spinner" />
        </div>
      )}

      {/* AR Overlay Labels */}
      <OverlayUI
        identifiedPeople={identifiedPeople}
        videoRef={videoRef}
        emotionData={emotionData}
      />

      {/* Notification Panel */}
      <NotificationPanel notifications={notifications} />
    </div>
  );
}

// Memoize component to prevent unnecessary re-renders
export default React.memo(WebcamView);
