import express from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import { verifyToken } from "../middleware/verifyToken.js";
import { authorizeRoles } from "../middleware/authorize.js";

const router = express.Router();

// Create a new customer order
router.post("/", verifyToken, authorizeRoles("customer"), async (req, res) => {
  try {
    const { items, deliveryDate, deliveryAddress, message = "" } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).send({
        success: false,
        message: "Please add at least one menu item.",
      });
    }

    // Validate request
    const validDate =
      typeof deliveryDate === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) &&
      !Number.isNaN(Date.parse(`${deliveryDate}T00:00:00.000Z`)) &&
      new Date(`${deliveryDate}T00:00:00.000Z`).toISOString().slice(0, 10) ===
        deliveryDate;

    if (!validDate || typeof message !== "string" || message.length > 1000) {
      return res.status(400).send({
        success: false,
        message: "Please provide a valid delivery date and message.",
      });
    }

    // Validate item IDs and quantities
    for (const item of items) {
      if (
        !item ||
        !ObjectId.isValid(item.menuItemId) ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1
      ) {
        return res.status(400).send({
          success: false,
          message: "Invalid menu item or quantity.",
        });
      }
    }

    const db = getDB();

    // Combine duplicate menu item IDs
    const quantityMap = new Map();

    for (const item of items) {
      const id = item.menuItemId;
      quantityMap.set(id, (quantityMap.get(id) || 0) + item.quantity);
    }

    const menuItemIds = [...quantityMap.keys()].map((id) => new ObjectId(id));

    // Fetch approved menu items from the database
    const menuItems = await db
      .collection("menuItems")
      .find({
        _id: { $in: menuItemIds },
        status: "approved",
      })
      .toArray();

    if (menuItems.length !== menuItemIds.length) {
      return res.status(400).send({
        success: false,
        message: "One or more menu items are unavailable.",
      });
    }

    // All items in one order must belong to the same vendor
    const vendorIds = [...new Set(menuItems.map((item) => item.vendorId))];

    if (vendorIds.length !== 1 || !vendorIds[0]) {
      return res.status(400).send({
        success: false,
        message: "Please order items from one vendor at a time.",
      });
    }

    // Customers cannot order from their own restaurant
    if (vendorIds[0] === req.user.id) {
      return res.status(403).send({
        success: false,
        message: "You cannot order from your own restaurant.",
      });
    }

    // Prevent duplicate active orders for the same items and delivery date
    const existingOrder = await db.collection("orders").findOne({
      customerId: req.user.id,
      deliveryDate,
      status: {
        $in: [
          "pending",
          "confirmed",
          "accepted",
          "preparing",
          "out_for_delivery",
        ],
      },
      "items.menuItemId": {
        $in: menuItemIds,
      },
    });

    if (existingOrder) {
      return res.status(409).send({
        success: false,
        message:
          "You already have an active order for an item on this delivery date.",
      });
    }

    // Create an order snapshot using trusted database values
    const orderItems = menuItems.map((menuItem) => {
      const quantity = quantityMap.get(menuItem._id.toString());

      return {
        menuItemId: menuItem._id,
        itemName: menuItem.itemName,
        price: Number(menuItem.price),
        quantity,
        subtotal: Number(menuItem.price) * quantity,
      };
    });

    const totalAmount = orderItems.reduce(
      (total, item) => total + item.subtotal,
      0,
    );

    if (
      typeof deliveryAddress !== "string" ||
      !deliveryAddress.trim() ||
      deliveryAddress.trim().length > 500
    ) {
      return res.status(400).send({
        success: false,
        message: "Please provide a valid delivery address.",
      });
    }

    const newOrder = {
      customerId: req.user.id,
      vendorId: vendorIds[0],
      items: orderItems,
      totalAmount,
      deliveryAddress: deliveryAddress.trim(),
      status: "pending",
      createdAt: new Date(),
      updatedAt: new Date(),
      deliveryDate,
      message: message.trim(),
    };

    const result = await db.collection("orders").insertOne(newOrder);

    res.status(201).send({
      success: true,
      message: "Your order has been placed successfully.",
      data: {
        _id: result.insertedId,
        ...newOrder,
      },
    });
  } catch (error) {
    console.error("Create order error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to place your order.",
    });
  }
});

// Get all orders for the logged-in customer
router.get(
  "/my-orders",
  verifyToken,
  authorizeRoles("customer"),
  async (req, res) => {
    try {
      const db = getDB();

      const orders = await db
        .collection("orders")
        .find({ customerId: req.user.id })
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).send({
        success: true,
        data: orders,
      });
    } catch (error) {
      console.error("Get customer orders error:", error);

      res.status(500).send({
        success: false,
        message: "Failed to fetch your orders.",
      });
    }
  },
);

