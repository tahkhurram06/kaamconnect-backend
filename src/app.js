const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const Sentry = require("@sentry/node");
const authRoutes = require("./routes/authRoutes");
const workerRoutes = require("./routes/workerRoutes");
const bookingRoutes = require("./routes/bookingRoutes");
const adminRoutes = require("./routes/adminRoutes");
const userRoutes = require("./routes/userRoutes");
const itemRoutes = require("./routes/itemRoutes");
const verificationRoutes = require('./routes/verificationRoutes');
const supportRoutes = require('./routes/supportRoutes');
const publicRoutes = require('./routes/publicRoutes');

const app = express();

// only the known frontend(s) may call this API from a browser. CORS is a
// browser-only policy — it doesn't stop curl/Postman/server-to-server calls,
// so this isn't a replacement for the JWT auth, just closes the "any website
// can call this from someone's browser" gap the default cors() left open.
const allowedOrigins = [
  "http://localhost:5173",
  "https://kaamconnect-frontend.vercel.app",
  process.env.FRONTEND_URL,
].filter(Boolean);

app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      callback(null, false);
    },
  }),
);
// default 100kb body limit is too small for the base64 selfie/CNIC/vehicle
// photos the verification form uploads
app.use(express.json({ limit: "10mb" }));

app.get("/", (req, res) => {
  res.send("KaamConnect API is running");
});

app.use("/api/auth", authRoutes);
app.use("/api/workers", workerRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/users", userRoutes);
app.use("/api/items", itemRoutes);
app.use('/api/verification', verificationRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/public', publicRoutes);

// Safety net for anything that reaches here uncaught (every controller
// already catches its own errors and responds, so this mainly covers
// middleware, routing, and body-parsing failures). Reports to Sentry when
// configured, then always responds with the same shape the rest of the API
// uses, instead of Express's default HTML error page.
if (process.env.SENTRY_DSN) {
  Sentry.setupExpressErrorHandler(app);
}
app.use((err, req, res, next) => {
  console.error("UNHANDLED ERROR:", err);
  res.status(err.status || 500).json({ message: "Server error" });
});

module.exports = app;
