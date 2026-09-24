import express from "express";
import cors from "cors";
import multer from "multer";
import "dotenv/config";
import fs from "fs";
import path from "path";

const app = express();
const uploadDir = path.join(process.cwd(), "uploads");
const dataDir = path.join(process.cwd(), "data");
const dataFile = path.join(dataDir, "civicflow-data.json");
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(dataDir, { recursive: true });
const upload = multer({ dest: uploadDir });
app.use(cors());
app.use(express.json());
app.use("/uploads", express.static(uploadDir));

type Status = "ASSIGNED" | "IN_PROGRESS" | "RESOLVED" | "ESCALATED";
type EventType = "COMPLAINT_CREATED" | "IMAGE_UPLOADED" | "ACTION_TAKEN" | "WORK_COMPLETED" | "STATUS_CHANGED" | "ALERT_8H" | "ESCALATION_24H";
type Event = { id: string; complaintId: string; type: EventType; label: string; timestamp: string; actor: string };
type Complaint = {
  id: string; category: string; issue: string; description: string; severity: string; department: string;
  priority: string; slaHours: number; status: Status; latitude?: number; longitude?: number; imageName?: string;
  imageUrl?: string; imageUploadedAt?: string; imageCapturedAt?: string; createdAt: string; updatedAt: string;
  assignedOfficer: string; officerName?: string; actionTakenAt?: string; workCompletedAt?: string; completionImageName?: string; completionImageUrl?: string; completionImageUploadedAt?: string; aiImageCheck?: { relevant: boolean; confidence: number; reason: string }; alert8Sent?: boolean; alert24Sent?: boolean;
  statusHistory: { status: Status; timestamp: string; actor: string }[];
};
type Alert = { id: string; complaintId: string; level: "8H" | "24H"; message: string; createdAt: string; recipients: string[] };
type Store = { complaints: Complaint[]; alerts: Alert[]; events: Event[] };

const emptyStore: Store = { complaints: [], alerts: [], events: [] };
function readStore(): Store {
  try { return JSON.parse(fs.readFileSync(dataFile, "utf8")); } catch { return structuredClone(emptyStore); }
}
let store = readStore();
function saveStore() { fs.writeFileSync(dataFile, JSON.stringify(store, null, 2)); }
const complaints = store.complaints;
const alerts = store.alerts;
const events = store.events;

