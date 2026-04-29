const features = [
  {
    title: "Vehicle Detection & Tracking",
    icon: "fa-solid fa-car-side",
    description: "YOLOv8 + DeepSORT pipeline identifies and tracks vehicles across consecutive frames."
  },
  {
    title: "Traffic Signal Violation Detection",
    icon: "fa-solid fa-traffic-light",
    description:
      "Rule-based red-light crossing uses a configured stop line and signal state (not vision-based signal reading—good for demos and calibrated CCTV)."
  },
  {
    title: "REST API + SQLite Persistence",
    icon: "fa-solid fa-database",
    description: "Flask endpoints for inference and analytics; violations persist locally for credible demo history."
  },
  {
    title: "Speed Estimation (Calibrated)",
    icon: "fa-solid fa-gauge-high",
    description: "Pixel motion × meters-per-pixel estimates speed when frames arrive on a steady clock (tune config for your scene)."
  },
  {
    title: "Wrong Direction Detection",
    icon: "fa-solid fa-road-circle-exclamation",
    description: "Horizontal motion vs expected travel direction flags wrong-way movement (LTR/RTL configurable)."
  },
  {
    title: "Roadmap: Parking & Safety Gear",
    icon: "fa-solid fa-square-parking",
    description:
      "Helmet/seatbelt/parking rules are natural extensions: add classifiers or dwell-time logic on top of the same tracks API."
  },
  {
    title: "Number Plate Recognition (OCR)",
    icon: "fa-solid fa-id-card",
    description: "EasyOCR on a bumper crop reads plates when they are large and legible—best-effort, not a dedicated plate detector."
  },
  {
    title: "Evidence-Ready Event Payloads",
    icon: "fa-solid fa-folder-tree",
    description: "Each violation includes track id, confidence, optional plate text, timestamps, and raw JSON for auditing."
  },
  {
    title: "Roadmap: Alerting Integrations",
    icon: "fa-solid fa-bell",
    description: "Webhook/SMS/email dispatch can sit behind the same event stream; not wired in this reference build."
  }
];

const highlights = [
  {
    title: "End-to-End CV + API",
    icon: "fa-solid fa-diagram-project",
    description: "Browser lab → JPEG frame upload → YOLO/DeepSORT → rules → SQLite → dashboard cards (clear, interview-friendly story)."
  },
  {
    title: "Calibration-First Violations",
    icon: "fa-solid fa-crosshairs",
    description: "Stop line, direction, and meters-per-pixel live in JSON so you can explain real-world deployment steps credibly."
  },
  {
    title: "Operational Data Model",
    icon: "fa-solid fa-clock-rotate-left",
    description: "Violation history is queryable; stats summarize today's counts instead of hand-waving with static marketing numbers."
  },
  {
    title: "Edge / Cloud Ready (Architecture)",
    icon: "fa-solid fa-server",
    description: "Stateless inference service + persistent store is the same pattern used for edge containers or cloud autoscaling."
  }
];

const workflowSteps = [
  "Video Input (CCTV)",
  "Vehicle Detection",
  "Tracking",
  "Violation Detection",
  "Number Plate Recognition",
  "Data Storage",
  "Dashboard Visualization"
];

const stackItems = ["Python", "Flask", "OpenCV", "NumPy", "YOLOv8 (Ultralytics)", "DeepSORT", "EasyOCR", "SQLite"];
const API_BASE_URL = "http://127.0.0.1:8010";
let webcamStream = null;
let realtimeTimer = null;
let uploadedVideoUrl = null;
let lastRealtimeSignature = null;
const THEME_KEY = "smartvision-theme";

function renderFeatures() {
  const container = document.getElementById("feature-grid");
  container.innerHTML = features
    .map(
      (item) => `
      <article class="card">
        <i class="${item.icon}"></i>
        <h3>${item.title}</h3>
        <p>${item.description}</p>
      </article>
    `
    )
    .join("");
}

