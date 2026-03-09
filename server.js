/* ══════════════════════════════════════════════
   SERVER.JS — Express Backend
   Adarsh Yalakanti Portfolio & Booking System
══════════════════════════════════════════════ */
require('dotenv').config();
const express  = require('express');
const cors     = require('cors');
const jwt      = require('jsonwebtoken');
const bcrypt   = require('bcryptjs');
const path     = require('path');
const db       = require('./db');

const app  = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'adarsh-portfolio-secret-2025-change-this';

/* ── Middleware ── */
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',')
  : ['http://localhost:3000', 'http://localhost:5000'];

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.some(o => origin.startsWith(o))) return cb(null, true);
    cb(new Error('Not allowed by CORS'));
  },
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve frontend static files (only when running locally without Netlify)
if (process.env.SERVE_STATIC !== 'false') {
  app.use(express.static(path.join(__dirname, '..')));
}

/* ── Auth middleware ── */
function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const token = header.slice(7);
    req.admin = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

/* ══════════════════════════════════════════════
   PUBLIC ROUTES
══════════════════════════════════════════════ */

/* ── GET /api/availability?date=YYYY-MM-DD ── */
app.get('/api/availability', (req, res) => {
  const { date } = req.query;
  if (!date) return res.status(400).json({ error: 'date is required' });

  const avail  = db.getAvailability();
  const slots  = avail.times || [];
  const blocked = (avail.blockedDates || []).map(d => d.date);

  if (blocked.includes(date)) {
    return res.json({ slots: [] });
  }

  // Check day of week
  const dayMap = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const dow    = dayMap[new Date(date + 'T12:00:00').getDay()];
  const days   = avail.days || {};
  if (!days[dow]) return res.json({ slots: [] });

  // Get existing bookings for that date
  const bookings = db.getBookings().filter(b => b.date === date && b.status !== 'cancelled');
  const bookedTimes = new Set(bookings.map(b => b.time));

  const result = slots.map(time => ({
    time,
    available: !bookedTimes.has(time)
  }));

  res.json({ slots: result });
});

/* ── POST /api/bookings ── */
app.post('/api/bookings', (req, res) => {
  const { name, email, phone, date, time, projectType, message } = req.body;
  if (!name || !email || !date || !time) {
    return res.status(400).json({ error: 'name, email, date, and time are required' });
  }

  // Check slot is still available
  const avail   = db.getAvailability();
  const blocked = (avail.blockedDates || []).map(d => d.date);
  if (blocked.includes(date)) {
    return res.status(409).json({ error: 'This date is no longer available' });
  }
  const existing = db.getBookings().find(
    b => b.date === date && b.time === time && b.status !== 'cancelled'
  );
  if (existing) {
    return res.status(409).json({ error: 'This time slot is already booked' });
  }

  const result = db.createBooking({ name, email, phone, date, time, projectType, message });
  console.log(`[Booking] New booking #${result.lastInsertRowid} — ${name} on ${date} at ${time}`);

  // Send email notification (non-blocking)
  sendBookingEmail({ name, email, date, time, projectType }).catch(console.error);

  res.status(201).json({ id: result.lastInsertRowid, message: 'Booking created successfully' });
});

/* ── POST /api/contact ── */
app.post('/api/contact', (req, res) => {
  const { name, email, subject, message } = req.body;
  if (!name || !email || !message) {
    return res.status(400).json({ error: 'name, email, and message are required' });
  }
  db.createMessage({ name, email, subject, message });
  console.log(`[Contact] Message from ${name} <${email}>`);
  sendContactEmail({ name, email, subject, message }).catch(console.error);
  res.json({ message: 'Message sent successfully' });
});

