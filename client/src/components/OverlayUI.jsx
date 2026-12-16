import { useEffect, useRef, useState } from 'react';
import { Sparkles, Volume2, HelpCircle } from 'lucide-react';
import useSpeechSynthesis from '../hooks/useSpeechSynthesis';

export default function OverlayUI({ identifiedPeople, videoRef, emotionData = [] }) {
  const { speak } = useSpeechSynthesis();
  const smoothPositionsRef = useRef(new Map());
  const [labels, setLabels] = useState([]);

  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      const video = videoRef?.current;
      if (!identifiedPeople.length || !video) {
        setLabels([]);
        return;
      }

      const displayW = video.clientWidth;
      const displayH = video.clientHeight;

      if (!displayW || !displayH || !video.videoWidth || !video.videoHeight) {
        setLabels([]);
        return;
      }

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

      const nextLabels = identifiedPeople.map((item, index) => {
        const box = item.detection.detection.box;

        // Mirror X to match the CSS-mirrored video feed
        const mirroredX = video.videoWidth - box.x - box.width;
        const targetLeft = mirroredX * scaleX + offsetX;
        const targetTop = box.y * scaleY + offsetY;
        const w = box.width * scaleX;
        const h = box.height * scaleY;

        // Calculate tag placement: right side of box, clamped within container
        const idealLeft = Math.min(displayW - 220, targetLeft + w + 12);
        const idealTop = Math.max(16, targetTop + h / 2 - 28);

        // Apply LERP (Linear Interpolation) smoothing to prevent jittering
        const prev = smoothPositionsRef.current.get(index) || { left: idealLeft, top: idealTop };
        const lerpAlpha = 0.3;
        const smoothLeft = prev.left + (idealLeft - prev.left) * lerpAlpha;
        const smoothTop = prev.top + (idealTop - prev.top) * lerpAlpha;

        smoothPositionsRef.current.set(index, { left: smoothLeft, top: smoothTop });

        // Concise context: first sentence, max 55 chars
        const shortContext = item.contextReminder
          ? item.contextReminder.split('.')[0].slice(0, 55)
          : null;

        const emotion = emotionData[index] || { emoji: '😐', emotion: 'neutral' };

        return {
          key: item.person?.id || index,
          left: Math.round(smoothLeft),
          top: Math.round(smoothTop),
          person: item.person,
          shortContext,
          isIdentified: item.isIdentified,
          emotion: emotion.emoji,
          emotionLabel: emotion.emotion,
        };
      });

      setLabels(nextLabels);
    });

    return () => cancelAnimationFrame(frameId);
  }, [identifiedPeople, emotionData, videoRef]);

  if (!identifiedPeople.length || !labels.length) return null;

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
                  <Sparkles size={14} />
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
                    aria-label={`Hear ${label.person?.name}`}
                    style={{ pointerEvents: 'auto' }}
                  >
                    <Volume2 size={14} />
                  </button>
                </>
              ) : (
                <>
                  <HelpCircle size={14} />
                  <span>Unknown</span>
                </>
              )}
            </div>

            <div className="face-label__meta-row">
              {label.isIdentified && label.person?.relationship && (
                <div className="face-label__relationship">
                  {label.person.relationship}
                </div>
              )}
              <div className="face-label__emotion" title={label.emotionLabel}>
                {label.emotion}
              </div>
            </div>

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
