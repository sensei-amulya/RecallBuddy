class MetricsService {
  constructor() {
    this.startedAt = Date.now();
    this.httpRequestsTotal = 0;
    this.httpErrorsTotal = 0;
    this.statusBuckets = {};
    this.latenciesMs = [];
    this.maxLatencySamples = 500;

    this.faceIdentifyHits = 0;
    this.faceIdentifyMisses = 0;
    this.llmCallsTotal = 0;
    this.llmFallbacksTotal = 0;
    this.sttCallsTotal = 0;
    this.sttFallbacksTotal = 0;

    this.activeSocketConnections = 0;
    this.activeRooms = 0;
  }

  recordHttpRequest(statusCode, durationMs) {
    this.httpRequestsTotal += 1;
    if (statusCode >= 400) {
      this.httpErrorsTotal += 1;
    }
    const bucket = `${Math.floor(statusCode / 100)}xx`;
    this.statusBuckets[bucket] = (this.statusBuckets[bucket] || 0) + 1;

    if (typeof durationMs === 'number' && Number.isFinite(durationMs)) {
      this.latenciesMs.push(durationMs);
      if (this.latenciesMs.length > this.maxLatencySamples) {
        this.latenciesMs.shift();
      }
    }
  }

  recordFaceIdentify(identified) {
    if (identified) {
      this.faceIdentifyHits += 1;
    } else {
      this.faceIdentifyMisses += 1;
    }
  }

  recordLlmCall(usedFallback = false) {
    this.llmCallsTotal += 1;
    if (usedFallback) {
      this.llmFallbacksTotal += 1;
    }
  }

  recordSttCall(usedFallback = false) {
    this.sttCallsTotal += 1;
    if (usedFallback) {
      this.sttFallbacksTotal += 1;
    }
  }

  setSocketStats({ connections, rooms }) {
    if (typeof connections === 'number') this.activeSocketConnections = connections;
    if (typeof rooms === 'number') this.activeRooms = rooms;
  }

  getSnapshot(extra = {}) {
    const sorted = [...this.latenciesMs].sort((a, b) => a - b);
    const avgLatencyMs =
      sorted.length > 0
        ? Number((sorted.reduce((sum, v) => sum + v, 0) / sorted.length).toFixed(2))
        : 0;
    const p95Index = sorted.length > 0 ? Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95)) : 0;
    const p95LatencyMs = sorted.length > 0 ? Number(sorted[p95Index].toFixed(2)) : 0;

    return {
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      http: {
        requestsTotal: this.httpRequestsTotal,
        errorsTotal: this.httpErrorsTotal,
        statusBuckets: this.statusBuckets,
        avgLatencyMs,
        p95LatencyMs,
      },
      realtime: {
        activeSocketConnections: this.activeSocketConnections,
        activeRooms: this.activeRooms,
      },
      ai: {
        faceIdentifyHits: this.faceIdentifyHits,
        faceIdentifyMisses: this.faceIdentifyMisses,
        llmCallsTotal: this.llmCallsTotal,
        llmFallbacksTotal: this.llmFallbacksTotal,
        sttCallsTotal: this.sttCallsTotal,
        sttFallbacksTotal: this.sttFallbacksTotal,
      },
      ...extra,
    };
  }

  toPrometheusText(extra = {}) {
    const snap = this.getSnapshot(extra);
    const lines = [
      `# HELP recallbuddy_uptime_seconds Server uptime in seconds`,
      `# TYPE recallbuddy_uptime_seconds gauge`,
      `recallbuddy_uptime_seconds ${snap.uptimeSec}`,
      `# HELP recallbuddy_http_requests_total Total HTTP requests`,
      `# TYPE recallbuddy_http_requests_total counter`,
      `recallbuddy_http_requests_total ${snap.http.requestsTotal}`,
      `# HELP recallbuddy_http_errors_total Total HTTP 4xx/5xx responses`,
      `# TYPE recallbuddy_http_errors_total counter`,
      `recallbuddy_http_errors_total ${snap.http.errorsTotal}`,
      `# HELP recallbuddy_http_latency_p95_ms P95 HTTP latency in ms`,
      `# TYPE recallbuddy_http_latency_p95_ms gauge`,
      `recallbuddy_http_latency_p95_ms ${snap.http.p95LatencyMs}`,
      `# HELP recallbuddy_active_sockets Active Socket.IO connections`,
      `# TYPE recallbuddy_active_sockets gauge`,
      `recallbuddy_active_sockets ${snap.realtime.activeSocketConnections}`,
      `# HELP recallbuddy_active_rooms Active WebRTC call rooms`,
      `# TYPE recallbuddy_active_rooms gauge`,
      `recallbuddy_active_rooms ${snap.realtime.activeRooms}`,
      `# HELP recallbuddy_face_identify_hits_total Face recognition hits`,
      `# TYPE recallbuddy_face_identify_hits_total counter`,
      `recallbuddy_face_identify_hits_total ${snap.ai.faceIdentifyHits}`,
      `# HELP recallbuddy_llm_calls_total LLM calls total`,
      `# TYPE recallbuddy_llm_calls_total counter`,
      `recallbuddy_llm_calls_total ${snap.ai.llmCallsTotal}`,
      `# HELP recallbuddy_stt_calls_total STT transcription calls total`,
      `# TYPE recallbuddy_stt_calls_total counter`,
      `recallbuddy_stt_calls_total ${snap.ai.sttCallsTotal}`,
    ];
    return lines.join('\n') + '\n';
  }
}

module.exports = new MetricsService();
module.exports.MetricsService = MetricsService;