function renderHighlights() {
  const container = document.getElementById("highlight-grid");
  if (!container) return;
  container.innerHTML = highlights
    .map(
      (item) => `
      <article class="card">
        <i class="${item.icon}"></i>
        <h3>${item.title}</h3>
        <p>${item.description}</p>
      </article>
    `
    )
    .join("");
}

function renderWorkflow() {
  const container = document.getElementById("workflow-steps");
  container.innerHTML = workflowSteps.map((step, index) => `<div class="step">${index + 1}. ${step}</div>`).join("");
}

function renderStack() {
  const container = document.getElementById("stack-grid");
  container.innerHTML = stackItems.map((item) => `<div class="badge">${item}</div>`).join("");
}

function setupScrollReveal() {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("active");
        }
      });
    },
    { threshold: 0.14 }
  );

  document.querySelectorAll(".reveal").forEach((element) => observer.observe(element));
}

function setupMobileMenu() {
  const toggle = document.getElementById("menu-toggle");
  const nav = document.querySelector(".nav-links");
  if (!toggle || !nav) return;

  toggle.addEventListener("click", () => {
    nav.classList.toggle("is-open");
  });

  nav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => nav.classList.remove("is-open"));
  });
}

function setupThemeToggle() {
  const btn = document.getElementById("theme-toggle-btn");
  if (!btn) return;

  const savedTheme = localStorage.getItem(THEME_KEY);
  if (savedTheme === "light") {
    document.documentElement.setAttribute("data-theme", "light");
    btn.textContent = "Dark Mode";
  }

  btn.addEventListener("click", () => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    if (isLight) {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem(THEME_KEY, "dark");
      btn.textContent = "Light Mode";
    } else {
      document.documentElement.setAttribute("data-theme", "light");
      localStorage.setItem(THEME_KEY, "light");
      btn.textContent = "Dark Mode";
    }
  });
}

function animateCounterElement(counter, targetValue) {
  const target = Number(targetValue);
  if (!Number.isFinite(target)) return;
  const duration = 900;
  const start = performance.now();

  function update(now) {
    const progress = Math.min((now - start) / duration, 1);
    counter.textContent = Math.floor(progress * target);
    if (progress < 1) requestAnimationFrame(update);
  }

  requestAnimationFrame(update);
}

async function fetchJson(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, options);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }
  return response.json();
}

function renderViolations(violations) {
  const container = document.getElementById("violations-list");
  if (!container) return;
  if (!Array.isArray(violations) || violations.length === 0) {
    container.innerHTML = `<article class="card"><p>No violations available.</p></article>`;
    return;
  }

  container.innerHTML = violations
    .map(
      (item) => `
      <article class="card">
        <h3>${item.type.replaceAll("_", " ").toUpperCase()}</h3>
        <p>Plate: ${item.plate_number}</p>
        <p>Location: ${item.location}</p>
        <p>Confidence: ${Math.round(item.confidence * 100)}%</p>
      </article>
    `
    )
    .join("");
}

