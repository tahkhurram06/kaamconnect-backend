const prisma = require("../config/prisma");

// worker/driver submits their verification documents
const submitVerification = async (req, res) => {
  try {
    const {
      fullName,
      cnic,
      phone,
      address,
      licence,
      vehicleReg,
      vehicleType,
      selfie,
      cnicFront,
      cnicBack,
      vehiclePhotos,
    } = req.body;

    if (!fullName || !fullName.trim() || !cnic || !phone || !cnicFront || !cnicBack) {
      return res.status(400).json({
        message: "Full name, CNIC, phone and both CNIC photos are required",
      });
    }
    if (req.user.role === "driver" && (!licence || !vehicleReg || !vehiclePhotos)) {
      return res.status(400).json({
        message: "Licence number, vehicle registration and a vehicle photo are required",
      });
    }
    if (req.user.role === "worker" && !selfie) {
      return res.status(400).json({ message: "A selfie is required" });
    }

    const normalizedVehiclePhotos = Array.isArray(vehiclePhotos)
      ? vehiclePhotos
      : vehiclePhotos
        ? [vehiclePhotos]
        : [];

    const verification = await prisma.verification.upsert({
      where: { userId: req.user.id },
      update: {
        status: "Pending_Review",
        submittedAt: new Date(),
        fullName,
        cnic,
        phone,
        address,
        licence,
        vehicleReg,
        vehicleType,
        selfie,
        cnicFront,
        cnicBack,
        vehiclePhotos: normalizedVehiclePhotos,
        note: null,
      },
      create: {
        userId: req.user.id,
        status: "Pending_Review",
        submittedAt: new Date(),
        fullName,
        cnic,
        phone,
        address,
        licence,
        vehicleReg,
        vehicleType,
        selfie,
        cnicFront,
        cnicBack,
        vehiclePhotos: normalizedVehiclePhotos,
      },
    });

    const admins = await prisma.user.findMany({ where: { role: "admin" } });
    if (admins.length) {
      await prisma.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          title: "Verification submitted",
          body: `${fullName || "A user"} submitted documents for review.`,
        })),
      });
    }

    res.status(200).json({ message: "Verification submitted", verification });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// admin approves or rejects a user's verification
const reviewVerification = async (req, res) => {
  try {
    const { userId } = req.params;
    const { approve, note } = req.body;

    const existing = await prisma.verification.findUnique({
      where: { userId },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ message: "No verification submission found for this user" });
    }

    const verification = await prisma.verification.update({
      where: { userId },
      data: {
        status: approve ? "Verified" : "Rejected",
        note: note || null,
      },
    });

    await prisma.notification.create({
      data: {
        userId,
        title: approve ? "Verification approved" : "Verification rejected",
        body: approve
          ? "You are now verified and can accept jobs."
          : `Your verification was rejected.${note ? ` Reason: ${note}` : ""}`,
      },
    });

    res.status(200).json({ message: "Verification reviewed", verification });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = { submitVerification, reviewVerification };
