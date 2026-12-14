import "dotenv/config";

import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";

import { connectDB, getMongoClient } from "./config/db.js";
import { createAuth } from "./middleware/auth.js";

import menuRoutes from "./routes/menuRoutes.js";
import uploadRoutes from "./routes/uploadRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import subscriptionRoutes from "./routes/subscriptionRoutes.js";
import { stripeWebhook } from "./routes/stripeWebhook.js";
import adminRoutes from "./routes/adminRoutes.js";

const app = express();

// CORS
app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  }),
);

// Health check
app.get("/", (req, res) => {
  res.send({
    success: true,
    message: "PizzaHub API is running!",
  });
});

// Start server
const startServer = async () => {
  try {
    const db = await connectDB();

    const auth = createAuth(db, getMongoClient());

    // Better Auth must come before express.json()
    app.all("/api/auth/*splat", toNodeHandler(auth));

    // Stripe webhook must receive the raw request body
    app.post(
      "/api/subscriptions/webhook",
      express.raw({ type: "application/json" }),
      stripeWebhook,
    );

    // JSON middleware for normal API routes
    app.use(express.json());

    app.use("/api/menu", menuRoutes);
    app.use("/api/upload", uploadRoutes);
    app.use("/api/orders", orderRoutes);
    app.use("/api/subscriptions", subscriptionRoutes);
    app.use("/api/admin", adminRoutes);

    const PORT = process.env.PORT || 8000;

    app.listen(PORT, () => {
      console.log(`PizzaHub Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
};

startServer();