const categoryMap: any = {
  pothole: { issue: "Road / Pothole", severity: "high", department: "Road Maintenance" },
  water: { issue: "Water Supply", severity: "high", department: "Water Department" },
  garbage: { issue: "Garbage / Waste", severity: "medium", department: "Sanitation" },
  light: { issue: "Street Light", severity: "medium", department: "Electrical Department" },
  drainage: { issue: "Drainage / Sewage", severity: "high", department: "Drainage Department" },
  tree: { issue: "Fallen Tree", severity: "critical", department: "Parks Department" }
};
function slaFor(s: string) { return s === "critical" ? 2 : s === "high" ? 3 : s === "medium" ? 6 : 8; }
function addEvent(complaintId: string, type: EventType, label: string, actor: string, timestamp = new Date().toISOString()) {
  events.unshift({ id: `EV${Date.now()}${Math.floor(Math.random() * 1000)}`, complaintId, type, label, actor, timestamp });
}
function addAlert(c: Complaint, level: "8H" | "24H") {
  const exists = alerts.some(a => a.complaintId === c.id && a.level === level); if (exists) return;
  const createdAt = new Date().toISOString();
  alerts.unshift({ id: `ALT${Date.now()}${Math.floor(Math.random() * 1000)}`, complaintId: c.id, level,
    message: level === "8H" ? `Work is still not completed after 8 hours. Follow-up required for ${c.issue}.` : `Complaint has remained unresolved for 24 hours. It has been escalated to the supervisor/admin.`,
    createdAt, recipients: level === "8H" ? ["Assigned Officer", "Department Supervisor"] : ["Department Supervisor", "Admin", "Citizen"] });
  addEvent(c.id, level === "8H" ? "ALERT_8H" : "ESCALATION_24H", level === "8H" ? "8-hour follow-up alert generated" : "24-hour escalation generated", "Follow-up Agent", createdAt);
}
function checkSLA(forceHours?: number) {
  const now = Date.now();
  for (const c of complaints) {
    if (c.status === "RESOLVED") continue;
    const elapsed = (now - new Date(c.createdAt).getTime()) / 3600000;
    const h = forceHours ?? elapsed;
    if (h >= 8 && !c.alert8Sent) { addAlert(c, "8H"); c.alert8Sent = true; c.updatedAt = new Date().toISOString(); }
    if (h >= 24 && !c.alert24Sent) { addAlert(c, "24H"); c.alert24Sent = true; c.status = "ESCALATED"; const ts = new Date().toISOString(); c.updatedAt = ts; c.statusHistory.push({ status: "ESCALATED", timestamp: ts, actor: "Follow-up Agent" }); }
  }
  saveStore();
}
function fallbackCategory(category: string, desc: string) { const x = categoryMap[category] || categoryMap.pothole; return { ...x, issue: desc || x.issue }; }
async function analyzeWithAI(category: string, description: string) {
  const key = process.env.OPENROUTER_API_KEY;
  const fallback = fallbackCategory(category, description);
  if (!key) return fallback;
  try {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "HTTP-Referer": "http://localhost:5173", "X-Title": "CivicFlow AI" },
      body: JSON.stringify({ model: process.env.OPENROUTER_MODEL || "openrouter/free", temperature: .1, messages: [{ role: "user", content: `Return ONLY JSON. Analyze this civic complaint. Selected category=${category}; description=${description}. Normalize to {"severity":"low|medium|high|critical","department":"Road Maintenance|Water Department|Sanitation|Electrical Department|Drainage Department|Parks Department","issue":"short issue","reason":"brief reason"}. Do not invent facts.` }] }) });
    if (!r.ok) return fallback;
    const d: any = await r.json(); const raw = d?.choices?.[0]?.message?.content; if (!raw) return fallback;
    const parsed = JSON.parse(String(raw).replace(/```json|```/g, "").trim());
    const allowed = ["Road Maintenance","Water Department","Sanitation","Electrical Department","Drainage Department","Parks Department"];
    const severity = ["low","medium","high","critical"].includes(parsed.severity) ? parsed.severity : fallback.severity;
    const department = allowed.includes(parsed.department) ? parsed.department : fallback.department;
    return { ...fallback, issue: String(parsed.issue || fallback.issue), severity, department, reason: String(parsed.reason || "AI classified the complaint") };
  } catch { return fallback; }
}

async function verifyComplaintImage(filePath: string, mimeType: string, category: string, description: string) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return { relevant: true, confidence: 0, reason: "AI image verification skipped because OPENROUTER_API_KEY is not configured." };
  try {
    const base64 = fs.readFileSync(filePath).toString("base64");
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "HTTP-Referer": "http://localhost:5173", "X-Title": "CivicFlow AI Image Verification" },
      body: JSON.stringify({ model: process.env.OPENROUTER_VISION_MODEL || process.env.OPENROUTER_MODEL || "openrouter/free", temperature: 0, messages: [{ role: "user", content: [
        { type: "text", text: `Check whether this uploaded photo is a plausible real-world civic evidence photo matching category=${category} and complaint=${description}. Do not claim you can prove authenticity or whether it is AI-generated. Return ONLY JSON: {"relevant":true|false,"confidence":0-1,"reason":"short reason"}. Reject obvious unrelated, blank, corrupted, screenshot-only, or non-civic images.` },
        { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } }
      ] }] }) });
    if (!r.ok) return { relevant: true, confidence: 0, reason: "Image AI verification unavailable; manual review required." };
    const d: any = await r.json(); const raw = d?.choices?.[0]?.message?.content; if (!raw) return { relevant: true, confidence: 0, reason: "Image AI verification unavailable; manual review required." };
    const p = JSON.parse(String(raw).replace(/```json|```/g, "").trim());
    return { relevant: Boolean(p.relevant), confidence: Math.max(0, Math.min(1, Number(p.confidence) || 0)), reason: String(p.reason || "AI image check completed") };
  } catch { return { relevant: true, confidence: 0, reason: "Image AI verification unavailable; manual review required." }; }
}

