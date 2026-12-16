/**
 * SpeechControl Component
 * Provides speech-to-text controls for capturing conversations.
 * Displays a microphone button and current transcript.
 */
import useSpeechRecognition from '../hooks/useSpeechRecognition';
import { useEffect } from 'react';
import { HelpCircle, Ear, Mic, Square } from 'lucide-react';

export default function SpeechControl({ onTranscriptUpdate, onConversationEnd, onAssistantTrigger, isAssistantActive }) {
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

  // Handle Assistant Trigger
  const handleAssistantClick = () => {
    if (isAssistantActive) {
      onAssistantTrigger?.(false);
      stopListening();
    } else {
      onAssistantTrigger?.(true);
      startListening(); // Start listening for the user's question
    }
  };

  // When stopping regular conversation logging
  const handleStopConversation = () => {
    stopListening();
    if (transcript.trim()) {
      onConversationEnd?.(transcript.trim());
      clearTranscript();
    }
  };

  if (!isSupported) return null;

  return (
    <div className="speech-indicator" id="speech-controls">
      {/* Assistant Help Button */}
      <button
        className={`assistant-btn ${isAssistantActive ? 'assistant-btn--active' : ''}`}
        onClick={handleAssistantClick}
        title="Ask Assistant who is this"
        id="assistant-trigger-btn"
      >
        <span className="icon-inline">
          {isAssistantActive ? <Ear size={16} /> : <HelpCircle size={16} />}
          <span>{isAssistantActive ? 'Listening...' : 'Who is this?'}</span>
        </span>
      </button>

      {isListening && !isAssistantActive && (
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

      {!isAssistantActive && (
        <button
          className={`speech-btn ${isListening ? 'speech-btn--active' : ''}`}
          onClick={isListening ? handleStopConversation : startListening}
          title={isListening ? 'Stop recording' : 'Start recording conversation'}
          aria-label={isListening ? 'Stop recording' : 'Start recording conversation'}
          id="speech-toggle-btn"
        >
          {isListening ? <Square size={16} /> : <Mic size={18} />}
        </button>
      )}
    </div>
  );
}