function updateStatsUI(stats) {
  const perf = stats.performance || {};
  const insights = stats.insights || {};
  const summary = stats.summary || {};

  const accuracyEl = document.getElementById("metric-detection-accuracy");
  const fpsEl = document.getElementById("metric-fps");
  const ocrEl = document.getElementById("metric-ocr-accuracy");
  const latencyEl = document.getElementById("metric-latency");

  const fmt = (value, suffix = "") => {
    if (value === null || value === undefined || value === "") return "Not measured";
    return `${value}${suffix}`;
  };

  if (accuracyEl) accuracyEl.textContent = fmt(perf.detection_accuracy);
  if (fpsEl) fpsEl.textContent = perf.processing_fps ? `${perf.processing_fps} FPS` : "Not measured";
  if (ocrEl) ocrEl.textContent = fmt(perf.ocr_accuracy);
  if (latencyEl) latencyEl.textContent = perf.average_latency_ms ? `${perf.average_latency_ms} ms` : "Not measured";

  const trendsEl = document.getElementById("insight-trends");
  const peakEl = document.getElementById("insight-peak-hours");
  const riskEl = document.getElementById("insight-risk-zone");

  if (trendsEl) {
    trendsEl.textContent = `Today's violations (UTC): ${summary.total_violations_today ?? 0} total — red-light ${summary.red_light ?? 0}, overspeed ${summary.overspeeding ?? 0}, wrong-way ${summary.wrong_direction ?? 0}.`;
  }
  if (peakEl) {
    peakEl.textContent =
      insights.note ||
      "Peak-hour charts are not generated in this repo yet; SQLite gives you the raw events to aggregate however you want.";
  }
  if (riskEl) {
    riskEl.textContent = `Configured scene label: ${insights.high_risk_zone || "Unavailable"}.`;
  }

  const heroTotal = document.querySelector('[data-hero-metric="violations-today"]');
  const heroRed = document.querySelector('[data-hero-metric="red-today"]');
  const heroWrong = document.querySelector('[data-hero-metric="wrong-today"]');
  if (heroTotal) animateCounterElement(heroTotal, summary.total_violations_today ?? 0);
  if (heroRed) animateCounterElement(heroRed, summary.red_light ?? 0);
  if (heroWrong) animateCounterElement(heroWrong, summary.wrong_direction ?? 0);
}

function setApiStatus(message, isError = false) {
  const statusEl = document.getElementById("api-status");
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.classList.remove("ok", "error");
  statusEl.classList.add(isError ? "error" : "ok");
}

function setRealtimeStatus(message, isError = false) {
  const statusEl = document.getElementById("realtime-status");
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.classList.remove("ok", "error");
  statusEl.classList.add(isError ? "error" : "ok");
}

function appendRealtimeLog(line) {
  const logEl = document.getElementById("realtime-log");
  if (!logEl) return;
  const time = new Date().toLocaleTimeString();
  const previous = logEl.textContent === "No live events yet." ? "" : `${logEl.textContent}\n`;
  logEl.textContent = `${previous}[${time}] ${line}`;
  logEl.scrollTop = logEl.scrollHeight;
}

function getWebcamErrorMessage(error) {
  if (!error || !error.name) return "Unknown webcam error.";
  if (error.name === "NotAllowedError") return "Camera permission denied. Allow camera access in browser site settings.";
  if (error.name === "NotFoundError") return "No camera device found on this laptop.";
  if (error.name === "NotReadableError") return "Camera is already in use by another app (Zoom/Meet/Camera).";
  if (error.name === "SecurityError") return "Camera access blocked due to browser security restrictions.";
  if (error.name === "OverconstrainedError") return "Requested camera constraints are not supported on this device.";
  return `${error.name}: ${error.message || "Unable to access webcam."}`;
}

function clearVideoElement(videoEl, resetWithLoad = false) {
  videoEl.pause();
  videoEl.srcObject = null;
  videoEl.removeAttribute("src");
  if (resetWithLoad) {
    videoEl.load();
  }
}

function stopWebcamStream() {
  if (webcamStream) {
    webcamStream.getTracks().forEach((track) => track.stop());
    webcamStream = null;
  }
}

function cleanupUploadedVideoUrl() {
  if (uploadedVideoUrl) {
    URL.revokeObjectURL(uploadedVideoUrl);
    uploadedVideoUrl = null;
  }
}

async function connectWebcam(videoEl) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("This browser does not support webcam access.");
  }
  if (!window.isSecureContext) {
    throw new Error("Open this page on localhost or HTTPS to use webcam.");
  }

  stopWebcamStream();
  cleanupUploadedVideoUrl();
  clearVideoElement(videoEl, false);

  const devices = await navigator.mediaDevices.enumerateDevices();
  const hasVideoInput = devices.some((device) => device.kind === "videoinput");
  if (!hasVideoInput) {
    throw new Error("No webcam detected. Connect a camera and try again.");
  }

  try {
    webcamStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      audio: false
    });
  } catch (error) {
    if (error.name === "OverconstrainedError" || error.name === "NotFoundError") {
      webcamStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    } else {
      throw error;
    }
  }

  videoEl.srcObject = webcamStream;
  videoEl.muted = true;
  videoEl.playsInline = true;
  const videoTrack = webcamStream.getVideoTracks()[0];
  if (!videoTrack || videoTrack.readyState !== "live") {
    throw new Error("Webcam stream started but no live video track is available.");
  }
  await videoEl.play();

  // Validate that metadata arrives; helps catch silent black-screen cases.
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Camera feed did not initialize in time.")), 4000);
    videoEl.onloadedmetadata = () => {
      clearTimeout(timer);
      resolve();
    };
  });
}

