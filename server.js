// ================================
// Women Legal Chatbot - Server.js (with CSV + Gemini AI)
// ================================

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const bodyParser = require("body-parser");
const bcrypt = require("bcryptjs");
const nodemailer = require("nodemailer");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const csv = require("csv-parser");
const { GoogleGenerativeAI } = require("@google/generative-ai");
const multer = require("multer");
require("dotenv").config();

const app = express();

// ✅ Allow CORS for frontend (for both PC and phone)
app.use(cors({
  origin: true, // allow all origins including null (file:// protocol)
  credentials: true
}));

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// ✅ Serve static files from public directory
app.use(express.static('public'));

// ✅ Multer for file uploads
const upload = multer({ dest: 'uploads/' });

// ✅ MongoDB Connection
mongoose
  .connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/women_legal_db", {
    useNewUrlParser: true,
    useUnifiedTopology: true
  })
  .then(() => console.log("✅ MongoDB connected"))
  .catch((err) => console.error("❌ MongoDB connection error:", err));

// ✅ User Schema
const UserSchema = new mongoose.Schema({
  name: String,
  email: { type: String, unique: true },
  password: String,
  resetToken: String,
  resetTokenExpiry: Date
});
const User = mongoose.model("User", UserSchema);

// ✅ Gmail Transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",
  port: process.env.SMTP_PORT || 587,
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

// ============================
// 🔹 Signup
// ============================
app.post("/signup", async (req, res) => {
  console.log("📝 Signup request:", req.body);
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password)
      return res.status(400).json({ error: "All fields are required!" });

    const existing = await User.findOne({ email });
    if (existing) return res.status(400).json({ error: "Email already exists!" });

    const hashedPass = await bcrypt.hash(password, 10);
    const user = new User({ name, email, password: hashedPass });
    await user.save();

    console.log("✅ User registered:", email);
    res.json({ message: "User registered successfully!" });
  } catch (err) {
    console.error("🔥 Signup error:", err.message);
    res.status(500).json({ error: "Server error during signup" });
  }
});

// ============================
// 🔹 Login
// ============================
app.post("/login", async (req, res) => {
  console.log("📩 Login request:", req.body);
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: "Email and password are required!" });

    const user = await User.findOne({ email });
    if (!user) return res.json({ error: "User not found!" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.json({ error: "Invalid password!" });

    // Return user data (excluding password) for frontend
    const userData = {
      id: user._id,
      name: user.name,
      email: user.email
    };

    console.log("✅ Login successful:", email);
    res.json({ message: "Login successful", user: userData });
  } catch (err) {
    console.error("🔥 Login error:", err.message);
    res.status(500).json({ error: "Server error during login" });
  }
});

// ============================
// 🔹 Forgot Password
// ============================
app.post("/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ error: "Email not found" });

    const token = crypto.randomBytes(32).toString("hex");
    user.resetToken = token;
    user.resetTokenExpiry = Date.now() + 3600000;
    await user.save();

    const resetLink = `${
      process.env.FRONTEND_URL || "http://localhost:5000"
    }/reset.html?token=${token}&email=${encodeURIComponent(email)}`;

    // Check if SMTP is configured
    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      console.log("⚠️ SMTP not configured. Reset link:", resetLink);
      console.log("📧 For development: Copy this link to reset password:", resetLink);
      return res.json({
        message: "Password reset link generated! Check server console for the reset link (SMTP not configured for development)."
      });
    }

    await transporter.sendMail({
      from: `"Women Legal Bot" <${process.env.SMTP_USER}>`,
      to: email,
      subject: "Password Reset — Women Legal Rights",
      html: `<p>Click below to reset password (valid 1 hour):</p>
             <a href="${resetLink}">${resetLink}</a>`
    });

    console.log("✉️ Reset email sent:", email);
    res.json({ message: "Password reset link sent successfully!" });
  } catch (err) {
    console.error("🔥 Forgot-password error:", err.message);
    res.status(500).json({ error: "Server error in forgot-password" });
  }
});

// ============================
// 🔹 Validate Token
// ============================
app.get("/validate-reset", async (req, res) => {
  const { token, email } = req.query;
  try {
    const user = await User.findOne({ email, resetToken: token });
    if (!user || user.resetTokenExpiry < Date.now())
      return res.status(400).json({ valid: false, error: "Invalid or expired token" });
    res.json({ valid: true });
  } catch (err) {
    console.error("validate-reset error:", err.message);
    res.status(500).json({ error: "Server error" });
  }
});

// ============================
// 🔹 Reset Password
// ============================
app.post("/reset-password", async (req, res) => {
  const { email, token, newPassword } = req.body;
  try {
    const user = await User.findOne({ email, resetToken: token });
    if (!user || user.resetTokenExpiry < Date.now())
      return res.status(400).json({ error: "Invalid or expired token" });

    const hashed = await bcrypt.hash(newPassword, 10);
    user.password = hashed;
    user.resetToken = undefined;
    user.resetTokenExpiry = undefined;
    await user.save();

    console.log("✅ Password reset successful for:", email);
    res.json({ message: "Password reset successful. Please login." });
  } catch (err) {
    console.error("🔥 Reset-password error:", err.message);
    res.status(500).json({ error: "Server error" });
  }
});

// ============================
// 🔹 Profile Management
// ============================
app.get("/profile", async (req, res) => {
  try {
    // In a real app, you'd get user ID from session/token
    // For now, return a placeholder profile
    const profile = {
      firstName: "User",
      lastName: "",
      email: "",
      gender: "",
      location: "",
      bio: "",
      picture: null
    };
    res.json(profile);
  } catch (err) {
    console.error("🔥 Profile error:", err.message);
    res.status(500).json({ error: "Server error" });
  }
});