/* ── POST /api/chat (AI Chatbot) ── */
app.post('/api/chat', async (req, res) => {
  const { message, history = [] } = req.body;
  if (!message) return res.status(400).json({ error: 'message is required' });

  const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
  if (!ANTHROPIC_API_KEY) {
    // Fallback: smart KB response
    return res.json({ reply: getKBReply(message) });
  }

  try {
    const Anthropic = require('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

    const systemPrompt = `You are a friendly AI assistant for Adarsh Yalakanti, a professional full-stack web developer. You help website visitors learn about his services and guide them to book a discovery call.

Key info:
- Name: Adarsh Yalakanti
- Email: adarshyalakanti@gmail.com
- Phone: (916) 975-3411
- Services: Custom Web Design, Full-Stack Development (React/Next.js, Node.js), E-Commerce (Shopify/WooCommerce), Landing Pages, SEO & Performance, Maintenance
- Pricing: Landing pages from $500, business websites from $1,500, e-commerce from $3,000, custom apps by quote
- Timeline: Landing pages 1-2 weeks, business sites 2-4 weeks, e-commerce 3-6 weeks
- Process: Discovery Call → Design & Strategy → Development → Launch & Support
- Tech stack: React, Next.js, Node.js, TypeScript, Tailwind CSS, PostgreSQL, MongoDB, Shopify, WordPress, Webflow

Be concise, friendly, and professional. Always encourage visitors to book a free discovery call for custom quotes and detailed discussions. Keep responses under 120 words. Use line breaks for readability.`;

    const messages = [
      ...history.slice(-8).map(h => ({ role: h.role, content: h.content })),
      { role: 'user', content: message }
    ];

    const response = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 300,
      system: systemPrompt,
      messages
    });

    res.json({ reply: response.content[0].text });
  } catch (err) {
    console.error('[Chat error]', err.message);
    res.json({ reply: getKBReply(message) });
  }
});

function getKBReply(msg) {
  const m = msg.toLowerCase();
  if (m.match(/service|offer|do|build|make|create/))
    return "Adarsh offers Custom Web Design, Full-Stack Development, E-Commerce, Landing Pages, SEO & Performance, and Maintenance.\n\nBook a free discovery call to discuss your specific needs!";
  if (m.match(/price|cost|charge|fee|budget|much/))
    return "Pricing varies by project:\n• Landing Page: from $500\n• Business Website: from $1,500\n• E-Commerce: from $3,000\n• Custom App: by quote\n\nBook a free call for a precise estimate!";
  if (m.match(/how long|time|timeline|fast|quick/))
    return "Typical timelines:\n• Landing Page: 1–2 weeks\n• Business Site: 2–4 weeks\n• E-Commerce: 3–6 weeks\n• Custom App: 6–12 weeks\n\nDeadlines are always honored!";
  if (m.match(/contact|reach|email|phone/))
    return "Reach Adarsh at:\n📧 adarshyalakanti@gmail.com\n📞 (916) 975-3411\n\nOr book a free call using the calendar on this page!";
  return "Great question! For the most accurate answer, I'd recommend booking a free 30-minute discovery call. Adarsh will answer everything personally and give you a custom plan!";
}

/* ══════════════════════════════════════════════
   ADMIN ROUTES (protected)
══════════════════════════════════════════════ */

/* ── POST /api/admin/login ── */
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;
  const admin = db.getAdmin(username);
  if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const token = jwt.sign({ id: admin.id, username: admin.username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, username: admin.username });
});

/* ── GET /api/admin/verify ── */
app.get('/api/admin/verify', requireAuth, (req, res) => {
  res.json({ ok: true, admin: req.admin });
});

/* ── GET /api/admin/bookings ── */
app.get('/api/admin/bookings', requireAuth, (req, res) => {
  const bookings = db.getBookings().map(b => ({
    id: b.id, name: b.name, email: b.email, phone: b.phone,
    date: b.date, time: b.time, projectType: b.project_type,
    message: b.message, status: b.status, createdAt: b.created_at
  }));
  res.json(bookings);
});

