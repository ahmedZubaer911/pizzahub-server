import express from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import { verifyToken } from "../middleware/verifyToken.js";
import { authorizeRoles } from "../middleware/authorize.js";

const router = express.Router();

router.use(verifyToken, authorizeRoles("admin"));

// Get all users
router.get("/users", async (req, res) => {
  try {
    const db = getDB();

    const users = await db
      .collection("user")
      .find(
        {},
        {
          projection: {
            name: 1,
            email: 1,
            role: 1,
            businessName: 1,
            subscriptionPlan: 1,
            createdAt: 1,
          },
        },
      )
      .sort({ createdAt: -1 })
      .toArray();

    res.send({ success: true, data: users });
  } catch (error) {
    console.error("Admin users error:", error);
    res.status(500).send({
      success: false,
      message: "Could not fetch users.",
    });
  }
});

// Update a user's role
router.patch("/users/:id/role", async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid user ID.",
      });
    }

    if (!["customer", "vendor", "admin"].includes(role)) {
      return res.status(400).send({
        success: false,
        message: "Invalid role.",
      });
    }

    if (id === req.user.id) {
      return res.status(403).send({
        success: false,
        message: "You cannot change your own role.",
      });
    }

    const db = getDB();

    const result = await db
      .collection("user")
      .updateOne({ _id: new ObjectId(id) }, { $set: { role } });

    if (!result.matchedCount) {
      return res.status(404).send({
        success: false,
        message: "User not found.",
      });
    }

    res.send({
      success: true,
      message: "User role updated successfully.",
    });
  } catch (error) {
    console.error("Admin role update error:", error);
    res.status(500).send({
      success: false,
      message: "Could not update user role.",
    });
  }
});

// Get pending menu items
router.get("/pending-menu", async (req, res) => {
  try {
    const db = getDB();

    const items = await db
      .collection("menuItems")
      .find({ status: "pending" })
      .sort({ createdAt: -1 })
      .toArray();

    res.send({ success: true, data: items });
  } catch (error) {
    console.error("Pending menu error:", error);
    res.status(500).send({
      success: false,
      message: "Could not fetch pending menu items.",
    });
  }
});

// Approve or reject a menu item
router.patch("/menu/:id/status", async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid menu item ID.",
      });
    }

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).send({
        success: false,
        message: "Status must be approved or rejected.",
      });
    }

    const db = getDB();

    const result = await db.collection("menuItems").updateOne(
      { _id: new ObjectId(id), status: "pending" },
      {
        $set: {
          status,
          reviewedAt: new Date(),
          reviewedBy: req.user.id,
        },
      },
    );

    if (!result.matchedCount) {
      return res.status(404).send({
        success: false,
        message: "Pending menu item not found.",
      });
    }

    res.send({
      success: true,
      message: `Menu item ${status} successfully.`,
    });
  } catch (error) {
    console.error("Menu review error:", error);
    res.status(500).send({
      success: false,
      message: "Could not update menu item status.",
    });
  }
});

// Get all subscription transactions
router.get("/transactions", async (req, res) => {
  try {
    const db = getDB();

    const transactions = await db
      .collection("transactions")
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    res.send({
      success: true,
      transactions,
    });
  } catch (error) {
    console.error("Fetch transactions error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to fetch transactions.",
    });
  }
});

export default router;