async function loadUploadedVideo(videoEl, file) {
  stopWebcamStream();
  cleanupUploadedVideoUrl();
  clearVideoElement(videoEl, true);

  uploadedVideoUrl = URL.createObjectURL(file);
  videoEl.src = uploadedVideoUrl;
  videoEl.srcObject = null;
  videoEl.muted = true;
  videoEl.playsInline = true;
  await videoEl.play();
}

async function runRealtimeDetectionTick(sourceType) {
  const videoEl = document.getElementById("traffic-video");
  if (!videoEl) throw new Error("Video element not found.");
  if (!videoEl.videoWidth || !videoEl.videoHeight) {
    throw new Error("Video is not ready yet. Start webcam/video and try again.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = videoEl.videoWidth;
  canvas.height = videoEl.videoHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  const imageDataUrl = canvas.toDataURL("image/jpeg", 0.65);

  const payload = {
    camera_id: sourceType === "webcam" ? "WEBCAM-LOCAL" : "VIDEO-UPLOAD",
    frame_id: `frame-${Date.now()}`,
    timestamp: new Date().toISOString(),
    image_data_url: imageDataUrl
  };

  const result = await fetchJson("/detect", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const violationsFound = result?.detections?.violations_found ?? 0;
  const events = Array.isArray(result?.events) ? result.events : [];
  const compactEvents =
    events.length === 0
      ? "none"
      : events
          .slice(0, 3)
          .map((e) => {
            const plate = e.plate_number ? `, plate ${e.plate_number}` : "";
            return `${e.type} (${Math.round((e.confidence ?? 0) * 100)}%)${plate}`;
          })
          .join(" | ");

  const signature = JSON.stringify({ v: violationsFound, e: events.map((e) => [e.type, e.track_id, e.confidence, e.plate_number]) });
  if (signature === lastRealtimeSignature) {
    appendRealtimeLog(`No change (still ${violationsFound} violation(s)).`);
    return;
  }
  lastRealtimeSignature = signature;
  appendRealtimeLog(`Vehicles: ${result.detections.vehicles}, Tracks: ${result.detections.tracks_active}, Violations: ${violationsFound} | ${compactEvents}`);
}

function buildSyntheticDemoFrameDataUrl() {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unsupported in this browser.");
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, 420, canvas.width, 300);
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(80, 520);
  ctx.lineTo(1200, 520);
  ctx.stroke();
  ctx.fillStyle = "#94a3b8";
  ctx.fillRect(420, 300, 220, 150);
  ctx.fillStyle = "#cbd5f5";
  ctx.font = "600 28px Inter, system-ui, sans-serif";
  ctx.fillText("Synthetic frame: open Real-Time Lab for real detections", 48, 80);
  return canvas.toDataURL("image/jpeg", 0.75);
}

function stopRealtimeDetection() {
  if (realtimeTimer) {
    clearInterval(realtimeTimer);
    realtimeTimer = null;
  }
  setRealtimeStatus("Real-time detection stopped.");
}

function setupRealtimeLab() {
  const videoEl = document.getElementById("traffic-video");
  const connectBtn = document.getElementById("connect-webcam-btn");
  const stopCamBtn = document.getElementById("stop-webcam-btn");
  const uploadInput = document.getElementById("traffic-video-upload");
  const startBtn = document.getElementById("start-realtime-btn");
  const stopBtn = document.getElementById("stop-realtime-btn");
  if (!videoEl || !connectBtn || !stopCamBtn || !uploadInput || !startBtn || !stopBtn) return;

  videoEl.addEventListener("error", () => {
    const code = videoEl.error?.code;
    setRealtimeStatus(`Video render error (code: ${code || "unknown"}). Try reconnecting camera.`, true);
  });

  connectBtn.addEventListener("click", async () => {
    try {
      await connectWebcam(videoEl);
      setRealtimeStatus("Webcam connected. Ready for real-time detection.");
      appendRealtimeLog("Webcam stream started successfully.");
    } catch (error) {
      setRealtimeStatus(`Webcam access failed: ${getWebcamErrorMessage(error) || error.message}`, true);
    }
  });

  stopCamBtn.addEventListener("click", () => {
    stopWebcamStream();
    cleanupUploadedVideoUrl();
    clearVideoElement(videoEl, true);
    setRealtimeStatus("Webcam disconnected.");
  });

  uploadInput.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await loadUploadedVideo(videoEl, file);
      setRealtimeStatus(`Loaded video: ${file.name}. Ready for detection.`);
      appendRealtimeLog(`Loaded video file: ${file.name}`);
    } catch (error) {
      setRealtimeStatus(`Video upload failed: ${error.message}`, true);
    }
  });

  startBtn.addEventListener("click", async () => {
    const sourceType = webcamStream ? "webcam" : "upload";
    stopRealtimeDetection();
    setRealtimeStatus("Real-time detection running...");
    appendRealtimeLog(`Started detection from ${sourceType}.`);
    lastRealtimeSignature = null;

    try {
      await runRealtimeDetectionTick(sourceType);
    } catch (error) {
      setRealtimeStatus(`Detection start failed: ${error.message}`, true);
      return;
    }

    realtimeTimer = setInterval(async () => {
      try {
        await runRealtimeDetectionTick(sourceType);
      } catch (error) {
        setRealtimeStatus(`Real-time detection error: ${error.message}`, true);
        stopRealtimeDetection();
      }
    }, 2500);
  });

  stopBtn.addEventListener("click", () => {
    stopRealtimeDetection();
    appendRealtimeLog("Stopped live detection.");
  });
}

