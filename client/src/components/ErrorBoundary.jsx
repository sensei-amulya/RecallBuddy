import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error, errorInfo) {
    console.error('RecallBuddy UI Error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#141517',
            color: '#e8eaed',
            padding: '24px',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              maxWidth: '440px',
              background: '#202124',
              border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: '16px',
              padding: '32px 24px',
            }}
          >
            <div style={{ fontSize: '2.5rem', marginBottom: '12px' }}>🧠</div>
            <h1 style={{ fontSize: '1.25rem', marginBottom: '8px' }}>Something went wrong</h1>
            <p style={{ fontSize: '0.9rem', color: '#9aa0a6', marginBottom: '20px' }}>
              {this.state.errorMessage}
            </p>
            <button
              onClick={() => window.location.reload()}
              style={{
                background: '#1a73e8',
                color: '#fff',
                border: 'none',
                borderRadius: '10px',
                padding: '10px 20px',
                fontSize: '0.9rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reload RecallBuddy
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
