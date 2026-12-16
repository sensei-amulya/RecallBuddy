/**
 * WebcamView Component
 * Main component that handles webcam access, face detection loop,
 * and coordinates with the backend for face identification.
 */
import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Camera } from 'lucide-react';
import { loadModels, detectFaces, drawDetections, descriptorToArray, getEmotionData } from '../services/faceDetection';
import { identifyFace } from '../services/api';
import OverlayUI from './OverlayUI';
import NotificationPanel from './NotificationPanel';

function WebcamView({ isCameraEnabled = true, onFaceDetected, currentTranscript }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const lastIdentifyTimeRef = useRef(0);
  const lastNotifyTimeRef = useRef({});
  const isProcessingRef = useRef(false);
  const identifiedPeopleRef = useRef([]);
  const facesCountRef = useRef(0);
  const lastEmotionKeyRef = useRef('');
  const currentTranscriptRef = useRef(currentTranscript);
  const onFaceDetectedRef = useRef(onFaceDetected);

  const [isStreaming, setIsStreaming] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [facesCount, setFacesCount] = useState(0);
  const [identifiedPeople, setIdentifiedPeople] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [emotionData, setEmotionData] = useState([]);

  useEffect(() => {
    currentTranscriptRef.current = currentTranscript;
  }, [currentTranscript]);

  useEffect(() => {
    onFaceDetectedRef.current = onFaceDetected;
  }, [onFaceDetected]);

  // Add notification
  const addNotification = useCallback((title, body, type = 'info') => {
    const id = Date.now() + Math.random();
    setNotifications((prev) => [
      { id, title, body, type, time: new Date() },
      ...prev.slice(0, 9),
    ]);

    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, 8000);
  }, []);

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
      addNotification('Camera access denied', 'Please allow camera access to use face detection.', 'error');
    }
  }, [addNotification]);

  // Stop webcam
  const stopWebcam = useCallback(() => {
    if (videoRef.current?.srcObject) {
      videoRef.current.srcObject.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsStreaming(false);
    setFacesCount(0);
    identifiedPeopleRef.current = [];
    setIdentifiedPeople([]);
    setEmotionData([]);
  }, []);

  // Face detection loop (uses refs so the loop never restarts on state updates)
  useEffect(() => {
    if (!isStreaming || !modelsReady) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    let cancelled = false;
    let animationId = null;
    let timeoutId = null;

    const runDetection = async () => {
      if (cancelled) return;

      if (video.readyState !== 4) {
        animationId = requestAnimationFrame(runDetection);
        return;
      }

      const displaySize = {
        width: video.videoWidth,
        height: video.videoHeight,
      };

      const detections = await detectFaces(video);
      if (cancelled) return;

      if (detections.length !== facesCountRef.current) {
        facesCountRef.current = detections.length;
        setFacesCount(detections.length);
      }

      if (detections.length === 0 && identifiedPeopleRef.current.length > 0) {
        identifiedPeopleRef.current = [];
        setIdentifiedPeople([]);
      }

      const now = Date.now();
      const shouldIdentify = now - lastIdentifyTimeRef.current > 2000;

      if (detections.length > 0 && shouldIdentify && !isProcessingRef.current) {
        lastIdentifyTimeRef.current = now;
        isProcessingRef.current = true;
        setIsProcessing(true);

        try {
          const results = await Promise.all(
            detections.map(async (detection) => {
              const embedding = descriptorToArray(detection.descriptor);
              try {
                return await identifyFace(embedding, currentTranscriptRef.current || '');
              } catch (err) {
                console.warn('Identify request failed:', err);
                return { identified: false, person: null, contextReminder: '' };
              }
            })
          );

          if (cancelled) return;

          const identified = results.map((result, i) => {
            if (result.identified && result.person) {
              onFaceDetectedRef.current?.(result);
              const personId = result.person.id || result.person.name;
              const lastNotified = lastNotifyTimeRef.current[personId] || 0;
              if (now - lastNotified > 30000) {
                lastNotifyTimeRef.current[personId] = now;
                const shortContext = result.contextReminder
                  ? result.contextReminder.split('.')[0].slice(0, 60)
                  : '';
                addNotification(result.person.name, shortContext, 'success');
              }
            }

            return {
              detection: detections[i],
              person: result.person,
              contextReminder: result.contextReminder,
              isIdentified: result.identified,
            };
          });

          identifiedPeopleRef.current = identified;
          setIdentifiedPeople(identified);
        } catch (error) {
          console.error('Identification error:', error);
        } finally {
          isProcessingRef.current = false;
          if (!cancelled) {
            setIsProcessing(false);
          }
        }
      }

      // Draw bounding boxes on canvas using latest identified state
      drawDetections(canvas, detections, displaySize, identifiedPeopleRef.current);

      // Extract emotion data and only trigger React re-render when emotions change
      const nextEmotions = detections.map((detection) => getEmotionData(detection.expressions));
      const emotionKey = nextEmotions.map((e) => e.emotion).join('|');
      if (emotionKey !== lastEmotionKeyRef.current) {
        lastEmotionKeyRef.current = emotionKey;
        setEmotionData(nextEmotions);
      }

      // Throttle to ~15fps for performance
      timeoutId = setTimeout(() => {
        if (!cancelled) {
          animationId = requestAnimationFrame(runDetection);
        }
      }, 66);
    };

    animationId = requestAnimationFrame(runDetection);

    return () => {
      cancelled = true;
      if (animationId) cancelAnimationFrame(animationId);
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [isStreaming, modelsReady, addNotification]);

  // Start or stop webcam dynamically based on isCameraEnabled
  useEffect(() => {
    if (modelsReady && isCameraEnabled) {
      startWebcam();
    } else {
      stopWebcam();
    }
    return () => stopWebcam();
  }, [modelsReady, isCameraEnabled, startWebcam, stopWebcam]);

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
          <div className="webcam-placeholder__icon" aria-hidden="true">
            <Camera size={26} />
          </div>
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

export default React.memo(WebcamView);
