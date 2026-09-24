# CivicFlow AI — Final Hackathon Execution Project

Agentic AI Community Grievance Resolution Orchestrator.

## Final workflow

### Citizen
1. Choose Citizen
2. Enter 10-digit mobile number
3. Demo OTP: `123456`
4. Select complaint type and predefined issue description
5. GPS is requested automatically when the complaint form opens; `Get Current Location` can retry it
6. Capture a photo in the mobile camera or choose an image file on laptop
7. Submit complaint
8. AI routing decision appears on the next page

### Officer
1. Choose Officer
2. Login using an authorized Officer ID + password
3. View assigned complaints
4. Action Taken records timestamp
5. Mark Complete records timestamp
6. Records page shows timestamps, alerts, weekly and monthly reports

## Demo officer accounts

All demo officer accounts use password: `CivicFlow@123`

- `WATER-001`
- `ROAD-001`
- `SAN-001`
- `ELEC-001`
- `DRAIN-001`
- `PARK-001`

The backend verifies that the Officer ID exists, is active and has the OFFICER role. The common email/password login has been removed.

## GPS requirements

Browser security does not allow a website to obtain precise location without user permission. Run the web app at `http://localhost:5173` and click **Allow** when Chrome/Edge asks for Location permission. On Windows, turn on **Settings → Privacy & security → Location → Location services**.

The application requests `enableHighAccuracy: true`, `maximumAge: 0`, and a 20-second timeout. GPS errors are shown on screen instead of being silently ignored.

## Run on Windows PowerShell

From this folder:

```powershell
npm install
npm --prefix apps/web install
npm --prefix services/api install
npm run dev
```

Open `http://localhost:5173`.

API: `http://localhost:5000/health`

Data is stored locally in `services/api/data/civicflow-data.json`; uploaded photos are stored in `services/api/uploads/`.


## AI/Agentic workflow added
- AI complaint classification (severity, department, issue).
- AI evidence-image relevance check; it rejects obvious unrelated/blank/corrupted/non-civic uploads. This does not claim to prove photo authenticity or detect every AI-generated image.
- Automatic department-to-officer routing using Officer IDs.
- SLA: Critical 2h, High 3h, Medium 6h, Low 8h.
- Completion requires a worker completion photo before RESOLVED.
- Existing 8h follow-up and 24h escalation monitoring retained.

Set `OPENROUTER_API_KEY` in `services/api/.env` to enable the AI calls. Optionally set `OPENROUTER_MODEL` and `OPENROUTER_VISION_MODEL`.


## Officer filtering
Officer dashboards are department-scoped. Each officer only receives complaints assigned to their own officer ID and department. After login, the browser requests the officer's current GPS location; complaints within a default 10 km radius are shown nearest-first and display distance. If GPS is unavailable, the officer still sees only their assigned department complaints.
