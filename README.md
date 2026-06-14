# 🧠 RecallBuddy — Memory Assistant for Dementia Care

A real-time AI system that helps dementia patients remember people using **face recognition** and **contextual memory**. The system simulates an AR assistant using a webcam feed and overlays contextual information about detected individuals.

---

## 🎯 Features

- **Real-time face detection** using face-api.js (TinyFaceDetector)
- **Face recognition** with 128-dimensional embeddings + cosine similarity matching
- **AR-style overlay UI** — floating labels with name, relationship, and context
- **LLM-powered memory** — OpenAI GPT generates contextual reminders
- **Speech-to-text** — Web Speech API captures conversation for logging
- **People management** — Register, edit, and delete known faces
- **Notification panel** — Real-time event feed
- **MongoDB storage** — Persistent embeddings, conversations, and summaries

---

## 🏗️ Architecture

```
┌─────────────────────────────────┐
│         React Frontend          │
│   (Vite + face-api.js)          │
│                                 │
│  ┌──────────┐ ┌──────────────┐  │
│  │ Webcam   │ │ AR Overlay   │  │
│  │ Stream   │ │ Labels       │  │
│  └────┬─────┘ └──────────────┘  │
│       │                         │
│  ┌────▼─────┐ ┌──────────────┐  │
│  │ Face     │ │ Speech-to-   │  │
│  │ Detection│ │ Text (Web    │  │
│  │ + Embed  │ │ Speech API)  │  │
│  └────┬─────┘ └──────┬───────┘  │
└───────┼───────────────┼─────────┘
        │  REST API     │
┌───────▼───────────────▼─────────┐
│       Node.js Backend           │
│   (Express + Socket.IO)         │
│                                 │
│  ┌──────────┐ ┌──────────────┐  │
│  │ Cosine   │ │ OpenAI GPT   │  │
│  │ Matching │ │ (gpt-4o-mini)│  │
│  └────┬─────┘ └──────────────┘  │
│       │                         │
│  ┌────▼─────────────────────┐   │
│  │ MongoDB (Mongoose)       │   │
│  │ - Embeddings             │   │
│  │ - Conversations          │   │
│  │ - Summaries              │   │
│  └──────────────────────────┘   │
└─────────────────────────────────┘
```

---

## 📁 Project Structure

```
RecallBuddy/
├── client/                          # React Frontend (Vite)
│   ├── public/
│   │   └── models/                  # face-api.js model weights
│   │       ├── tiny_face_detector_model-*
│   │       ├── face_landmark_68_model-*
│   │       ├── face_recognition_model-*
│   │       ├── face_expression_model-*
│   │       └── ssd_mobilenetv1_model-*
│   ├── src/
│   │   ├── components/
│   │   │   ├── WebcamView.jsx       # Webcam stream + face detection loop
│   │   │   ├── OverlayUI.jsx        # AR-style floating labels
│   │   │   ├── NotificationPanel.jsx # Event notification feed
│   │   │   ├── RegisterFace.jsx     # Register new person panel
│   │   │   ├── PeopleManager.jsx    # Manage known people panel
│   │   │   └── SpeechControl.jsx    # Mic toggle + transcript display
│   │   ├── hooks/
│   │   │   └── useSpeechRecognition.js  # Web Speech API hook
│   │   ├── services/
│   │   │   ├── api.js               # Backend API client
│   │   │   └── faceDetection.js     # face-api.js wrapper
│   │   ├── App.jsx                  # Main app shell
│   │   ├── index.css                # Global design system
│   │   └── main.jsx                 # Entry point
│   ├── index.html
│   ├── vite.config.js               # Vite config + API proxy
│   └── package.json
│
├── server/                          # Node.js Backend
│   ├── models/
│   │   └── Person.js                # Mongoose schema
│   ├── routes/
│   │   └── api.js                   # REST API endpoints
│   ├── services/
│   │   └── llmService.js            # OpenAI GPT integration
│   ├── utils/
│   │   └── similarity.js            # Cosine similarity
│   ├── index.js                     # Server entry point
│   ├── .env                         # Environment variables
│   ├── .env.example                 # Example env file
│   └── package.json
│
└── README.md                        # This file
```

---

## ⚙️ Setup & Installation

### Prerequisites

- **Node.js** ≥ 18
- **MongoDB** (local or Atlas cloud) — [Install MongoDB](https://www.mongodb.com/docs/manual/installation/)
- **OpenAI API Key** — [Get one here](https://platform.openai.com/api-keys)

### 1. Clone & Install

```bash
# Install server dependencies
cd server
npm install

# Install client dependencies
cd ../client
npm install
```

### 2. Configure Environment

Edit `server/.env`:

```env
MONGODB_URI=mongodb://localhost:27017/recallbuddy
OPENAI_API_KEY=sk-your-actual-openai-api-key
PORT=5000
```

> **Tip:** You can also use MongoDB Atlas (cloud). Replace the URI with your Atlas connection string.

### 3. Start MongoDB

```bash
# macOS (Homebrew)
brew services start mongodb-community

# Or run directly
mongod --dbpath /path/to/data/db
```

### 4. Run the Application

```bash
# Terminal 1 — Start backend
cd server
npm run dev

# Terminal 2 — Start frontend  
cd client
npm run dev
```

Open **http://localhost:5173/** in your browser.

---

## 🔌 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/identify-face` | Send embedding → get identity + context reminder |
| `POST` | `/api/register-face` | Register a new person with name + embedding |
| `POST` | `/api/store-conversation` | Store a conversation log for a person |
| `GET`  | `/api/get-context/:id` | Get full context for a known person |
| `GET`  | `/api/people` | List all registered people |
| `PUT`  | `/api/people/:id` | Update person name/relationship |
| `DELETE` | `/api/people/:id` | Delete a person |
| `GET`  | `/health` | Server health check |

---

## 🧪 Testing

1. **Start both servers** (see above)
2. **Allow camera access** when prompted
3. **Register a face**: Click `+ Register` → position face → click `📸 Capture Face` → enter name → click `✓ Register Person`
4. **Test recognition**: The system will identify the registered face in real-time and show AR overlays
5. **Test speech**: Click the 🎙 microphone button → speak → click ⏹ to stop → conversation is logged
6. **Manage people**: Click `👥 People` to view, edit, or delete registered individuals

---

## ⚡ Performance

- Face detection runs at ~15 FPS using TinyFaceDetector (320px input)
- Backend identification is throttled to every 2 seconds to avoid API overload
- Cosine similarity matching is O(n) against stored embeddings
- LLM calls only fire on identification, not every frame

---

## 📄 License

MIT
