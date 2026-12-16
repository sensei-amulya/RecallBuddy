/**
 * useSpeechSynthesis Hook
 * Uses the Web Speech API's SpeechSynthesis to read text aloud.
 * Provides a simple interface for the AI Voice Assistant.
 */
import { useState, useCallback, useRef, useEffect } from 'react';

export default function useSpeechSynthesis() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const synthRef = useRef(window.speechSynthesis);
  const utteranceRef = useRef(null);

  // Stop any current speech on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stop = useCallback(() => {
    if (synthRef.current) {
      synthRef.current.cancel();
      setIsSpeaking(false);
    }
  }, []);

  const speak = useCallback((text, options = {}) => {
    if (!synthRef.current || !text) return;

    // Stop current speech before starting new one
    synthRef.current.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    
    // Configure utterance
    utterance.volume = options.volume || 1;
    utterance.rate = options.rate || 0.9; // Slightly slower for readability
    utterance.pitch = options.pitch || 1.1; // Slightly higher/friendlier pitch

    // Try to find a warm, natural voice
    const voices = synthRef.current.getVoices();
    // Filter for common high-quality voices (OS dependent)
    const preferredVoices = [
      'Samantha', // macOS
      'Google US English', // Chrome
      'Microsoft Aria Online', // Edge
      'Microsoft Zira Desktop' // Windows
    ];

    const voice = voices.find(v => preferredVoices.some(p => v.name.includes(p))) || voices[0];
    if (voice) {
      utterance.voice = voice;
    }

    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = (e) => {
      console.error('Speech synthesis error:', e);
      setIsSpeaking(false);
    };

    utteranceRef.current = utterance;
    synthRef.current.speak(utterance);
  }, []);

  return {
    isSpeaking,
    speak,
    stop
  };
}
