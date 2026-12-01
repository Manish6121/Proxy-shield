const express = require('express');
const cors = require('cors');
const path = require('path');

const authRoutes = require('../backend/routes/authRoutes');
const attendanceRoutes = require('../backend/routes/attendanceRoutes');

const app = express();

app.set('etag', false);
app.use(cors());
app.use(express.json());

const noCacheApi = (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
};

// Mount routes with /api prefix for both local and Vercel deployment
app.use('/api/auth', noCacheApi, authRoutes);
app.use('/api', noCacheApi, attendanceRoutes);

// Also mount without /api prefix so Vercel serverless routing works
// (Vercel may strip the /api prefix when routing to this function)
app.use('/auth', noCacheApi, authRoutes);
app.use('/', noCacheApi, attendanceRoutes);

app.use(express.static(path.join(__dirname, '../frontend')));

module.exports = app;