app.post("/profile", async (req, res) => {
  try {
    const profileData = req.body;
    // In a real app, save to database with user authentication
    console.log("📝 Profile update:", profileData);
    res.json({ message: "Profile updated successfully" });
  } catch (err) {
    console.error("🔥 Profile update error:", err.message);
    res.status(500).json({ error: "Server error" });
  }
});

// ============================
// 🔹 Health Check
// ============================
app.get("/health", (req, res) => {
  res.json({
    status: "OK",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    csvDataLoaded: legalData.length,
    aiEnabled: !!genAI
  });
});
const loadCSVData = () => {
  legalData = []; // Reset data

  // Check if CSV file exists
  if (!fs.existsSync("legal_faq.csv")) {
    console.log("⚠️ legal_faq.csv not found. AI-only mode enabled.");
    genAI = process.env.GOOGLE_API_KEY ? new GoogleGenerativeAI(process.env.GOOGLE_API_KEY) : null;
    return;
  }

  // Load legal_faq.csv
  fs.createReadStream("legal_faq.csv")
    .pipe(csv())
    .on("data", (row) => {
      // Normalize row to consistent format
      const normalized = {
        keyword: row.question_keyword || row.keywords || row.keyword || "",
        question: row.question || row.question_en || row.question_keyword || row.keywords || row.keyword || "",
        answer: row.answer || row.answer_en || "",
        law_reference: row.law_reference || ""
      };
      legalData.push(normalized);
    })
    .on("end", () => {
      console.log("✅ CSV data loaded:", legalData.length, "rows from legal_faq.csv");
      genAI = process.env.GOOGLE_API_KEY ? new GoogleGenerativeAI(process.env.GOOGLE_API_KEY) : null;
    })
    .on("error", (err) => {
      console.error("❌ Error loading CSV:", err.message);
      genAI = process.env.GOOGLE_API_KEY ? new GoogleGenerativeAI(process.env.GOOGLE_API_KEY) : null;
    });
};

loadCSVData(); // Load data on startup

const stringSimilarity = require("string-similarity"); // <-- install: npm i string-similarity

// ============================
// 🔹 Gemini AI Chat + CSV Fallback
// ============================
let genAI = process.env.GOOGLE_API_KEY ? new GoogleGenerativeAI(process.env.GOOGLE_API_KEY) : null; // Fixed env var

app.post("/chat", upload.fields([{ name: 'audio', maxCount: 1 }, { name: 'file', maxCount: 1 }]), async (req, res) => {
  let message = req.body.message;
  let audio = req.files && req.files.audio ? req.files.audio[0] : null;
  let file = req.files && req.files.file ? req.files.file[0] : null;

  console.log("💬 Chat request:", { message: message?.substring(0, 100), audio: !!audio, file: !!file });

  try {
    if (!message && !audio && !file) {
      return res.status(400).json({ reply: "Please provide a message, audio, or file." });
    }

    // Handle audio or file input (for now, just acknowledge)
    if (audio) {
      message = "User sent an audio message.";
    } else if (file) {
      message = `User uploaded a file: ${file.originalname}`;
    }

    if (!message || message.trim() === "") {
      return res.status(400).json({ reply: "Please enter a message." });
    }

    // Step 1: Try smart matching from CSV using string similarity on questions
    if (legalData.length > 0) {
      const allQuestions = legalData.map((q) => q.question.toLowerCase());
      const bestMatch = stringSimilarity.findBestMatch(message.toLowerCase(), allQuestions);
      const best = bestMatch.bestMatch;

      if (best.rating > 0.3) { // Lower threshold for better matching
        const found = legalData[bestMatch.bestMatchIndex];
        console.log("📄 Matched CSV:", found.question);

        let reply = `${found.answer}`;
        if (found.law_reference) reply += `\n📘 Related Law: ${found.law_reference}`;
        return res.json({ reply });
      }
    }

    // Step 2: If no CSV match, fallback to Gemini AI
    if (!genAI) {
      return res.json({ reply: "AI service is currently unavailable. Please try again later or contact support." });
    }

    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
    const prompt = `You are a friendly and knowledgeable assistant for women's legal rights in India. Keep answers short, empathetic, and factually accurate. If the question is not related to women's legal rights, politely redirect to legal topics.\nUser: ${message}`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const reply =
      response.text().trim() ||
      "Sorry, I couldn't understand that. Could you rephrase your question about women's legal rights?";

    console.log("🤖 Gemini Reply:", reply.substring(0, 100) + "...");
    res.json({ reply });
  } catch (err) {
    console.error("🔥 Chat error:", err.message);
    res.status(500).json({ reply: "I'm experiencing technical difficulties. Please try again in a moment." });
  }
});

// ✅ Catch-all handler: serve index.html for client-side routing
app.get('*', (req, res) => {
  // Only serve index.html for routes that don't match files
  const filePath = path.join(__dirname, 'public', req.path);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.sendFile(filePath);
  } else {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
});

// ✅ Start Server
const PORT = process.env.PORT || 5000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`🌐 Frontend URL: ${process.env.FRONTEND_URL || `http://localhost:${PORT}`}`);
  console.log(`📧 SMTP configured: ${!!process.env.SMTP_USER}`);
  console.log(`🤖 AI enabled: ${!!process.env.GOOGLE_API_KEY}`);
  console.log(`📄 CSV data loaded: ${legalData.length} entries`);
});