/* ── PATCH /api/admin/bookings/:id ── */
app.patch('/api/admin/bookings/:id', requireAuth, (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  if (!['pending','confirmed','cancelled'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  db.updateBookingStatus(id, status);
  res.json({ message: 'Booking updated' });
});

/* ── GET /api/admin/messages ── */
app.get('/api/admin/messages', requireAuth, (req, res) => {
  const msgs = db.getMessages().map(m => ({
    id: m.id, name: m.name, email: m.email,
    subject: m.subject, message: m.message,
    read: m.is_read === 1, createdAt: m.created_at
  }));
  res.json(msgs);
});

/* ── PATCH /api/admin/messages/:id/read ── */
app.patch('/api/admin/messages/:id/read', requireAuth, (req, res) => {
  db.markMessageRead(req.params.id);
  res.json({ message: 'Message marked as read' });
});

/* ── POST /api/admin/messages/read-all ── */
app.post('/api/admin/messages/read-all', requireAuth, (req, res) => {
  db.markAllMessagesRead();
  res.json({ message: 'All messages marked as read' });
});

/* ── GET /api/admin/availability ── */
app.get('/api/admin/availability', requireAuth, (req, res) => {
  res.json(db.getAvailability());
});

/* ── POST /api/admin/availability ── */
app.post('/api/admin/availability', requireAuth, (req, res) => {
  const { days, times, blockedDates } = req.body;
  db.setAvailability({ days, times, blockedDates });
  res.json({ message: 'Availability updated' });
});

/* ── GET /api/admin/settings ── */
app.get('/api/admin/settings', requireAuth, (req, res) => {
  res.json(db.getSettings());
});

/* ── POST /api/admin/settings ── */
app.post('/api/admin/settings', requireAuth, (req, res) => {
  const existing = db.getSettings();
  db.setSettings({ ...existing, ...req.body });
  res.json({ message: 'Settings updated' });
});

/* ── POST /api/admin/change-password ── */
app.post('/api/admin/change-password', requireAuth, (req, res) => {
  const { current, next } = req.body;
  const admin = db.getAdmin(req.admin.username);
  if (!bcrypt.compareSync(current, admin.password_hash)) {
    return res.status(401).json({ error: 'Incorrect current password' });
  }
  db.updateAdminPassword(req.admin.username, bcrypt.hashSync(next, 10));
  res.json({ message: 'Password updated' });
});

/* ── Serve index.html for all non-API routes ── */
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'index.html'));
});

/* ══════════════════════════════════════════════
   EMAIL (optional — set SMTP env vars)
══════════════════════════════════════════════ */
async function sendBookingEmail({ name, email, date, time, projectType }) {
  if (!process.env.SMTP_HOST) return;
  const nodemailer = require('nodemailer');
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587'),
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
  const d = new Date(date + 'T12:00:00').toLocaleDateString('en-US', { weekday:'long', month:'long', day:'numeric', year:'numeric' });
  await transporter.sendMail({
    from: `"Adarsh Yalakanti" <${process.env.SMTP_USER}>`,
    to: process.env.NOTIFY_EMAIL || 'adarshyalakanti@gmail.com',
    subject: `New Booking: ${name} — ${d}`,
    html: `
      <h2>New Discovery Call Booking</h2>
      <p><strong>Client:</strong> ${name}</p>
      <p><strong>Email:</strong> ${email}</p>
      <p><strong>Date:</strong> ${d}</p>
      <p><strong>Time:</strong> ${time}</p>
      <p><strong>Project:</strong> ${projectType || 'Not specified'}</p>
    `
  });
}

async function sendContactEmail({ name, email, subject, message }) {
  if (!process.env.SMTP_HOST) return;
  const nodemailer = require('nodemailer');
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587'),
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
  await transporter.sendMail({
    from: `"Portfolio Contact" <${process.env.SMTP_USER}>`,
    to: process.env.NOTIFY_EMAIL || 'adarshyalakanti@gmail.com',
    subject: `Contact Form: ${subject || name}`,
    html: `<h2>New Contact Message</h2><p><strong>From:</strong> ${name} &lt;${email}&gt;</p><p><strong>Message:</strong></p><p>${message}</p>`
  });
}

/* ── Start server ── */
app.listen(PORT, () => {
  console.log(`\n🚀 Server running at http://localhost:${PORT}`);
  console.log(`📊 Admin panel:  http://localhost:${PORT}/admin.html`);
  console.log(`🔑 Login: Aday\n`);
});
