import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import apiRouter from '../routes/api.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Enable CORS so the client frontend can talk to the backend
app.use(cors());

// Parse JSON request bodies
app.use(express.json());

// Serve static dashboard files from the public folder (used for local testing)
app.use(express.static('public'));

// Bind API endpoints
app.use('/api', apiRouter);

// Start listening if not running on Vercel
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`==================================================`);
    console.log(`🚀 Payout Management Server started on port ${PORT}`);
    console.log(`📊 Open http://localhost:${PORT} in your browser`);
    console.log(`==================================================`);
  });
}

export default app;
