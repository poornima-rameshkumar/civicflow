# API
GET /api/complaints
GET /api/alerts
POST /api/complaints (multipart form: category, description, latitude, longitude, image)
PATCH /api/complaints/:id/status
POST /api/sla/check {hours:8|24}