const OFFICERS = [
  { id: "WATER-001", name: "Water Officer", email: "water@civicflow.gov", password: "CivicFlow@123", department: "Water Department", role: "OFFICER", active: true },
  { id: "ROAD-001", name: "Road Officer", email: "roads@civicflow.gov", password: "CivicFlow@123", department: "Road Maintenance", role: "OFFICER", active: true },
  { id: "SAN-001", name: "Sanitation Officer", email: "sanitation@civicflow.gov", password: "CivicFlow@123", department: "Sanitation", role: "OFFICER", active: true },
  { id: "ELEC-001", name: "Electrical Officer", email: "electrical@civicflow.gov", password: "CivicFlow@123", department: "Electrical Department", role: "OFFICER", active: true },
  { id: "DRAIN-001", name: "Drainage Officer", email: "drainage@civicflow.gov", password: "CivicFlow@123", department: "Drainage Department", role: "OFFICER", active: true },
  { id: "PARK-001", name: "Parks Officer", email: "parks@civicflow.gov", password: "CivicFlow@123", department: "Parks Department", role: "OFFICER", active: true }
];
function assignOfficer(department: string) {
  const officer = OFFICERS.find(o => o.department === department && o.active);
  return officer ? { id: officer.id, name: officer.name } : { id: "ADMIN-001", name: "Department Supervisor" };
}

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371; const dLat = (lat2-lat1)*Math.PI/180; const dLon = (lon2-lon1)*Math.PI/180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

app.post("/api/auth/officer", (req, res) => {
  const id = String(req.body?.officerId || "").trim().toUpperCase();
  const password = String(req.body?.password || "");
  // Demo mode: email is optional and has no domain/allow-list restriction.
  // Officer authorization is still enforced by Officer ID + password + active role.
  const email = String(req.body?.email || "").trim();
  const officer = OFFICERS.find(o => o.id === id && o.active && o.role === "OFFICER");
  if (!officer || officer.password !== password) return res.status(401).json({ error: "Invalid officer credentials" });
  res.json({ ok: true, officer: { id: officer.id, name: officer.name, email: officer.email, department: officer.department, role: officer.role } });
});

