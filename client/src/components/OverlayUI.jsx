/**
 * OverlayUI Component
 * Renders AR-style floating labels above detected faces.
 * Displays person name, relationship, and contextual memory reminder.
 */
import { useMemo } from 'react';

export default function OverlayUI({ identifiedPeople, videoRef }) {
  // Calculate label positions based on face detection boxes
  const labels = useMemo(() => {
    if (!identifiedPeople.length || !videoRef.current) return [];

    const video = videoRef.current;
    const videoRect = video.getBoundingClientRect();

    // Calculate scale factor between video resolution and display size
    const scaleX = videoRect.width / video.videoWidth;
    const scaleY = videoRect.height / video.videoHeight;

    // Calculate offset for object-fit: contain centering
    const videoAspect = video.videoWidth / video.videoHeight;
    const containerAspect = videoRect.width / videoRect.height;

    let offsetX = 0;
    let offsetY = 0;

    if (videoAspect > containerAspect) {
      // Video is wider — letterboxed top/bottom
      const displayedHeight = videoRect.width / videoAspect;
      offsetY = (videoRect.height - displayedHeight) / 2;
    } else {
      // Video is taller — pillarboxed left/right
      const displayedWidth = videoRect.height * videoAspect;
      offsetX = (videoRect.width - displayedWidth) / 2;
    }

    const effectiveScaleX = (videoRect.width - offsetX * 2) / video.videoWidth;
    const effectiveScaleY = (videoRect.height - offsetY * 2) / video.videoHeight;

    return identifiedPeople.map((item, index) => {
      const box = item.detection.detection.box;

      // Mirror the X position (since webcam is mirrored)
      const mirroredX = video.videoWidth - box.x - box.width;

      const left = mirroredX * effectiveScaleX + offsetX;
      const top = box.y * effectiveScaleY + offsetY;
      const width = box.width * effectiveScaleX;

      return {
        key: index,
        left: left + width / 2 - 100, // Center the label
        top: top - 10, // Position above the face
        person: item.person,
        contextReminder: item.contextReminder,
        isIdentified: item.isIdentified,
      };
    });
  }, [identifiedPeople, videoRef]);

  if (!labels.length) return null;

  return (
    <div className="face-overlay" id="face-overlay">
      {labels.map((label) => (
        <div
          key={label.key}
          className="face-label"
          style={{
            left: `${label.left}px`,
            top: `${label.top}px`,
            transform: 'translateY(-100%)',
          }}
        >
          <div className={`face-label__card ${!label.isIdentified ? 'face-label__card--unknown' : ''}`}>
            <div className="face-label__name">
              {label.isIdentified ? (
                <>
                  <span>✨</span>
                  <span>{label.person?.name || 'Unknown'}</span>
                </>
              ) : (
                <>
                  <span>❓</span>
                  <span>Unknown Person</span>
                </>
              )}
            </div>

            {label.isIdentified && label.person?.relationship && (
              <div className="face-label__relationship">
                {label.person.relationship}
              </div>
            )}

            {label.contextReminder && (
              <div className="face-label__context">
                {label.contextReminder}
              </div>
            )}

            {label.isIdentified && label.person && (
              <div className="face-label__meta">
                <span>Met {label.person.meetingCount || 1}x</span>
                {label.person.lastSeen && (
                  <span>Last: {new Date(label.person.lastSeen).toLocaleDateString()}</span>
                )}
              </div>
            )}
          </div>
          <div className="face-label__connector" />
        </div>
      ))}
    </div>
  );
}
