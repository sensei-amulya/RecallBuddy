/**
 * OverlayUI Component
 * Renders AR-style floating labels above detected faces.
 * Shows concise name + relationship only — no mirrored text.
 */
import { useMemo } from 'react';
import useSpeechSynthesis from '../hooks/useSpeechSynthesis';

export default function OverlayUI({ identifiedPeople, videoRef, emotionData = [] }) {
  const { speak, isSpeaking } = useSpeechSynthesis();

  const labels = useMemo(() => {
    if (!identifiedPeople.length || !videoRef.current) return [];

    const video = videoRef.current;

    // Use rendered element size (relative to container, not viewport)
    const displayW = video.clientWidth;
    const displayH = video.clientHeight;

    if (!displayW || !displayH || !video.videoWidth || !video.videoHeight) return [];

    const videoAspect = video.videoWidth / video.videoHeight;
    const containerAspect = displayW / displayH;

    let offsetX = 0;
    let offsetY = 0;

    // Account for object-fit: contain letterbox/pillarbox padding
    if (videoAspect > containerAspect) {
      const displayedHeight = displayW / videoAspect;
      offsetY = (displayH - displayedHeight) / 2;
    } else {
      const displayedWidth = displayH * videoAspect;
      offsetX = (displayW - displayedWidth) / 2;
    }

    const scaleX = (displayW - offsetX * 2) / video.videoWidth;
    const scaleY = (displayH - offsetY * 2) / video.videoHeight;

    return identifiedPeople.map((item, index) => {
      const box = item.detection.detection.box;

      // Mirror X to match the CSS-mirrored video feed
      const mirroredX = video.videoWidth - box.x - box.width;
      const left  = mirroredX * scaleX + offsetX;
      const top   = box.y * scaleY + offsetY;
      const w     = box.width  * scaleX;
      const h     = box.height * scaleY;

      // Concise context: first sentence, max 55 chars
      const shortContext = item.contextReminder
        ? item.contextReminder.split('.')[0].slice(0, 55)
        : null;

      // Get emotion for this face
      const emotion = emotionData[index] || { emoji: '😐', emotion: 'neutral' };

      return {
        key: index,
        left: left + w + 10,          // right of the bounding box
        top:  top  + h / 2 - 28,      // vertically centred on the face
        person: item.person,
        shortContext,
        isIdentified: item.isIdentified,
        emotion: emotion.emoji,
        emotionLabel: emotion.emotion,
      };
    });
  }, [identifiedPeople, videoRef, emotionData]);

  if (!labels.length) return null;

  return (
    // No scaleX(-1) here — positions are already mirror-corrected above
    <div className="face-overlay" id="face-overlay">
      {labels.map((label) => (
        <div
          key={label.key}
          className="face-label"
          style={{
            left: `${label.left}px`,
            top: `${label.top}px`,
          }}
        >
          <div className={`face-label__card ${!label.isIdentified ? 'face-label__card--unknown' : ''}`}>
            <div className="face-label__name">
              {label.isIdentified ? (
                <>
                  <span>✨</span>
                  <span>{label.person?.name || 'Unknown'}</span>
                  <button
                    className="face-label__speak-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      const text = label.person.relationship
                        ? `${label.person.name}, ${label.person.relationship}`
                        : label.person.name;
                      speak(text);
                    }}
                    title="Hear name"
                    style={{ pointerEvents: 'auto' }}
                  >
                    🔊
                  </button>
                </>
              ) : (
                <>
                  <span>❓</span>
                  <span>Unknown</span>
                </>
              )}
            </div>

            {/* Emotion Display */}
            <div className="face-label__emotion" title={label.emotionLabel}>
              {label.emotion}
            </div>

            {label.isIdentified && label.person?.relationship && (
              <div className="face-label__relationship">
                {label.person.relationship}
              </div>
            )}

            {label.shortContext && (
              <div className="face-label__context">
                {label.shortContext}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
