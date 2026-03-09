/* ══════════════════════════════════════════════
   DB.JS — JSON file-based database (lowdb v1)
   No native compilation required
══════════════════════════════════════════════ */
const low    = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');
const bcrypt = require('bcryptjs');
const path   = require('path');

const adapter = new FileSync(path.join(__dirname, 'data.json'));
const db      = low(adapter);

/* ── Default structure ── */
db.defaults({
  bookings: [],
  messages: [],
  availability: {
    days: { Mon: true, Tue: true, Wed: true, Thu: true, Fri: true, Sat: false, Sun: false },
    times: ['09:00','09:30','10:00','10:30','11:00','11:30','13:00','13:30','14:00','14:30','15:00','15:30','16:00','16:30','17:00'],
    blockedDates: []
  },
  settings: {
    name: 'Adarsh Yalakanti',
    email: 'adarshyalakanti@gmail.com',
    phone: '(916) 975-3411',
    duration: 30
  },
  admins: [],
  _nextId: { booking: 1, message: 1 }
}).write();

/* ── Seed default admin ── */
const existingAdmin = db.get('admins').find({ username: 'Aday' }).value();
if (!existingAdmin) {
  const hash = bcrypt.hashSync('CleaningAuntie247365!', 10);
  db.get('admins').push({ id: 1, username: 'Aday', password_hash: hash, created_at: new Date().toISOString() }).write();
  console.log('[DB] Default admin created: Aday');
}

/* ── ID generator ── */
function nextId(type) {
  const current = db.get(`_nextId.${type}`).value() || 1;
  db.set(`_nextId.${type}`, current + 1).write();
  return current;
}

/* ══════════════════════════════════════════════
   BOOKINGS
══════════════════════════════════════════════ */
function getBookings() {
  return db.get('bookings').orderBy(['date', 'time'], ['desc', 'desc']).value();
}

function getBookingById(id) {
  return db.get('bookings').find({ id: parseInt(id) }).value();
}

function createBooking(b) {
  const id = nextId('booking');
  const booking = {
    id,
    name: b.name, email: b.email, phone: b.phone || '',
    date: b.date, time: b.time,
    project_type: b.projectType || '',
    message: b.message || '',
    status: 'pending',
    created_at: new Date().toISOString()
  };
  db.get('bookings').push(booking).write();
  return { lastInsertRowid: id };
}

function updateBookingStatus(id, status) {
  db.get('bookings').find({ id: parseInt(id) }).assign({ status }).write();
}

/* ══════════════════════════════════════════════
   MESSAGES
══════════════════════════════════════════════ */
function getMessages() {
  return db.get('messages').orderBy(['created_at'], ['desc']).value();
}

function createMessage(m) {
  const id = nextId('message');
  db.get('messages').push({
    id,
    name: m.name, email: m.email,
    subject: m.subject || '',
    message: m.message,
    is_read: 0,
    created_at: new Date().toISOString()
  }).write();
  return { lastInsertRowid: id };
}

function markMessageRead(id) {
  db.get('messages').find({ id: parseInt(id) }).assign({ is_read: 1 }).write();
}

function markAllMessagesRead() {
  db.get('messages').each(m => { m.is_read = 1; }).write();
}

/* ══════════════════════════════════════════════
   AVAILABILITY
══════════════════════════════════════════════ */
function getAvailability() {
  return db.get('availability').value();
}

function setAvailability(data) {
  db.set('availability', data).write();
}

/* ══════════════════════════════════════════════
   SETTINGS
══════════════════════════════════════════════ */
function getSettings() {
  return db.get('settings').value();
}

function setSettings(data) {
  const existing = db.get('settings').value();
  db.set('settings', { ...existing, ...data }).write();
}

/* ══════════════════════════════════════════════
   ADMINS
══════════════════════════════════════════════ */
function getAdmin(username) {
  return db.get('admins').find({ username }).value();
}

function updateAdminPassword(username, hash) {
  db.get('admins').find({ username }).assign({ password_hash: hash }).write();
}

module.exports = {
  getBookings, getBookingById, createBooking, updateBookingStatus,
  getMessages, createMessage, markMessageRead, markAllMessagesRead,
  getAvailability, setAvailability,
  getSettings, setSettings,
  getAdmin, updateAdminPassword
};