app.get("/", (_req, res) => res.json({ message: "CivicFlow AI API is running" }));
app.get("/health", (_req, res) => res.json({ status: "healthy" }));
app.get("/api/complaints", (req, res) => {
  const officerId = String(req.query.officerId || "").trim().toUpperCase();
  const lat = Number(req.query.lat); const lng = Number(req.query.lng);
  const radiusKm = Math.min(Math.max(Number(req.query.radiusKm) || 10, 1), 50);
  if (!officerId) return res.json(complaints);
  const officer = OFFICERS.find(o => o.id === officerId && o.active);
  if (!officer) return res.status(401).json({ error: "Invalid officer" });
  let result = complaints.filter(c => c.department === officer.department && c.assignedOfficer === officer.id);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    result = result.map(c => ({ ...c, distanceKm: distanceKm(lat, lng, c.latitude ?? lat, c.longitude ?? lng) }))
      .filter(c => c.distanceKm <= radiusKm)
      .sort((a,b) => a.distanceKm - b.distanceKm);
  }
  res.json(result);
});
app.post("/api/complaints", upload.single("image"), async (req, res) => {
  const category = String(req.body.category || "").trim(), description = String(req.body.description || "").trim();
  const lat = Number(req.body.latitude), lng = Number(req.body.longitude);
  if (!category || !description || !Number.isFinite(lat) || !Number.isFinite(lng) || !req.file) return res.status(400).json({ error: "Category, description, GPS and camera photo are required" });
  const ai = await analyzeWithAI(category, description);
  const imageCheck = await verifyComplaintImage(req.file.path, req.file.mimetype, category, description);
  if (!imageCheck.relevant) { fs.unlinkSync(req.file.path); return res.status(400).json({ error: `Photo rejected by AI evidence check: ${imageCheck.reason}` }); }
  const now = new Date().toISOString();
  const officer = assignOfficer(ai.department);
  const capturedAt = String(req.body.imageCapturedAt || now);
  const c: Complaint = { id: `CF${Date.now().toString().slice(-6)}`, category, issue: ai.issue || description, description, severity: ai.severity || "medium", department: ai.department,
    slaHours: slaFor(ai.severity || "medium"), priority: String(ai.severity || "medium").toUpperCase(), status: "ASSIGNED", latitude: lat, longitude: lng,
    imageName: req.file.filename, imageUrl: `/uploads/${req.file.filename}`, imageUploadedAt: now, imageCapturedAt: capturedAt, createdAt: now, updatedAt: now,
    assignedOfficer: officer.id, officerName: officer.name, aiImageCheck: imageCheck, statusHistory: [{ status: "ASSIGNED", timestamp: now, actor: "Routing Agent" }] };
  complaints.unshift(c);
  addEvent(c.id, "COMPLAINT_CREATED", "Complaint created and routed", "Citizen", now);
  addEvent(c.id, "IMAGE_UPLOADED", "Complaint photo uploaded", "Citizen", now);
  saveStore(); res.status(201).json(c);
});
app.patch("/api/complaints/:id/status", upload.single("completionImage"), (req, res) => {
  const c = complaints.find(x => x.id === req.params.id); if (!c) return res.status(404).json({ error: "Complaint not found" });
  const status = req.body.status as Status;
  if (!["ASSIGNED","IN_PROGRESS","RESOLVED","ESCALATED"].includes(status)) return res.status(400).json({ error: "Invalid status" });
  if (status === "RESOLVED" && !req.file) return res.status(400).json({ error: "Worker completion photo is required before marking the work completed." });
  const now = new Date().toISOString(); c.status = status; c.updatedAt = now;
  c.statusHistory.push({ status, timestamp: now, actor: status === "IN_PROGRESS" || status === "RESOLVED" ? c.assignedOfficer : "System" });
  if (status === "IN_PROGRESS") { c.actionTakenAt = now; addEvent(c.id, "ACTION_TAKEN", "Action taken / work started", c.assignedOfficer, now); }
  if (status === "RESOLVED" && req.file) {
    c.workCompletedAt = now; c.completionImageName = req.file.filename; c.completionImageUrl = `/uploads/${req.file.filename}`; c.completionImageUploadedAt = now;
    addEvent(c.id, "WORK_COMPLETED", "Worker completion photo uploaded and work marked completed", c.assignedOfficer, now);
  }
  addEvent(c.id, "STATUS_CHANGED", `Status changed to ${status}`, status === "IN_PROGRESS" || status === "RESOLVED" ? c.assignedOfficer : "System", now);
  saveStore(); res.json(c);
});
app.post("/api/sla/check", (req, res) => { const h = req.body?.hours === 8 ? 8 : req.body?.hours === 24 ? 24 : undefined; checkSLA(h); res.json({ ok: true, complaints, alerts }); });
setInterval(() => checkSLA(), 60_000);
app.listen(Number(process.env.PORT || 5000), () => console.log(`CivicFlow API running on http://localhost:${process.env.PORT || 5000}`));