function setupDetectAction() {
  const btn = document.getElementById("run-detect-btn");
  const output = document.getElementById("detect-output");
  if (!btn || !output) return;

  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "Running...";
    output.textContent = "Processing frame on backend...";
    try {
      const payload = {
        camera_id: "CAM-01",
        frame_id: `frame-${Date.now()}`,
        timestamp: new Date().toISOString(),
        image_data_url: buildSyntheticDemoFrameDataUrl()
      };
      const result = await fetchJson("/detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      output.textContent = JSON.stringify(result, null, 2);
      setApiStatus("Backend status: connected");
    } catch (error) {
      output.textContent = `Detection request failed: ${error.message}`;
      setApiStatus("Backend status: disconnected. Start backend on http://127.0.0.1:8010.", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Run /detect (synthetic frame)";
    }
  });
}

function setupBackToTop() {
  const button = document.getElementById("back-to-top");
  if (!button) return;

  window.addEventListener("scroll", () => {
    if (window.scrollY > 500) {
      button.classList.add("show");
    } else {
      button.classList.remove("show");
    }
  });

  button.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

async function bootstrapApiData() {
  try {
    const [stats, violations] = await Promise.all([fetchJson("/stats"), fetchJson("/violations")]);
    updateStatsUI(stats);
    renderViolations(violations);
    setApiStatus("Backend status: connected");
  } catch (error) {
    setApiStatus("Backend status: disconnected. Start backend on http://127.0.0.1:8010.", true);
    const output = document.getElementById("detect-output");
    if (output) {
      output.textContent = `Could not load backend data. ${error.message}`;
    }
  }
}

renderFeatures();
renderHighlights();
renderWorkflow();
renderStack();
setupScrollReveal();
setupMobileMenu();
setupThemeToggle();
setupDetectAction();
setupRealtimeLab();
setupBackToTop();
bootstrapApiData();
