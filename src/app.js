const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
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

app.use(helmet());
app.use(cors());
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

module.exports = app;
