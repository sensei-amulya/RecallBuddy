/**
 * SpeechControl Component
 * Provides speech-to-text controls for capturing conversations.
 * Displays a microphone button and current transcript.
 */
import useSpeechRecognition from '../hooks/useSpeechRecognition';
import { useEffect } from 'react';

export default function SpeechControl({ onTranscriptUpdate, onConversationEnd }) {
  const {
    isListening,
    isSupported,
    transcript,
    interimTranscript,
    startListening,
    stopListening,
    clearTranscript,
  } = useSpeechRecognition();

  // Notify parent of transcript changes
  useEffect(() => {
    onTranscriptUpdate?.(transcript + interimTranscript);
  }, [transcript, interimTranscript, onTranscriptUpdate]);

  // When stopping, send the final transcript
  const handleStop = () => {
    stopListening();
    if (transcript.trim()) {
      onConversationEnd?.(transcript.trim());
      clearTranscript();
    }
  };

  if (!isSupported) return null;

  return (
    <div className="speech-indicator" id="speech-controls">
      {isListening && (
        <>
          <div className="speech-indicator__waves">
            <div className="speech-indicator__bar" />
            <div className="speech-indicator__bar" />
            <div className="speech-indicator__bar" />
            <div className="speech-indicator__bar" />
          </div>
          <span className="speech-indicator__text">
            {interimTranscript || transcript.slice(-50) || 'Listening...'}
          </span>
        </>
      )}

      <button
        className={`speech-btn ${isListening ? 'speech-btn--active' : ''}`}
        onClick={isListening ? handleStop : startListening}
        title={isListening ? 'Stop recording' : 'Start recording conversation'}
        id="speech-toggle-btn"
      >
        {isListening ? '⏹' : '🎙'}
      </button>
    </div>
  );
}