// Get all orders received by the logged-in vendor
router.get(
  "/vendor-orders",
  verifyToken,
  authorizeRoles("vendor"),
  async (req, res) => {
    try {
      const db = getDB();

      const orders = await db
        .collection("orders")
        .find({ vendorId: req.user.id })
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).send({
        success: true,
        data: orders,
      });
    } catch (error) {
      console.error("Get vendor orders error:", error);

      res.status(500).send({
        success: false,
        message: "Failed to fetch vendor orders.",
      });
    }
  },
);

// Get a single order received by the logged-in vendor
router.get(
  "/vendor-orders/:id",
  verifyToken,
  authorizeRoles("vendor"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          success: false,
          message: "Invalid order ID.",
        });
      }

      const db = getDB();

      const order = await db.collection("orders").findOne({
        _id: new ObjectId(id),
        vendorId: req.user.id,
      });

      if (!order) {
        return res.status(404).send({
          success: false,
          message: "Order not found.",
        });
      }

      res.status(200).send({
        success: true,
        data: order,
      });
    } catch (error) {
      console.error("Get vendor order details error:", error);

      res.status(500).send({
        success: false,
        message: "Failed to fetch order details.",
      });
    }
  },
);

// Update the status of an order received by the vendor
router.patch(
  "/vendor-orders/:id/status",
  verifyToken,
  authorizeRoles("vendor"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          success: false,
          message: "Invalid order ID.",
        });
      }

      const allowedTransitions = {
        pending: ["confirmed", "rejected"],
        confirmed: ["preparing"],
        preparing: ["out_for_delivery"],
        out_for_delivery: ["delivered"],
      };

      const db = getDB();
      const ordersCollection = db.collection("orders");

      const order = await ordersCollection.findOne({
        _id: new ObjectId(id),
        vendorId: req.user.id,
      });

      if (!order) {
        return res.status(404).send({
          success: false,
          message: "Order not found.",
        });
      }

      if (!allowedTransitions[order.status]?.includes(status)) {
        return res.status(400).send({
          success: false,
          message: "Invalid order status transition.",
        });
      }

      const result = await ordersCollection.updateOne(
        {
          _id: new ObjectId(id),
          vendorId: req.user.id,
          status: order.status,
        },
        {
          $set: {
            status,
            updatedAt: new Date(),
          },
        },
      );

      if (result.modifiedCount === 0) {
        return res.status(409).send({
          success: false,
          message: "Order status has changed. Please refresh and try again.",
        });
      }

      const updatedOrder = await ordersCollection.findOne({
        _id: new ObjectId(id),
        vendorId: req.user.id,
      });

      res.status(200).send({
        success: true,
        message: "Order status updated successfully.",
        data: updatedOrder,
      });
    } catch (error) {
      console.error("Update vendor order status error:", error);

      res.status(500).send({
        success: false,
        message: "Failed to update order status.",
      });
    }
  },
);

// Get a single order by ID
router.get(
  "/:id",
  verifyToken,
  authorizeRoles("customer"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          success: false,
          message: "Invalid order ID.",
        });
      }

      const db = getDB();

      const order = await db.collection("orders").findOne({
        _id: new ObjectId(id),
        customerId: req.user.id,
      });

      if (!order) {
        return res.status(404).send({
          success: false,
          message: "Order not found.",
        });
      }

      res.status(200).send({
        success: true,
        data: order,
      });
    } catch (error) {
      console.error("Get order details error:", error);

      res.status(500).send({
        success: false,
        message: "Failed to fetch order details.",
      });
    }
  },
);
// Cancel a pending customer order
router.patch(
  "/:id/cancel",
  verifyToken,
  authorizeRoles("customer"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          success: false,
          message: "Invalid order ID.",
        });
      }

      const db = getDB();

      const ordersCollection = db.collection("orders");

      const order = await ordersCollection.findOne({
        _id: new ObjectId(id),
        customerId: req.user.id,
      });

      if (!order) {
        return res.status(404).send({
          success: false,
          message: "Order not found.",
        });
      }

      if (order.status !== "pending") {
        return res.status(400).send({
          success: false,
          message: "Only pending orders can be cancelled.",
        });
      }

      await ordersCollection.updateOne(
        {
          _id: new ObjectId(id),
          customerId: req.user.id,
          status: "pending",
        },
        {
          $set: {
            status: "cancelled",
            updatedAt: new Date(),
          },
        },
      );

      const updatedOrder = await ordersCollection.findOne({
        _id: new ObjectId(id),
        customerId: req.user.id,
      });

      res.status(200).send({
        success: true,
        message: "Your order has been cancelled successfully.",
        data: updatedOrder,
      });
    } catch (error) {
      console.error("Cancel order error:", error);

      res.status(500).send({
        success: false,
        message: "Failed to cancel your order.",
      });
    }
  },
);

export default router;
