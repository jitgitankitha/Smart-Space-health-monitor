/*
  server.js

  Minimal REST API backend that:
    1. Accepts POST requests from the ESP32 with the latest
       heart rate / SpO2 reading.
    2. Keeps the most recent reading (and a short history) in memory.
    3. Lets your app GET the latest reading, or poll/subscribe for
       live updates over Server-Sent Events (SSE) for a near-real-time feed.

  Run locally:
    npm install
    node server.js

  Deploy (free options): Render.com, Railway.app, Fly.io, or any Node host.
  Once deployed, your public URL (e.g. https://your-app.onrender.com)
  is what you put into restApiUrl in the ESP32 sketch, pointed at
  the /api/vitals POST route below.
*/

const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());              // allow your app (mobile/web) to call this from anywhere
app.use(express.json());      // parse JSON bodies
app.use(express.static(path.join(__dirname, 'public'))); // serves web-app/index.html at "/"

const PORT = process.env.PORT || 3000;

// ---- In-memory state ----
// (For a real deployment, swap this for a database if you need
// long-term history beyond the last N readings / a server restart.)
let latestReading = { heartRate: null, spo2: null, timestamp: null };
const history = [];
const MAX_HISTORY = 200;

// Clients currently listening for live (SSE) updates
const sseClients = [];

// ---------------------------------------------------------------
// POST /api/vitals  <-- called by the ESP32
// Body: { "heartRate": 75, "spo2": 98 }
app.post('/api/vitals', (req, res) => {
  const { heartRate, spo2 } = req.body;

  if (typeof heartRate !== 'number' || typeof spo2 !== 'number') {
    return res.status(400).json({ error: 'heartRate and spo2 must be numbers' });
  }

  latestReading = {
    heartRate,
    spo2,
    timestamp: new Date().toISOString(),
  };

  history.push(latestReading);
  if (history.length > MAX_HISTORY) {
    history.shift();
  }

  console.log(`Received reading: HR=${heartRate} BPM, SpO2=${spo2}%`);

  // Push to any app currently connected via SSE for real-time updates
  broadcastToSSEClients(latestReading);

  res.status(201).json({ status: 'ok', received: latestReading });
});

// ---------------------------------------------------------------
// GET /api/vitals/latest  <-- your app calls this to get the newest reading
app.get('/api/vitals/latest', (req, res) => {
  res.json(latestReading);
});

// ---------------------------------------------------------------
// GET /api/vitals/history  <-- your app calls this for a recent history/chart
app.get('/api/vitals/history', (req, res) => {
  res.json(history);
});

// ---------------------------------------------------------------
// GET /api/vitals/stream  <-- your app subscribes here for real-time
// push updates (Server-Sent Events) instead of repeatedly polling.
app.get('/api/vitals/stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('\n');

  sseClients.push(res);

  // Send the current reading immediately on connect
  res.write(`data: ${JSON.stringify(latestReading)}\n\n`);

  req.on('close', () => {
    const index = sseClients.indexOf(res);
    if (index !== -1) {
      sseClients.splice(index, 1);
    }
  });
});

function broadcastToSSEClients(data) {
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  sseClients.forEach((client) => client.write(payload));
}

// ---------------------------------------------------------------
// Basic health check (moved off "/" since the web app is served there now)
app.get('/api/health', (req, res) => {
  res.send('Smart Space Suit Health Monitor backend is running.');
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
